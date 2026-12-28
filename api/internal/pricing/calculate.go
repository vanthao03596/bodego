package pricing

import (
	"fmt"
	"math/bits"
)

type calc struct {
	in            Input
	gross         []int64
	all           []bool
	needsShipping bool
	ship          ShippingFunc
	shipMemo      map[int64][]ShippingOption
	memo          map[uint64]*evaluation
}

const (
	maxDiscounts = 40
	maxMoney     = 1_000_000_000_000_000 // 10^15, chặn tràn số từ sớm
)

// Calculate chọn nhóm khuyến mãi tốt nhất được phép dùng chung và trả về báo giá.
// ship chỉ được gọi khi giỏ có món cần giao.
func Calculate(in Input, ship ShippingFunc) (*Result, error) {
	c := &calc{in: in, ship: ship, shipMemo: map[int64][]ShippingOption{}, memo: map[uint64]*evaluation{}}
	if err := c.prepare(); err != nil {
		return nil, err
	}
	best, err := c.search()
	if err != nil {
		return nil, err
	}
	return c.result(best)
}

func (c *calc) prepare() error {
	if len(c.in.Lines) == 0 {
		return fmt.Errorf("%w: giỏ trống", ErrInvalidInput)
	}
	if len(c.in.Discounts) > maxDiscounts {
		return fmt.Errorf("%w: tối đa %d khuyến mãi cùng lúc", ErrInvalidInput, maxDiscounts)
	}
	var total int64
	for _, l := range c.in.Lines {
		if l.Quantity <= 0 || l.UnitPrice < 0 || (l.UnitPrice > 0 && l.Quantity > maxMoney/l.UnitPrice) {
			return fmt.Errorf("%w: dòng %d có số lượng %d, đơn giá %d", ErrInvalidInput, l.ID, l.Quantity, l.UnitPrice)
		}
		if l.TaxRateBps < 0 || l.TaxRateBps > 10000 {
			return fmt.Errorf("%w: dòng %d có thuế %d bps", ErrInvalidInput, l.ID, l.TaxRateBps)
		}
		c.gross = append(c.gross, l.Quantity*l.UnitPrice)
		c.all = append(c.all, true)
		c.needsShipping = c.needsShipping || l.RequiresShipping
		if total += l.Quantity * l.UnitPrice; total > maxMoney {
			return fmt.Errorf("%w: tổng tiền quá lớn", ErrInvalidInput)
		}
	}
	for _, d := range c.in.Discounts {
		if d.Value < 0 || (d.ValueType != Percentage && d.ValueType != Fixed) || (d.ValueType == Percentage && d.Value > 10000) {
			return fmt.Errorf("%w: khuyến mãi %d có mức giảm %d (%s)", ErrInvalidInput, d.ID, d.Value, d.ValueType)
		}
	}
	return nil
}

func (c *calc) shippingAt(merchandise int64) ([]ShippingOption, error) {
	if o, ok := c.shipMemo[merchandise]; ok {
		return o, nil
	}
	o, err := c.ship(merchandise)
	if err == nil {
		c.shipMemo[merchandise] = o
	}
	return o, err
}

// combinable: hai chương trình dùng chung được khi CẢ HAI cùng cho phép lớp của nhau.
// Mỗi đơn chỉ có một mã phí ship.
func combinable(a, b *Discount) bool {
	allows := func(x *Discount, cl Class) bool {
		return cl == ClassProduct && x.CombinesProduct || cl == ClassOrder && x.CombinesOrder || cl == ClassShipping && x.CombinesShipping
	}
	if a.Class() == ClassShipping && b.Class() == ClassShipping {
		return false
	}
	return allows(a, b.Class()) && allows(b, a.Class())
}

// exactLimit: tới mức này thì thử hết mọi nhóm (4096 nhóm). Giỏ thật thường chỉ có vài mã.
var exactLimit = 12

// search tìm nhóm khuyến mãi tốt nhất trong các nhóm được phép dùng chung.
// Không thể chỉ lấy nhóm đông nhất: giảm giá có thể kéo tiền hàng xuống dưới ngưỡng miễn phí ship,
// và món tặng có thể chiếm chỗ của một mã giảm sâu hơn.
func (c *calc) search() (*evaluation, error) {
	best, err := c.evaluate(0)
	if err != nil {
		return nil, err
	}
	// Mã đứng một mình đã không giảm được gì thì đi cùng mã khác cũng vậy.
	// Trừ mã phí ship: ship đang miễn phí có thể thành mất phí khi tiền hàng giảm.
	var usable uint64
	for i := range c.in.Discounts {
		if c.in.Discounts[i].Blocked != "" {
			continue
		}
		alone, err := c.evaluate(1 << i)
		if err != nil {
			return nil, err
		}
		if alone.set != 0 || c.in.Discounts[i].Kind == FreeShipping {
			usable |= 1 << i
		}
	}
	friends := make([]uint64, len(c.in.Discounts))
	for i := range friends {
		for j := range friends {
			if i != j && usable&(1<<j) != 0 && combinable(&c.in.Discounts[i], &c.in.Discounts[j]) {
				friends[i] |= 1 << j
			}
		}
	}

	if bits.OnesCount64(usable) <= exactLimit {
		var walk func(set, cand uint64) error
		walk = func(set, cand uint64) error {
			e, err := c.evaluate(set)
			if err != nil {
				return err
			}
			if c.better(e, best) {
				best = e
			}
			for ; cand != 0; cand &= cand - 1 {
				i := bits.TrailingZeros64(cand)
				if err := walk(set|1<<i, cand&(cand-1)&friends[i]); err != nil {
					return err
				}
			}
			return nil
		}
		err := walk(0, usable)
		return best, err
	}

	// Quá nhiều mã để thử hết: đi từ từng mã, mỗi bước thêm hoặc bỏ một mã cho lợi nhất, tới khi hết lợi.
	for start := usable; start != 0; start &= start - 1 {
		set := start & -start
		cur, err := c.evaluate(set)
		if err != nil {
			return nil, err
		}
		for {
			next, nextSet := cur, set
			for s := usable; s != 0; s &= s - 1 {
				i := bits.TrailingZeros64(s)
				if set&(1<<i) == 0 && set&^friends[i] != 0 {
					continue // không dùng chung được với nhóm hiện tại
				}
				e, err := c.evaluate(set ^ 1<<i)
				if err != nil {
					return nil, err
				}
				if c.better(e, next) {
					next, nextSet = e, set^1<<i
				}
			}
			if next == cur {
				break
			}
			cur, set = next, nextSet
		}
		if c.better(cur, best) {
			best = cur
		}
	}
	return best, nil
}

func (c *calc) better(a, b *evaluation) bool {
	if !c.in.LowestTotal && a.goods != b.goods {
		return a.goods < b.goods
	}
	if a.total != b.total {
		return a.total < b.total
	}
	if x, y := bits.OnesCount64(a.set), bits.OnesCount64(b.set); x != y {
		return x < y // bằng tiền thì dùng ít mã hơn, để khách giữ mã cho lần sau
	}
	return a.set < b.set
}

func (c *calc) result(e *evaluation) (*Result, error) {
	q := Quote{Subtotal: sum(c.gross), TaxTotal: sum(e.tax) + e.shipTax, TaxIncluded: c.in.TaxIncluded, Total: e.total, Discounts: []QuoteDiscount{}}
	for l, line := range c.in.Lines {
		q.Lines = append(q.Lines, QuoteLine{CartLineID: line.ID, Quantity: line.Quantity, UnitPrice: line.UnitPrice,
			Allocations: []int64{}, TaxRateBps: line.TaxRateBps, Tax: e.tax[l]})
	}
	if c.needsShipping {
		q.Shipping = &QuoteShipping{Price: e.shipping, Allocations: []int64{}, Tax: e.shipTax}
		q.ShippingTotal = e.shipping
	}
	r := &Result{Codes: []CodeStatus{}, ShippingOptions: e.options, NeedsShipping: c.needsShipping && !e.shipFound}
	for i := range c.in.Discounts {
		d := &c.in.Discounts[i]
		used, saving := e.set&(1<<i) != 0, sum(e.alloc[i])+e.shipOff[i]
		if used {
			qd := QuoteDiscount{DiscountID: d.ID, Allocation: "each"}
			if d.Kind == AmountOffOrder || d.Kind == AmountOffProducts && d.ValueType == Fixed && !d.PerItem {
				qd.Allocation = "across"
			}
			if d.Code != "" {
				qd.Code = &d.Code
			}
			q.Discounts = append(q.Discounts, qd)
			q.DiscountTotal += saving
			for l := range q.Lines {
				q.Lines[l].Allocations = append(q.Lines[l].Allocations, e.alloc[i][l])
			}
			if q.Shipping != nil {
				q.Shipping.Allocations = append(q.Shipping.Allocations, e.shipOff[i])
			}
		}
		if d.Code == "" {
			continue
		}
		st := CodeStatus{Code: d.Code, Applied: used, Saving: saving, Reason: d.Blocked}
		if !used && d.Blocked == "" {
			alone, err := c.evaluate(1 << i)
			if err != nil {
				return nil, err
			}
			if st.Reason = alone.why[i]; st.Reason == "" {
				st.Reason = ReasonBetterChosen
			}
		}
		r.Codes = append(r.Codes, st)
	}
	r.Quote = q
	return r, nil
}
