package pricing

import (
	"math"
	"math/bits"
	"slices"
	"sort"
)

// evaluation là kết quả tính giá khi áp đúng một nhóm khuyến mãi cho trước.
type evaluation struct {
	set         uint64    // các chương trình THỰC SỰ giảm được tiền
	alloc       [][]int64 // alloc[khuyến mãi][dòng]
	shipOff     []int64   // shipOff[khuyến mãi]
	manualLine  []int64   // nhân viên bớt riêng từng dòng
	manualOrder []int64   // phần của từng dòng trong khoản nhân viên bớt cho cả đơn
	tax         []int64
	shipTax     int64 // chỉ khi giá đã gồm thuế
	goods       int64 // tiền hàng sau giảm giá, chưa thuế
	shipping    int64 // phí ship trước giảm giá
	shipFound   bool
	options     []ShippingOption
	total       int64
	why         []Reason // vì sao chương trình không giảm được gì
}

// evaluate áp nhóm khuyến mãi theo thứ tự: giảm theo sản phẩm, giảm cả đơn, phí ship, rồi thuế.
// Nhân viên bớt từng món ngay sau bước một, và bớt cho cả đơn ngay sau bước hai.
func (c *calc) evaluate(set uint64) *evaluation {
	if e, ok := c.memo[set]; ok {
		return e
	}
	n, m := len(c.in.Discounts), len(c.in.Lines)
	e := &evaluation{alloc: make([][]int64, n), shipOff: make([]int64, n), tax: make([]int64, m), why: make([]Reason, n)}
	for i := range e.alloc {
		e.alloc[i] = make([]int64, m)
	}
	left := slices.Clone(c.gross) // tiền còn lại của từng dòng

	c.applyProduct(set, e, left)
	e.manualLine = make([]int64, m)
	for l, line := range c.in.Lines {
		e.manualLine[l] = line.Manual.off(left[l], line.Quantity)
		left[l] -= e.manualLine[l]
	}
	c.applyOrder(set, e, left)
	e.manualOrder = spread(c.in.Manual.off(sum(left), 1), left)
	for l, off := range e.manualOrder {
		left[l] -= off
	}

	e.goods = sum(left)
	c.applyShipping(set, e)
	for i, l := range c.in.Lines {
		switch {
		case !l.Taxable:
		case c.in.TaxIncluded:
			e.tax[i] = included(left[i], l.TaxRateBps)
		default:
			e.tax[i] = added(left[i], l.TaxRateBps)
		}
	}
	if c.in.TaxIncluded {
		e.shipTax = c.shippingTax(e.shipping-sum(e.shipOff), left)
	}
	for i := range c.in.Discounts {
		if sum(e.alloc[i])+e.shipOff[i] > 0 {
			e.set |= 1 << i
		}
	}
	e.total = e.goods + e.shipping - sum(e.shipOff)
	if !c.in.TaxIncluded {
		e.total += sum(e.tax)
	}
	c.memo[set] = e
	return e
}

// applyProduct: mỗi dòng nhận tối đa một chương trình lớp product.
// Mua X tặng Y giữ chỗ trước, trên cả dòng mua lẫn dòng tặng. Nếu nhường dòng đó cho mã khác mà lợi hơn,
// phần tìm kiếm ở search.go sẽ thử bỏ chương trình tặng đi, nên ở đây không cần so.
func (c *calc) applyProduct(set uint64, e *evaluation, left []int64) {
	taken := make([]bool, len(left))

	type gift struct {
		i int
		bxgyResult
	}
	var gifts []gift
	for i := range c.in.Discounts {
		if d := &c.in.Discounts[i]; set&(1<<i) != 0 && d.Kind == BuyXGetY {
			r := c.bxgy(d, taken)
			e.why[i] = r.why
			gifts = append(gifts, gift{i, r})
		}
	}
	sort.SliceStable(gifts, func(a, b int) bool { return sum(gifts[a].off) > sum(gifts[b].off) })
	for k, g := range gifts {
		if k > 0 {
			g.bxgyResult = c.bxgy(&c.in.Discounts[g.i], taken)
			e.why[g.i] = g.why
		}
		for l := range left {
			e.alloc[g.i][l] = g.off[l]
			left[l] -= g.off[l]
			taken[l] = taken[l] || g.used[l]
		}
	}

	// Các mã giảm sản phẩm còn lại: tính riêng từng mã, rồi mỗi dòng chọn mã giảm nhiều nhất.
	best := make([]int, len(left))
	bestOff := make([]int64, len(left))
	for l := range best {
		best[l] = -1
	}
	var active []int
	for i := range c.in.Discounts {
		d := &c.in.Discounts[i]
		if set&(1<<i) == 0 || d.Kind != AmountOffProducts {
			continue
		}
		eligible := c.matching(d.Gets)
		if e.why[i] = c.minimum(d, eligible, c.gross); e.why[i] != "" {
			continue
		}
		active = append(active, i)
		for l, off := range c.amountOff(d, func(l int) bool { return eligible[l] && !taken[l] }) {
			if off > bestOff[l] {
				best[l], bestOff[l] = i, off
			}
		}
	}
	for _, i := range active { // tính lại trên đúng các dòng đã thắng: khoản trừ một lần dồn về các dòng này
		for l, off := range c.amountOff(&c.in.Discounts[i], func(l int) bool { return best[l] == i }) {
			e.alloc[i][l] = off
			left[l] -= off
		}
		if sum(e.alloc[i]) == 0 {
			e.why[i] = ReasonNoEffect
		}
	}
}

func (c *calc) amountOff(d *Discount, ok func(int) bool) []int64 {
	off := make([]int64, len(c.gross))
	if d.ValueType == Fixed && !d.PerItem {
		base := make([]int64, len(c.gross))
		for l := range base {
			if ok(l) {
				base[l] = c.gross[l]
			}
		}
		return spread(d.Value, base)
	}
	for l, line := range c.in.Lines {
		switch {
		case !ok(l):
		case d.ValueType == Percentage:
			off[l] = percent(c.gross[l], d.Value)
		default:
			off[l] = min(d.Value, line.UnitPrice) * line.Quantity
		}
	}
	return d.capped(off)
}

// capped giữ tổng tiền giảm trong mức tối đa của chương trình; khi vượt thì mỗi dòng bớt đi theo cùng tỷ lệ.
func (d *Discount) capped(off []int64) []int64 {
	if d.MaxDiscount == 0 || sum(off) <= d.MaxDiscount {
		return off
	}
	return spread(d.MaxDiscount, off)
}

type bxgyResult struct {
	off  []int64
	used []bool // dòng có tham gia, dù là món mua hay món tặng
	why  Reason
}

// bxgy ghép từng bộ "mua X tặng Y". Món mua lấy từ hàng đắt nhất, món tặng lấy từ hàng rẻ nhất,
// và một món không vừa là món mua vừa là món tặng. Phải có đủ cả món tặng trong giỏ mới tính một bộ.
func (c *calc) bxgy(d *Discount, taken []bool) bxgyResult {
	r := bxgyResult{off: make([]int64, len(c.gross)), used: make([]bool, len(c.gross))}
	buys, gets := c.matching(d.Buys), c.matching(d.Gets)
	if r.why = c.minimum(d, buys, c.gross); r.why != "" {
		return r
	}
	r.why = ReasonNoMatchingItem
	if d.BuysQuantity <= 0 || d.GetsQuantity <= 0 {
		return r
	}
	rest := make([]int64, len(c.gross))
	var buyOrder, getOrder []int
	for l, line := range c.in.Lines {
		if taken[l] {
			continue
		}
		rest[l] = line.Quantity
		if buys[l] {
			buyOrder = append(buyOrder, l)
		}
		if gets[l] {
			getOrder = append(getOrder, l)
		}
	}
	price := func(l int) int64 { return c.in.Lines[l].UnitPrice }
	sort.SliceStable(buyOrder, func(a, b int) bool {
		x, y := buyOrder[a], buyOrder[b]
		if gets[x] != gets[y] {
			return !gets[x] // dùng hàng không được tặng trước, để dành hàng tặng
		}
		return price(x) > price(y)
	})
	sort.SliceStable(getOrder, func(a, b int) bool { return price(getOrder[a]) < price(getOrder[b]) })

	setsLeft := d.UsesPerOrder
	for {
		need, give := make([]int64, len(rest)), make([]int64, len(rest))
		if !pick(buyOrder, d.BuysQuantity, rest, need, give) || !pick(getOrder, d.GetsQuantity, rest, give, need) {
			break
		}
		times := int64(-1) // bộ này lặp lại được mấy lần y hệt, để không phải lặp từng bộ khi giỏ có hàng nghìn món
		for l := range rest {
			if u := need[l] + give[l]; u > 0 && (times < 0 || rest[l]/u < times) {
				times = rest[l] / u
			}
		}
		if d.UsesPerOrder > 0 {
			times = min(times, setsLeft)
			setsLeft -= times
		}
		for l := range rest {
			units := give[l] * times
			rest[l] -= need[l]*times + units
			r.used[l] = r.used[l] || need[l]+give[l] > 0
			if d.ValueType == Percentage {
				r.off[l] += percent(price(l)*units, d.Value)
			} else {
				r.off[l] += min(d.Value, price(l)) * units
			}
		}
		if d.UsesPerOrder > 0 && setsLeft == 0 {
			break
		}
	}
	r.off = d.capped(r.off)
	if sum(r.off) > 0 {
		r.why = ""
	} else {
		clear(r.used)
	}
	return r
}

// pick lấy đủ n món theo thứ tự ưu tiên; other là phần đã lấy cho vai trò còn lại trong cùng bộ.
func pick(order []int, n int64, rest, into, other []int64) bool {
	for _, l := range order {
		k := min(n, rest[l]-other[l])
		into[l] += k
		if n -= k; n == 0 {
			return true
		}
	}
	return false
}

// applyOrder: các mã phần trăm đều tính trên cùng tiền hàng sau giảm sản phẩm (không lãi chồng lãi),
// rồi mới trừ các mã số tiền cố định. Mỗi khoản được chia xuống dòng theo tỷ lệ tiền còn lại.
func (c *calc) applyOrder(set uint64, e *evaluation, left []int64) {
	base := slices.Clone(left)
	for _, vt := range []ValueType{Percentage, Fixed} {
		for i := range c.in.Discounts {
			d := &c.in.Discounts[i]
			if set&(1<<i) == 0 || d.Kind != AmountOffOrder || d.ValueType != vt {
				continue
			}
			if e.why[i] = c.minimum(d, c.all, base); e.why[i] != "" {
				continue
			}
			amount := d.Value
			if vt == Percentage {
				amount = percent(sum(base), d.Value)
				if d.MaxDiscount > 0 {
					amount = min(amount, d.MaxDiscount)
				}
			}
			e.alloc[i] = spread(amount, left)
			for l, off := range e.alloc[i] {
				left[l] -= off
			}
			if sum(e.alloc[i]) == 0 {
				e.why[i] = ReasonNoEffect
			}
		}
	}
}

func (d ManualDiscount) valid() bool {
	switch d.ValueType {
	case Percentage:
		return d.Value >= 0 && d.Value <= 10000
	case Fixed:
		return d.Value >= 0
	}
	return d == ManualDiscount{}
}

// off là số tiền bớt trên số tiền còn lại left của times món, không bao giờ quá left.
func (d ManualDiscount) off(left, times int64) int64 {
	switch {
	case d.ValueType == Percentage:
		return percent(left, d.Value)
	case d.Value > left/times: // so trước khi nhân để không tràn số
		return left
	}
	return d.Value * times
}

func (c *calc) applyShipping(set uint64, e *evaluation) {
	if c.needsShipping {
		e.options = c.ship(e.goods)
		for _, o := range e.options {
			if o.MethodID == c.in.ShippingMethodID {
				e.shipping, e.shipFound = o.Price, true
			}
		}
	}
	for i := range c.in.Discounts {
		d := &c.in.Discounts[i]
		if set&(1<<i) == 0 || d.Kind != FreeShipping {
			continue
		}
		switch {
		case !c.needsShipping:
			e.why[i] = ReasonNoMatchingItem
		case !e.shipFound:
			e.why[i] = ReasonChooseShipping
		case d.MinSubtotal > e.goods || d.MinQuantity > c.units(c.all):
			e.why[i] = ReasonMinimumNotMet
		case d.MaxShippingPrice != nil && e.shipping > *d.MaxShippingPrice:
			e.why[i] = ReasonShippingTooBig
		case e.shipping == 0:
			e.why[i] = ReasonNoEffect
		case d.ValueType == Percentage:
			e.shipOff[i] = percent(e.shipping, d.Value)
		default:
			e.shipOff[i] = min(d.Value, e.shipping)
		}
	}
}

// shippingTax là thuế nằm trong phí ship: mỗi thuế suất chịu một phần phí, theo giá trị hàng có thuế suất đó.
// Hàng không chịu thuế thì không kéo phí ship theo.
func (c *calc) shippingTax(fee int64, goods []int64) (tax int64) {
	var rates []float64
	var values []int64
	for i, l := range c.in.Lines {
		if !l.Taxable {
			continue
		}
		at := slices.Index(rates, l.TaxRateBps)
		if at < 0 {
			at, rates, values = len(rates), append(rates, l.TaxRateBps), append(values, 0)
		}
		values[at] += goods[i]
	}
	if len(rates) == 0 {
		return 0
	}
	if sum(values) == 0 { // toàn hàng 0đ: không có gì để chia theo
		return included(fee, slices.Max(rates))
	}
	for i, share := range shares(fee, values) {
		tax += included(share, rates[i])
	}
	return tax
}

// minimum kiểm tra mức mua tối thiểu trên các dòng liên quan.
func (c *calc) minimum(d *Discount, lines []bool, amount []int64) Reason {
	var money int64
	found := false
	for l, ok := range lines {
		if ok {
			money, found = money+amount[l], true
		}
	}
	if !found {
		return ReasonNoMatchingItem
	}
	if money < d.MinSubtotal || c.units(lines) < d.MinQuantity {
		return ReasonMinimumNotMet
	}
	return ""
}

func (c *calc) units(lines []bool) (n int64) {
	for l, ok := range lines {
		if ok {
			n += c.in.Lines[l].Quantity
		}
	}
	return n
}

func (c *calc) matching(t Targets) []bool {
	ok := make([]bool, len(c.in.Lines))
	for i, l := range c.in.Lines {
		ok[i] = t.All || slices.Contains(t.ProductIDs, l.ProductID) || slices.Contains(t.VariantIDs, l.VariantID) ||
			slices.ContainsFunc(l.CollectionIDs, func(id int64) bool { return slices.Contains(t.CollectionIDs, id) })
	}
	return ok
}

// spread chia amount theo tỷ lệ base sao cho tổng khớp tuyệt đối và không dòng nào bị trừ quá số của nó.
// Phần lẻ dồn cho các dòng có số dư lớn nhất.
func spread(amount int64, base []int64) []int64 {
	if amount = min(amount, sum(base)); amount <= 0 {
		return make([]int64, len(base))
	}
	return shares(amount, base)
}

// shares như spread, nhưng amount có thể lớn hơn tổng của base. Tổng này phải lớn hơn 0.
func shares(amount int64, base []int64) []int64 {
	out := make([]int64, len(base))
	total := sum(base)
	rem := make([]uint64, len(base))
	order := make([]int, len(base))
	rest := amount
	for i, b := range base {
		hi, lo := bits.Mul64(uint64(amount), uint64(b)) // 128 bit: 10 tỷ × 10 tỷ đã tràn int64
		q, r := bits.Div64(hi, lo, uint64(total))
		out[i], rem[i], order[i] = int64(q), r, i
		rest -= int64(q)
	}
	sort.SliceStable(order, func(a, b int) bool { return rem[order[a]] > rem[order[b]] })
	for _, i := range order[:rest] {
		out[i]++
	}
	return out
}

// percent tính amount × bps / 10000, làm tròn nửa lên.
func percent(amount, bps int64) int64 { return part(amount, bps, 10_000) }

// Thuế suất có thể lẻ tới 1/100 bps, như 8,875% ở New York, nên ở đây nó được đếm theo phần triệu.
func perMillion(bps float64) int64 { return int64(math.Round(bps * 100)) }

// added tính phần thuế cộng thêm vào amount.
func added(amount int64, bps float64) int64 { return part(amount, perMillion(bps), 1_000_000) }

// included tính phần thuế nằm trong amount: amount × thuế suất / (1 + thuế suất).
func included(amount int64, bps float64) int64 {
	rate := perMillion(bps)
	return part(amount, rate, 1_000_000+rate)
}

// part tính amount × rate / of, làm tròn nửa lên. Số trung gian dài 128 bit nên không tràn.
func part(amount, rate, of int64) int64 {
	hi, lo := bits.Mul64(uint64(amount), uint64(rate))
	lo, carry := bits.Add64(lo, uint64(of)/2, 0)
	q, _ := bits.Div64(hi+carry, lo, uint64(of))
	return int64(q)
}

func sum(xs []int64) (s int64) {
	for _, x := range xs {
		s += x
	}
	return s
}
