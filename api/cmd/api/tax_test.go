package main

import (
	"fmt"
	"testing"

	"uuid"

	"github.com/vanthao03596/tanstack-admin/api/internal/config"
)

type taxedOrder struct {
	orderDetail
	TaxTotal, CurrentTotal int64
	TaxIncluded            bool
	Profit                 *struct{ Goods int64 }
}

// Prices include VAT: customers pay the price, and the shop's numbers leave the VAT out.
func TestTaxIncluded(t *testing.T) {
	app := newTestApp(t, func(s *config.Shop) { s.TaxIncluded = true })
	b, p, location := openShopIn(t, app)
	variant := p.Variants[0].ID
	b.want(201, "POST", "/v1/discounts", `{"title":"Ten","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,"startsAt":"2020-01-01T00:00:00Z","codes":["TEN"]}`)

	path := "/v1/draft-orders/" + uuid.New().String()
	var q struct {
		Total, TaxTotal int64
		TaxIncluded     bool
	}
	b.want(200, "PUT", path, draft(variant, 3, 1, `"TEN"`)).decode(t, &q)
	// 270,000 of products hold 24,545 of VAT, and 30,000 of delivery 2,727.
	if q.Total != 300_000 || q.TaxTotal != 27_272 || !q.TaxIncluded {
		t.Fatalf("quote: %+v", q)
	}
	var o taxedOrder
	b.want(201, "POST", path+"/place", `{"total":300000}`).decode(t, &o)
	if o.Total != 300_000 || o.TaxTotal != 27_272 || !o.TaxIncluded || o.Profit.Goods != 245_455 {
		t.Fatalf("order: %+v", o)
	}

	path = fmt.Sprintf("/v1/orders/%d", o.ID)
	do := func(action, format string, args ...any) {
		t.Helper()
		o = taxedOrder{}
		b.want(200, "POST", path+action, fmt.Sprintf(format, args...)).decode(t, &o)
	}
	sales := func(goods, discounts, returns, shipping, tax, total int64) {
		t.Helper()
		var s struct {
			Breakdown struct{ Goods, Discounts, Returns, Shipping, Tax, Total int64 }
		}
		b.want(200, "GET", "/v1/dashboard/summary?range=7d", "").decode(t, &s)
		if d := s.Breakdown; d.Goods != goods || d.Discounts != discounts || d.Returns != returns || d.Shipping != shipping || d.Tax != tax || d.Total != total {
			t.Errorf("sales: %+v", d)
		}
	}
	sales(272_727, 27_272, 0, 27_273, 27_272, 300_000)

	do("/payments", `{"key":"%s","amount":300000,"gateway":"cod"}`, uuid.New())
	line := o.FulfillmentOrders[0].Lines[0].ID
	do("/fulfillments", `{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":3}]}`, uuid.New(), o.FulfillmentOrders[0].ID, line)
	do("/returns", `{"key":"%s","shippingFee":0,"items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"other"}]}`, uuid.New(), o.Fulfillments[0].ID, line)
	do(fmt.Sprintf("/returns/%d/receipts", o.Returns[0].ID), `{"key":"%s","locationId":%d,"items":[{"returnLineId":%d,"quantity":1,"restock":true}]}`, uuid.New(), location.ID, o.Returns[0].Lines[0].ID)
	// The customer gets back what they paid for one, not that plus the VAT in it.
	if o.CurrentTotal != 210_000 || o.Balance != 90_000 || o.Profit.Goods != 163_637 {
		t.Errorf("returned: %+v", o)
	}
	sales(272_727, 27_272, 81_818, 27_273, 19_090, 210_000)

	book := func(want taxNumbers) {
		t.Helper()
		var r taxReport
		b.want(200, "GET", "/v1/reports/tax?range=year", "").decode(t, &r)
		if r.Totals != want {
			t.Errorf("in the books: %+v, want %+v", r.Totals, want)
		}
	}
	shipped := taxNumbers{Goods: 245_455, Shipping: 27_273, Returns: 81_818, Revenue: 190_910, Tax: 19_090, Total: 210_000}
	book(shipped)
	do("/items", `{"key":"%s","variantId":%d,"quantity":1}`, uuid.New(), variant)
	book(shipped) // Nothing until it leaves.
	if o.CurrentTotal != 310_000 || o.TaxTotal != 27_272+9_091 {
		t.Errorf("added: %+v", o)
	}
	sales(363_636, 27_272, 81_818, 27_273, 28_181, 310_000)
}

// A shop that doesn't charge VAT, such as a household business.
func TestNoTax(t *testing.T) {
	b, p, _ := openShopIn(t, newTestApp(t, func(s *config.Shop) { s.TaxIncluded, s.TaxRateBps = true, 0 }))
	path := "/v1/draft-orders/" + uuid.New().String()
	b.want(200, "PUT", path, draft(p.Variants[0].ID, 3, 1, ""))
	var o taxedOrder
	b.want(201, "POST", path+"/place", `{"total":330000}`).decode(t, &o)
	if o.Total != 330_000 || o.TaxTotal != 0 || o.Profit.Goods != 300_000 {
		t.Errorf("order: %+v", o)
	}
}
