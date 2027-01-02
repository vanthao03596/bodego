package pricing

import (
	"math/rand/v2"
	"slices"
	"testing"
)

// Dữ liệu và con số trong các test "Shopify" lấy từ store demo thao-hihi ngày 25/12/2026.
const (
	tee, polo, hihi, heavy = 1, 2, 3, 4 // product ID
	standard, express      = 1, 2       // cách giao
	testCollection         = 1
)

func line(id, product, qty, price int64) Line {
	l := Line{ID: id, VariantID: product, ProductID: product, Quantity: qty, UnitPrice: price, Taxable: true, TaxRateBps: 1000, RequiresShipping: product != hihi}
	if price > 100000 || product == hihi {
		l.CollectionIDs = []int64{testCollection}
	}
	return l
}

var (
	auto10 = Discount{ID: 2, Kind: AmountOffOrder, ValueType: Percentage, Value: 1000, MinSubtotal: 200000,
		CombinesProduct: true, CombinesShipping: true}
	buy2get1 = Discount{ID: 1, Code: "BUY2GET1", Kind: BuyXGetY, ValueType: Percentage, Value: 10000,
		Buys: Targets{VariantIDs: []int64{tee}}, Gets: Targets{ProductIDs: []int64{hihi}}, BuysQuantity: 2, GetsQuantity: 1,
		CombinesOrder: true, CombinesShipping: true}
	vip15 = Discount{ID: 3, Code: "VIP15", Kind: AmountOffProducts, ValueType: Fixed, Value: 15000,
		Gets: Targets{CollectionIDs: []int64{testCollection}}}
	freeship = Discount{ID: 4, Code: "FREESHIP", Kind: FreeShipping, ValueType: Percentage, Value: 10000, MaxShippingPrice: new(int64(50000))}
)

func ship(merchandise int64) []ShippingOption {
	fast := int64(30000)
	if merchandise >= 500000 {
		fast = 0
	}
	return []ShippingOption{{MethodID: standard, Name: "Standard"}, {MethodID: express, Name: "Giao nhanh", Price: fast}}
}

func calculate(t *testing.T, in Input) *Result {
	t.Helper()
	r, err := Calculate(in, ship)
	if err != nil {
		t.Fatal(err)
	}
	checkInvariants(t, in, r)
	return r
}

func TestShopifyNumbers(t *testing.T) {
	cases := []struct {
		name                        string
		lines                       []Line
		discounts                   []Discount
		method                      int64
		discount, shipping, tax, to int64
		applied                     []string
	}{
		{"#1004: 2 áo + hihi, BUY2GET1 và tự động 10%", []Line{line(1, tee, 2, 150000), line(2, hihi, 1, 5)}, []Discount{buy2get1, auto10}, standard, 30005, 0, 27000, 297000, []string{"BUY2GET1"}},
		{"#1005: 2 áo, tự động 10%", []Line{line(1, tee, 2, 150000)}, []Discount{auto10}, standard, 30000, 0, 27000, 297000, nil},
		{"#1006: 1 áo, giao nhanh, FREESHIP", []Line{line(1, tee, 1, 150000)}, []Discount{freeship, auto10}, express, 30000, 30000, 15000, 165000, []string{"FREESHIP"}},
		{"1 áo, giao nhanh, VIP15", []Line{line(1, tee, 1, 150000)}, []Discount{vip15, auto10}, express, 15000, 30000, 13500, 178500, []string{"VIP15"}},
		{"VIP15 nhập trước FREESHIP", []Line{line(1, tee, 1, 150000)}, []Discount{vip15, freeship, auto10}, express, 15000, 30000, 13500, 178500, []string{"VIP15"}},
		{"FREESHIP nhập trước VIP15: kết quả vẫn thế", []Line{line(1, tee, 1, 150000)}, []Discount{freeship, vip15, auto10}, express, 15000, 30000, 13500, 178500, []string{"VIP15"}},
		{"Polo, FREESHIP thua tự động 10%", []Line{line(1, polo, 1, 219000)}, []Discount{freeship, auto10}, express, 21900, 30000, 19710, 246810, nil},
		{"Polo, VIP15 thua tự động 10%", []Line{line(1, polo, 1, 219000)}, []Discount{vip15, auto10}, express, 21900, 30000, 19710, 246810, nil},
		{"519.001đ: giảm xong tụt dưới ngưỡng miễn phí ship", []Line{line(1, tee, 2, 150000), line(2, polo, 1, 219000), line(3, heavy, 1, 1)}, []Discount{auto10}, express, 51900, 30000, 46710, 543811, nil},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := calculate(t, Input{Lines: c.lines, Discounts: c.discounts, ShippingMethodID: c.method})
			q := r.Quote
			if got, want := [4]int64{q.DiscountTotal, q.ShippingTotal, q.TaxTotal, q.Total}, [4]int64{c.discount, c.shipping, c.tax, c.to}; got != want {
				t.Errorf("giảm, ship, thuế, tổng = %v, Shopify ra %v", got, want)
			}
			var applied []string
			for _, s := range r.Codes {
				if s.Applied {
					applied = append(applied, s.Code)
				}
			}
			if !slices.Equal(applied, c.applied) {
				t.Errorf("mã được dùng = %v, Shopify dùng %v", applied, c.applied)
			}
		})
	}
}

// Giảm một ít tiền hàng có thể làm mất miễn phí ship. Vẫn áp mã, như Shopify.
func TestDiscountThatRaisesTheTotal(t *testing.T) {
	small := Discount{ID: 9, Code: "GIAM1K", Kind: AmountOffOrder, ValueType: Fixed, Value: 1000}
	// 500.000đ được miễn phí ship; trừ 1.000đ sẽ mất 30.000đ phí ship
	in := Input{Lines: []Line{line(1, tee, 1, 500000)}, Discounts: []Discount{small}, ShippingMethodID: express}
	if r := calculate(t, in); r.Quote.Total != 578900 || !r.Codes[0].Applied {
		t.Errorf("tổng %d, mã %+v", r.Quote.Total, r.Codes)
	}
}

// Nhân viên bớt trên số tiền còn lại sau mã và chương trình, và không làm mã nào mất tác dụng vì không được dùng chung.
func TestManualDiscount(t *testing.T) {
	ten, fifty := ManualDiscount{Percentage, 1000}, ManualDiscount{Fixed, 50000}
	lines := func(tees, polos ManualDiscount) []Line {
		a, b := line(1, tee, 2, 100000), line(2, polo, 1, 200000)
		a.Manual, b.Manual = tees, polos
		return []Line{a, b}
	}
	none := ManualDiscount{}
	alone := Discount{ID: 7, Code: "ALONE", Kind: AmountOffOrder, ValueType: Percentage, Value: 1000}
	half := Discount{ID: 8, Code: "HALF", Kind: AmountOffProducts, ValueType: Percentage, Value: 5000, Gets: Targets{ProductIDs: []int64{tee}}}
	for _, c := range []struct {
		name          string
		lines         []Line
		staff         ManualDiscount
		discounts     []Discount
		total, manual int64 // tổng giảm, và phần nhân viên bớt
		allocations   [2][]int64
	}{
		{"một số tiền cho cả đơn, chia theo giá trị", lines(none, none), fifty, nil, 50000, 50000, [2][]int64{{25000}, {25000}}},
		{"phần trăm cho cả đơn", lines(none, none), ten, nil, 40000, 40000, [2][]int64{{20000}, {20000}}},
		{"số tiền trên dòng là của từng món", lines(ManualDiscount{Fixed, 15000}, none), none, nil, 30000, 30000, [2][]int64{{30000}, {0}}},
		{"không bớt quá giá", lines(ManualDiscount{Fixed, 100001}, none), ManualDiscount{Fixed, 9e14}, nil, 400000, 400000, [2][]int64{{200000, 0}, {0, 200000}}},
		{"cả dòng và cả đơn: đơn tính sau", lines(none, fifty), ten, nil, 85000, 85000, [2][]int64{{0, 20000}, {50000, 15000}}},
		{"cùng mã không cộng dồn được", lines(none, ten), fifty, []Discount{alone}, 108000, 70000, [2][]int64{{20000, 0, 26316}, {18000, 20000, 23684}}},
		{"cùng mã của đúng món đó: trên số còn lại", lines(ten, none), none, []Discount{half}, 110000, 10000, [2][]int64{{100000, 10000}, {0, 0}}},
	} {
		t.Run(c.name, func(t *testing.T) {
			q := calculate(t, Input{Lines: c.lines, Manual: c.staff, Discounts: c.discounts, ShippingMethodID: standard}).Quote
			if q.DiscountTotal != c.total || q.ManualTotal != c.manual {
				t.Errorf("giảm %d, nhân viên bớt %d, muốn %d và %d", q.DiscountTotal, q.ManualTotal, c.total, c.manual)
			}
			for i, l := range q.Lines {
				if !slices.Equal(l.Allocations, c.allocations[i]) {
					t.Errorf("dòng %d: %v, muốn %v", i, l.Allocations, c.allocations[i])
				}
			}
		})
	}
}

func TestReasons(t *testing.T) {
	one := []Line{line(1, tee, 1, 150000)}
	expired := vip15
	expired.Blocked = ReasonExpired
	big := auto10
	big.Code = "GIAM10"
	tight := freeship
	tight.MaxShippingPrice = new(int64(29999))
	cases := []struct {
		name   string
		lines  []Line
		d      Discount
		method int64
		want   Reason
	}{
		{"hết hạn", one, expired, express, ReasonExpired},
		{"chưa đủ 200.000đ", one, big, express, ReasonMinimumNotMet},
		{"không có áo", []Line{line(1, hihi, 1, 5)}, buy2get1, 0, ReasonNoMatchingItem},
		{"mua 2 nhưng chưa bỏ hàng tặng vào giỏ", []Line{line(1, tee, 2, 150000)}, buy2get1, express, ReasonNoMatchingItem},
		{"chưa chọn cách giao", one, freeship, 0, ReasonChooseShipping},
		{"ship vốn miễn phí", one, freeship, standard, ReasonNoEffect},
		{"phí ship vượt trần", one, tight, express, ReasonShippingTooBig},
		{"giỏ không cần giao", []Line{line(1, hihi, 1, 5)}, freeship, 0, ReasonNoMatchingItem},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := calculate(t, Input{Lines: c.lines, Discounts: []Discount{c.d}, ShippingMethodID: c.method})
			if s := r.Codes[0]; s.Applied || s.Reason != c.want || r.Quote.DiscountTotal != 0 || len(r.Quote.Discounts) != 0 {
				t.Errorf("mã %+v, muốn %s", s, c.want)
			}
		})
	}
}

func TestBuyXGetY(t *testing.T) {
	same := Discount{ID: 1, Code: "X", Kind: BuyXGetY, ValueType: Percentage, Value: 10000, Buys: Targets{All: true}, Gets: Targets{All: true}, BuysQuantity: 2, GetsQuantity: 1}
	with := func(f func(*Discount)) Discount { d := same; f(&d); return d }
	cases := []struct {
		name  string
		d     Discount
		lines []Line
		off   []int64
	}{
		{"3 món cùng loại: tặng 1", same, []Line{line(1, tee, 3, 100)}, []int64{100}},
		{"2 món: chưa đủ", same, []Line{line(1, tee, 2, 100)}, []int64{0}},
		{"5 món: vẫn chỉ 1 bộ", same, []Line{line(1, tee, 5, 100)}, []int64{100}},
		{"6 món: 2 bộ", same, []Line{line(1, tee, 6, 100)}, []int64{200}},
		{"giới hạn 1 lần mỗi đơn", with(func(d *Discount) { d.UsesPerOrder = 1 }), []Line{line(1, tee, 600, 100)}, []int64{100}},
		{"tặng món rẻ nhất", same, []Line{line(1, tee, 1, 100), line(2, polo, 1, 300), line(3, heavy, 1, 200)}, []int64{100, 0, 0}},
		{"giảm 50%", with(func(d *Discount) { d.Value = 5000 }), []Line{line(1, tee, 3, 101)}, []int64{51}},
		{"trừ số tiền cho mỗi món tặng", with(func(d *Discount) { d.ValueType, d.Value = Fixed, 30 }), []Line{line(1, tee, 6, 100)}, []int64{60}},
		{"số tiền trừ lớn hơn giá", with(func(d *Discount) { d.ValueType, d.Value = Fixed, 999 }), []Line{line(1, tee, 3, 100)}, []int64{100}},
		{"hàng nghìn món", same, []Line{line(1, tee, 3_000_000, 100)}, []int64{100_000_000}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			r := calculate(t, Input{Lines: c.lines, Discounts: []Discount{c.d}, ShippingMethodID: standard})
			for l, q := range r.Quote.Lines {
				if got := sum(q.Allocations); got != c.off[l] {
					t.Errorf("dòng %d giảm %d, muốn %d", l+1, got, c.off[l])
				}
			}
		})
	}
}

// Món đã nằm trong bộ mua X tặng Y thì không nhận thêm mã giảm sản phẩm; cách nào lợi hơn thì dùng cách đó.
func TestGiftCompetesWithProductDiscount(t *testing.T) {
	gift := Discount{ID: 1, Code: "TANG", Kind: BuyXGetY, ValueType: Percentage, Value: 10000, Buys: Targets{ProductIDs: []int64{tee}}, Gets: Targets{ProductIDs: []int64{hihi}},
		BuysQuantity: 1, GetsQuantity: 1, CombinesProduct: true}
	for _, c := range []struct{ pct, want int64 }{{1000, 20000}, {3000, 30000}} { // hihi giá 20.000đ, áo 100.000đ
		pct := Discount{ID: 2, Code: "AO", Kind: AmountOffProducts, ValueType: Percentage, Value: c.pct, Gets: Targets{ProductIDs: []int64{tee}}, CombinesProduct: true}
		r := calculate(t, Input{Lines: []Line{line(1, tee, 1, 100000), line(2, hihi, 1, 20000)}, Discounts: []Discount{gift, pct}, ShippingMethodID: standard})
		if r.Quote.DiscountTotal != c.want {
			t.Errorf("mã áo %d bps: giảm %d, muốn %d", c.pct, r.Quote.DiscountTotal, c.want)
		}
	}
}

func TestOrderDiscounts(t *testing.T) {
	mk := func(id int64, vt ValueType, v int64) Discount {
		return Discount{ID: id, Kind: AmountOffOrder, ValueType: vt, Value: v, CombinesOrder: true}
	}
	for _, c := range []struct {
		name string
		ds   []Discount
		want int64
	}{
		{"10% + 15% tính trên cùng một số, không lãi chồng", []Discount{mk(1, Percentage, 1000), mk(2, Percentage, 1500)}, 87500},
		{"phần trăm trước, số tiền sau", []Discount{mk(1, Fixed, 20000), mk(2, Percentage, 1000)}, 55000},
		{"60% + 60% không âm tiền", []Discount{mk(1, Percentage, 6000), mk(2, Percentage, 6000)}, 350000},
		{"mã lớn hơn giỏ", []Discount{mk(1, Fixed, 999999)}, 350000},
	} {
		t.Run(c.name, func(t *testing.T) {
			lines := []Line{line(1, tee, 1, 100000), line(2, polo, 1, 50000), line(3, heavy, 1, 200000)}
			if r := calculate(t, Input{Lines: lines, Discounts: c.ds, ShippingMethodID: standard}); r.Quote.DiscountTotal != c.want {
				t.Errorf("giảm %d, muốn %d", r.Quote.DiscountTotal, c.want)
			}
		})
	}
}

// "Giảm 20%, tối đa 100.000đ": mức tối đa tính cho cả đơn, không phải cho từng dòng.
func TestMaxDiscount(t *testing.T) {
	lines := []Line{line(1, tee, 2, 150_000), line(2, polo, 1, 300_000), line(3, heavy, 1, 400_000)}
	mk := func(kind Kind, bps, most int64, gets ...int64) Discount {
		return Discount{ID: 1, Code: "X", Kind: kind, ValueType: Percentage, Value: bps, MaxDiscount: most, Gets: Targets{All: gets == nil, ProductIDs: gets},
			Buys: Targets{ProductIDs: []int64{tee}}, BuysQuantity: 1, GetsQuantity: 1, CombinesProduct: true, CombinesOrder: true}
	}
	other := mk(AmountOffOrder, 1000, 0)
	other.ID, other.Code = 2, "Y"
	for _, c := range []struct {
		name string
		ds   []Discount
		off  []int64
	}{
		{"không giới hạn", []Discount{mk(AmountOffOrder, 2000, 0)}, []int64{60_000, 60_000, 80_000}},
		{"cả đơn", []Discount{mk(AmountOffOrder, 2000, 100_000)}, []int64{30_000, 30_000, 40_000}},
		{"vừa bằng mức tối đa", []Discount{mk(AmountOffOrder, 2000, 200_000)}, []int64{60_000, 60_000, 80_000}},
		{"theo sản phẩm", []Discount{mk(AmountOffProducts, 2000, 70_000, tee, heavy)}, []int64{30_000, 0, 40_000}},
		{"phần lẻ không làm vượt mức", []Discount{mk(AmountOffProducts, 2000, 10, tee, polo, heavy)}, []int64{3, 3, 4}},
		{"mua áo, giảm nửa giá polo", []Discount{mk(BuyXGetY, 5000, 100_000, polo)}, []int64{0, 100_000, 0}},
		{"mã kia tính trên tiền còn lại, không bị giới hạn theo", []Discount{mk(AmountOffProducts, 5000, 100_000, heavy), other}, []int64{30_000, 30_000, 130_000}},
	} {
		t.Run(c.name, func(t *testing.T) {
			for l, q := range calculate(t, Input{Lines: lines, Discounts: c.ds, ShippingMethodID: standard}).Quote.Lines {
				if got := sum(q.Allocations); got != c.off[l] {
					t.Errorf("dòng %d giảm %d, muốn %d", l+1, got, c.off[l])
				}
			}
		})
	}

	// 50% nghe lợi hơn 20%, nhưng bị giới hạn nên thua: khách được mã lợi hơn.
	half, fifth := mk(AmountOffOrder, 5000, 50_000), mk(AmountOffOrder, 2000, 0)
	half.CombinesOrder, fifth.ID, fifth.Code = false, 2, "Y"
	if r := calculate(t, Input{Lines: lines, Discounts: []Discount{half, fifth}, ShippingMethodID: standard}); r.Quote.DiscountTotal != 200_000 || r.Codes[0].Reason != ReasonBetterChosen {
		t.Errorf("giảm %d, mã %+v", r.Quote.DiscountTotal, r.Codes)
	}
}

// Giá đã gồm thuế: khách trả đúng giá, thuế = tiền × thuế suất / (1 + thuế suất).
func TestTaxIncluded(t *testing.T) {
	for _, c := range []struct {
		amount int64
		bps    float64
		want   int64
	}{
		{459_000, 1000, 41_727}, {110_000, 1000, 10_000}, {108_000, 800, 8_000}, {100_000, 0, 0}, {100_000, 887.5, 8_152},
		{5, 1000, 0}, {6, 1000, 1}, {5_500, 1000, 500}, {1 << 60, 1000, 104_811_045_873_349_725}, {1 << 60, 10_000, 1 << 59},
	} {
		if got := included(c.amount, c.bps); got != c.want {
			t.Errorf("thuế trong %d với %g: %d, đúng ra %d", c.amount, c.bps, got, c.want)
		}
	}
	in := Input{Lines: []Line{line(1, 1, 1, 459_000)}, ShippingMethodID: express, TaxIncluded: true}
	q := calculate(t, in).Quote
	if q.Total != 459_000+q.ShippingTotal || q.TaxTotal != 41_727+included(q.ShippingTotal, 1000) || q.ShippingTotal == 0 {
		t.Errorf("%+v", q)
	}
	in.Lines[0].Taxable = false // không có hàng chịu thuế thì phí ship cũng không
	if q := calculate(t, in).Quote; q.TaxTotal != 0 || q.Total != 459_000+q.ShippingTotal {
		t.Errorf("hàng không chịu thuế: %+v", q)
	}
}

// Sách 7%, phần còn lại 19% như ở Đức. Phí ship 30.000 chia theo tiền hàng của từng thuế suất.
func TestTaxPerLine(t *testing.T) {
	in := Input{Lines: []Line{line(1, tee, 1, 100_000), line(2, polo, 1, 300_000)}, ShippingMethodID: express, TaxIncluded: true}
	in.Lines[0].TaxRateBps, in.Lines[1].TaxRateBps = 700, 1900
	check := func(name string, tax, shipping int64) {
		t.Helper()
		q := calculate(t, in).Quote
		if q.TaxTotal != tax+shipping || q.Shipping.Tax != shipping || q.Lines[1].TaxRateBps != in.Lines[1].TaxRateBps {
			t.Errorf("%s: %+v, thuế phí ship %d", name, q, q.Shipping.Tax)
		}
	}
	check("hai thuế suất", 6_542+47_899, 491+3_592) // 7% trong 7.500 và 19% trong 22.500
	in.Lines[0].TaxRateBps = 0
	check("hàng 0%", 47_899, 3_592)
	in.Lines[0].Taxable = false // khác với 0%: không kéo phí ship theo
	check("hàng không chịu thuế", 47_899, included(30_000, 1900))
	in.Lines[1].UnitPrice = 0
	check("hàng tặng", 0, included(30_000, 1900))
	in.TaxIncluded, in.Lines[0].Taxable, in.Lines[0].TaxRateBps, in.Lines[1].UnitPrice = false, true, 700, 300_000
	check("thuế cộng thêm", 7_000+57_000, 0)
	// 8,875% của New York: $104.91 chịu $9.31, còn 8,88% thì thành $9.32.
	in.Lines[0].UnitPrice, in.Lines[0].TaxRateBps, in.Lines[1].UnitPrice = 10_491, 887.5, 0
	check("thuế suất lẻ", 931, 0)
}

func TestSpreadIsExact(t *testing.T) {
	for _, c := range []struct {
		amount int64
		base   []int64
		want   []int64
	}{
		{10, []int64{100, 100, 100}, []int64{4, 3, 3}},
		{100, []int64{333, 333, 334}, []int64{33, 33, 34}},
		{5, []int64{0, 3}, []int64{0, 3}},
		{7, []int64{0, 0}, []int64{0, 0}},
		{900_000_000_000_000, []int64{500_000_000_000_000, 500_000_000_000_000}, []int64{450_000_000_000_000, 450_000_000_000_000}},
	} {
		if got := spread(c.amount, c.base); !slices.Equal(got, c.want) {
			t.Errorf("spread(%d, %v) = %v, muốn %v", c.amount, c.base, got, c.want)
		}
	}
}

func TestRejectsBadInput(t *testing.T) {
	for name, in := range map[string]Input{
		"giỏ trống":        {},
		"số lượng 0":       {Lines: []Line{line(1, tee, 0, 1)}},
		"giá âm":           {Lines: []Line{line(1, tee, 1, -1)}},
		"thuế âm":          {Lines: []Line{{ID: 1, Quantity: 1, TaxRateBps: -1}}},
		"tràn số":          {Lines: []Line{line(1, tee, 1<<40, 1<<40)}},
		"giảm hơn 100%":    {Lines: []Line{line(1, hihi, 1, 1)}, Discounts: []Discount{{ValueType: Percentage, Value: 10001}}},
		"tối đa âm":        {Lines: []Line{line(1, hihi, 1, 1)}, Discounts: []Discount{{ValueType: Percentage, Value: 1, MaxDiscount: -1}}},
		"thiếu loại giảm":  {Lines: []Line{line(1, hihi, 1, 1)}, Discounts: []Discount{{Value: 5}}},
		"bớt quá 100%":     {Lines: []Line{line(1, hihi, 1, 1)}, Manual: ManualDiscount{Percentage, 10001}},
		"quá nhiều mã một": {Lines: []Line{line(1, hihi, 1, 1)}, Discounts: make([]Discount, maxDiscounts+1)},
	} {
		if _, err := Calculate(in, ship); err == nil {
			t.Errorf("%s: phải báo lỗi", name)
		}
	}
}

// checkInvariants là những điều phải luôn đúng, và cũng là những điều place_order kiểm tra lại.
func checkInvariants(t *testing.T, in Input, r *Result) {
	t.Helper()
	q := r.Quote
	var sub, off, tax int64
	byDiscount := make([]int64, len(q.Discounts))
	kind := map[int64]*Discount{}
	for i := range in.Discounts {
		kind[in.Discounts[i].ID] = &in.Discounts[i]
	}
	for i, l := range q.Lines {
		gross := l.UnitPrice * l.Quantity
		if len(l.Allocations) != len(q.Discounts) || slices.ContainsFunc(l.Allocations, func(a int64) bool { return a < 0 }) || sum(l.Allocations) > gross || in.TaxIncluded && l.Tax > gross-sum(l.Allocations) {
			t.Fatalf("dòng %d phân bổ sai: %+v", i, l)
		}
		product := 0
		for k, a := range l.Allocations {
			byDiscount[k] += a
			d := kind[q.Discounts[k].DiscountID]
			if d == nil {
				if only := q.Discounts[k].CartLineID; a > 0 && only != 0 && only != l.CartLineID {
					t.Fatalf("bớt cho dòng %d mà trừ vào dòng %d", only, l.CartLineID)
				}
				continue
			}
			if a > 0 && d.Class() == ClassProduct {
				product++
			}
			if a > 0 && d.Class() == ClassShipping {
				t.Fatalf("mã phí ship trừ vào tiền hàng: %+v", l)
			}
		}
		if product > 1 {
			t.Fatalf("dòng %d nhận %d mã sản phẩm", i, product)
		}
		sub, off, tax = sub+gross, off+sum(l.Allocations), tax+l.Tax
	}
	if q.Shipping != nil {
		if q.Shipping.Tax > 0 && !in.TaxIncluded || q.Shipping.Tax > q.Shipping.Price-sum(q.Shipping.Allocations) {
			t.Fatalf("thuế phí ship sai: %+v", q.Shipping)
		}
		tax += q.Shipping.Tax
		if len(q.Shipping.Allocations) != len(q.Discounts) || sum(q.Shipping.Allocations) > q.Shipping.Price {
			t.Fatalf("phân bổ phí ship sai: %+v", q.Shipping)
		}
		for k, a := range q.Shipping.Allocations {
			byDiscount[k] += a
		}
		off += sum(q.Shipping.Allocations)
	}
	added := tax
	if in.TaxIncluded {
		added = 0
	}
	if q.TaxIncluded != in.TaxIncluded || q.Subtotal != sub || q.DiscountTotal != off || q.TaxTotal != tax || q.Total != sub-off+q.ShippingTotal+added {
		t.Fatalf("tổng không khớp từng dòng: %+v", q)
	}
	var staff int64
	for i, a := range q.Discounts {
		if byDiscount[i] == 0 {
			t.Fatalf("mã %d được ghi nhận dù không giảm đồng nào", a.DiscountID)
		}
		if a.DiscountID == 0 {
			staff += byDiscount[i]
			continue
		}
		if most := kind[a.DiscountID].MaxDiscount; most > 0 && byDiscount[i] > most {
			t.Fatalf("mã %d giảm %d, quá mức tối đa %d", a.DiscountID, byDiscount[i], most)
		}
		for _, b := range q.Discounts[i+1:] {
			if b.DiscountID != 0 && !combinable(kind[a.DiscountID], kind[b.DiscountID]) {
				t.Fatalf("mã %d và %d không được dùng chung", a.DiscountID, b.DiscountID)
			}
		}
	}
	if q.ManualTotal != staff {
		t.Fatalf("nhân viên bớt %d, các khoản cộng lại là %d", q.ManualTotal, staff)
	}
}

func randomInput(r *rand.Rand, discounts int) Input {
	coin := func() bool { return r.IntN(2) == 0 }
	staff := func() ManualDiscount {
		return []ManualDiscount{{}, {}, {}, {Percentage, 1 + r.Int64N(10000)}, {Fixed, 1 + r.Int64N(300000)}}[r.IntN(5)]
	}
	in := Input{TaxIncluded: coin(), ShippingMethodID: int64(r.IntN(3)), Manual: staff()}
	for i := range 1 + r.IntN(5) {
		in.Lines = append(in.Lines, Line{ID: int64(i + 1), VariantID: int64(r.IntN(6)), ProductID: int64(r.IntN(4)), CollectionIDs: []int64{int64(r.IntN(3))},
			Quantity: 1 + r.Int64N(7), UnitPrice: r.Int64N(200000), Taxable: r.IntN(5) > 0,
			TaxRateBps: []float64{0, 700, 887.5, 1900}[r.IntN(4)], RequiresShipping: r.IntN(5) > 0, Manual: staff()})
	}
	targets := func() Targets {
		switch r.IntN(4) {
		case 0:
			return Targets{All: true}
		case 1:
			return Targets{ProductIDs: []int64{int64(r.IntN(4)), int64(r.IntN(4))}}
		case 2:
			return Targets{VariantIDs: []int64{int64(r.IntN(6)), int64(r.IntN(6))}}
		}
		return Targets{CollectionIDs: []int64{int64(r.IntN(3))}}
	}
	for i := range discounts {
		d := Discount{ID: int64(i + 1), Code: "X", Kind: []Kind{AmountOffProducts, AmountOffProducts, AmountOffOrder, BuyXGetY, FreeShipping}[r.IntN(5)],
			ValueType: Percentage, Value: 100 * (1 + r.Int64N(100)), PerItem: coin(), Buys: targets(), Gets: targets(),
			BuysQuantity: 1 + r.Int64N(3), GetsQuantity: 1 + r.Int64N(2), UsesPerOrder: r.Int64N(3),
			CombinesProduct: r.IntN(3) > 0, CombinesOrder: r.IntN(3) > 0, CombinesShipping: r.IntN(3) > 0}
		if coin() {
			d.ValueType, d.Value = Fixed, 1+r.Int64N(100000)
		} else if d.Kind != FreeShipping && coin() {
			d.MaxDiscount = 1 + r.Int64N(100000)
		}
		if r.IntN(3) == 0 {
			d.MinSubtotal, d.MinQuantity = r.Int64N(400000), r.Int64N(6)
		}
		if d.Kind == FreeShipping && coin() {
			d.MaxShippingPrice = new(r.Int64N(60000))
		}
		in.Discounts = append(in.Discounts, d)
	}
	return in
}

func TestRandomCartsKeepInvariants(t *testing.T) {
	r := rand.New(rand.NewPCG(1, 2))
	for range 30000 {
		calculate(t, randomInput(r, r.IntN(9)))
	}
}

// So với cách thử hết mọi nhóm mã dùng chung được, viết theo lối thẳng tuột nhất.
func bruteForce(c *calc) *evaluation {
	best := c.evaluate(0)
	n := len(c.in.Discounts)
next:
	for set := uint64(1); set < 1<<n; set++ {
		for i := range n {
			for j := range i {
				if set&(1<<i) != 0 && set&(1<<j) != 0 && !combinable(&c.in.Discounts[i], &c.in.Discounts[j]) {
					continue next
				}
			}
		}
		if e := c.evaluate(set); c.better(e, best) {
			best = e
		}
	}
	return best
}

// Khi có quá nhiều mã, tìm kiếm chỉ gần đúng: chấp nhận trượt dưới 1% trên các giỏ ngẫu nhiên rất rối.
func TestSearch(t *testing.T) {
	defer func(n int) { exactLimit = n }(exactLimit)
	exact, runs := exactLimit, 20000
	missed := map[int]int{}
	r := rand.New(rand.NewPCG(3, 4))
	for range runs {
		in := randomInput(r, 1+r.IntN(7))
		var best *evaluation
		for _, limit := range []int{exact, -1} {
			exactLimit = limit
			c := &calc{in: in, ship: ship, memo: map[uint64]*evaluation{}}
			if err := c.prepare(); err != nil {
				t.Fatal(err)
			}
			got := c.search()
			if best == nil {
				best = bruteForce(c)
			}
			if c.better(best, got) {
				missed[limit]++
			}
		}
	}
	t.Logf("tìm gần đúng trượt %d/%d", missed[-1], runs)
	if missed[exact] > 0 || missed[-1] > runs/100 {
		t.Errorf("chưa phải tốt nhất: %d/%d giỏ, tìm gần đúng %d/%d giỏ", missed[exact], runs, missed[-1], runs)
	}
}

func BenchmarkTypicalCart(b *testing.B) {
	in := Input{Lines: []Line{line(1, tee, 2, 150000), line(2, polo, 1, 219000), line(3, hihi, 1, 5)}, Discounts: []Discount{buy2get1, vip15, freeship, auto10}, ShippingMethodID: express}
	for b.Loop() {
		if _, err := Calculate(in, ship); err != nil {
			b.Fatal(err)
		}
	}
}

func BenchmarkFortyDiscountsAllCombinable(b *testing.B) {
	in := randomInput(rand.New(rand.NewPCG(5, 6)), maxDiscounts)
	for i := range in.Discounts {
		d := &in.Discounts[i]
		d.CombinesProduct, d.CombinesOrder, d.CombinesShipping = true, true, true
	}
	for b.Loop() {
		if _, err := Calculate(in, ship); err != nil {
			b.Fatal(err)
		}
	}
}
