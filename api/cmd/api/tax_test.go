package main

import (
	"fmt"
	"testing"

	"uuid"
)

type taxedOrder struct {
	orderDetail
	TaxTotal, CurrentTotal int64
	TaxIncluded            bool
	Profit                 *struct{ Goods int64 }
}

// Prices include VAT: customers pay the price, and the shop's numbers leave the VAT out.
func TestTaxIncluded(t *testing.T) {
	app := newTestApp(t)
	app.taxes(t, 1000, true)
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

// A shop that doesn't charge VAT.
func TestNoTax(t *testing.T) {
	app := newTestApp(t)
	app.taxes(t, 0, true)
	b, p, _ := openShopIn(t, app)
	path := "/v1/draft-orders/" + uuid.New().String()
	b.want(200, "PUT", path, draft(p.Variants[0].ID, 3, 1, ""))
	var o taxedOrder
	b.want(201, "POST", path+"/place", `{"total":330000}`).decode(t, &o)
	if o.Total != 330_000 || o.TaxTotal != 0 || o.Profit.Goods != 300_000 {
		t.Errorf("order: %+v", o)
	}
}

// Staff choose whether prices include tax. What was sold before stays as it was.
func TestTaxSettings(t *testing.T) {
	app := newTestApp(t)
	b, p, location := openShopIn(t, app)
	type settings struct {
		RateBps                                         float64
		SalesIncluded, PurchaseIncluded, PurchaseInCost bool
	}
	var s settings
	b.want(200, "GET", "/v1/tax-settings", "").decode(t, &s)
	if s != (settings{RateBps: 1000}) {
		t.Errorf("at first: %+v", s)
	}
	b.want(201, "POST", "/v1/channels", `{"name":"Website"}`)
	added := place(t, b, draft(p.Variants[0].ID, 1, 1, ""))
	menu := func(included, onTop bool) {
		t.Helper()
		var shop struct{ TaxIncluded, TaxAdded bool }
		b.want(200, "GET", "/v1/store/shop", "").decode(t, &shop)
		if shop.TaxIncluded != included || shop.TaxAdded != onTop {
			t.Errorf("on the website: %+v", shop)
		}
	}
	menu(false, true)

	app.staff(t, "viewer", "products.view").want(403, "PATCH", "/v1/tax-settings", `{"salesIncluded":true}`)
	b.want(422, "PATCH", "/v1/tax-settings", `{"rateBps":10001}`)
	b.want(422, "PATCH", "/v1/tax-settings", `{"salesIncluded":null}`)
	b.want(200, "PATCH", "/v1/tax-settings", `{"rateBps":800,"salesIncluded":true,"purchaseIncluded":true,"seen":{"rateBps":1000,"salesIncluded":false,"purchaseIncluded":false}}`).decode(t, &s)
	b.want(409, "PATCH", "/v1/tax-settings", `{"rateBps":500,"seen":{"rateBps":1000}}`)
	if s != (settings{RateBps: 800, SalesIncluded: true, PurchaseIncluded: true}) {
		t.Errorf("changed: %+v", s)
	}
	menu(true, false)

	included := place(t, b, draft(p.Variants[0].ID, 1, 1, ""))
	for _, want := range []struct {
		id, total, tax int64
		included       bool
	}{{added.ID, 140_000, 10_000, false}, {included.ID, 130_000, 9_629, true}} {
		var o taxedOrder
		b.want(200, "GET", fmt.Sprintf("/v1/orders/%d", want.id), "").decode(t, &o)
		if o.Total != want.total || o.TaxTotal != want.tax || o.TaxIncluded != want.included {
			t.Errorf("want %+v: %+v", want, o)
		}
	}
	b.want(200, "PATCH", "/v1/tax-settings", `{"rateBps":0}`)
	menu(false, false)
	var log struct {
		Items []struct {
			Details struct {
				Changes []struct{ Field string }
			}
		}
	}
	b.want(200, "GET", "/v1/activity?subject=tax-settings&dir=asc", "").decode(t, &log)
	if len(log.Items) != 2 || len(log.Items[0].Details.Changes) != 3 {
		t.Errorf("the log: %+v", log)
	}

	// Ten for 108,000 each with 8% in it, or for 100,000 without: the shop pays and stores the same.
	var supplier ref
	b.want(201, "POST", "/v1/suppliers", `{"name":"Tân Bình"}`).decode(t, &supplier)
	item := p.Variants[1].InventoryItemID
	for _, c := range []struct {
		included, inCost bool
		unitCost         int
		landed           int64
	}{{false, false, 100_000, 105_000}, {true, false, 108_000, 105_000}, {false, true, 100_000, 113_000}, {true, true, 108_000, 113_000}} {
		var o struct {
			purchaseOrder
			TaxIncluded, TaxInCost bool
		}
		b.want(201, "POST", "/v1/purchase-orders", keyed(fmt.Sprintf(
			`"supplierId":%d,"toLocationId":%d,"taxIncluded":%t,"taxInCost":%t,"place":true,"charges":[{"kind":"shipping","amount":50000}],"lines":[{"inventoryItemId":%d,"quantity":10,"unitCost":%d,"taxRateBps":800}]`,
			supplier.ID, location.ID, c.included, c.inCost, item, c.unitCost))).decode(t, &o)
		if o.Total != 1_130_000 || o.Tax != 80_000 || o.Lines[0].LandedUnitCost != c.landed || o.TaxIncluded != c.included || o.TaxInCost != c.inCost {
			t.Errorf("%+v: %+v", c, o)
		}
		b.want(409, "PATCH", fmt.Sprintf("/v1/purchase-orders/%d", o.ID), `{"taxIncluded":false}`)
		var items struct {
			Items []struct {
				ID, UnitCost int64
				TaxIncluded  *bool
			}
		}
		b.want(200, "GET", fmt.Sprintf("/v1/purchase-items?supplierId=%d", supplier.ID), "").decode(t, &items)
		if i := items.Items[0]; i.ID != item || i.UnitCost != int64(c.unitCost) || *i.TaxIncluded != c.included || items.Items[1].TaxIncluded != nil {
			t.Errorf("the next time: %+v", items)
		}
	}
}

// Food is taxed less than the rest in many countries, which also have another name for the tax.
func TestTaxOfCategories(t *testing.T) {
	app := newTestApp(t)
	b, p, _ := openShopIn(t, app)
	var food ref
	b.want(201, "POST", "/v1/categories", `{"name":"Food"}`).decode(t, &food)
	b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"categoryId":%d}`, food.ID))

	type settings struct {
		TaxName       string
		CategoryRates []struct {
			ID      int64
			Name    string
			RateBps float64
		}
	}
	var s settings
	b.want(200, "PATCH", "/v1/tax-settings", fmt.Sprintf(`{"taxName":"GST","rateBps":900,"salesIncluded":true,"categoryRates":[{"id":%d,"rateBps":887.5}],"seen":{"taxName":"VAT","categoryRates":[]}}`, food.ID)).decode(t, &s)
	if len(s.CategoryRates) != 1 || s.TaxName != "GST" || s.CategoryRates[0].Name != "Food" || s.CategoryRates[0].RateBps != 887.5 {
		t.Errorf("saved: %+v", s)
	}
	b.want(422, "PATCH", "/v1/tax-settings", `{"taxName":""}`)
	b.want(422, "PATCH", "/v1/tax-settings", `{"categoryRates":[{"id":999,"rateBps":700}]}`)
	b.want(422, "PATCH", "/v1/tax-settings", fmt.Sprintf(`{"categoryRates":[{"id":%d,"rateBps":700},{"id":%[1]d,"rateBps":0}]}`, food.ID))
	b.want(409, "PATCH", "/v1/tax-settings", `{"categoryRates":[],"seen":{"categoryRates":[]}}`)

	b.want(201, "POST", "/v1/channels", `{"name":"Website"}`)
	for _, path := range []string{"/v1/regional-settings", "/v1/store/shop"} {
		s = settings{}
		b.want(200, "GET", path, "").decode(t, &s)
		if s.TaxName != "GST" {
			t.Errorf("%s: %+v", path, s)
		}
	}

	// 100,000 of food with 8.875% in it, and 30,000 of delivery that comes with it.
	var o taxedOrder
	b.want(200, "GET", fmt.Sprintf("/v1/orders/%d", place(t, b, draft(p.Variants[0].ID, 1, 1, "")).ID), "").decode(t, &o)
	if o.Total != 130_000 || o.TaxTotal != 8_152+2_445 {
		t.Errorf("order: %+v", o)
	}
	b.want(204, "DELETE", fmt.Sprintf("/v1/categories/%d", food.ID), "")
	b.want(200, "GET", fmt.Sprintf("/v1/orders/%d", place(t, b, draft(p.Variants[0].ID, 1, 1, "")).ID), "").decode(t, &o)
	if o.TaxTotal != 8_257+2_477 {
		t.Errorf("without the category: %+v", o)
	}
}
