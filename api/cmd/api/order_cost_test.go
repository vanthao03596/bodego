package main

import (
	"fmt"
	"strings"
	"testing"
	"uuid"
)

type costedOrder struct {
	orderDetail
	Profit *struct {
		Goods int64
		Cost  *int64
	}
	Lines []struct{ UnitCost *int64 }
}

// An order keeps what its products cost when they were ordered.
func TestOrdersKeepTheirCost(t *testing.T) {
	b, p, location := openShop(t)
	variant := p.Variants[0].ID
	cost := func(cost string) {
		t.Helper()
		b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"options":[{"name":"Size","values":["M"]}],
			"variants":[{"id":%d,"optionValues":["M"],"price":100000,"sku":"TEE-M","unitCost":%s,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false,"weightG":200}]}`, variant, cost))
	}
	// check reads the order and its row in the list and the file. A cost of -1 is one that isn't known.
	check := func(what string, id, goods, cost int64) costedOrder {
		t.Helper()
		var o costedOrder
		b.want(200, "GET", fmt.Sprintf("/v1/orders/%d", id), "").decode(t, &o)
		got := int64(-1)
		if o.Profit.Cost != nil {
			got = *o.Profit.Cost
		}
		if o.Profit.Goods != goods || got != cost {
			t.Errorf("%s: goods %d and cost %d, want %d and %d", what, o.Profit.Goods, got, goods, cost)
		}
		for _, path := range []string{"/v1/orders", "/v1/orders/export"} {
			var list struct {
				Items []struct {
					ID     int64
					Profit *int64
				}
			}
			b.want(200, "GET", path, "").decode(t, &list)
			for _, row := range list.Items {
				if row.ID == id && (cost < 0) != (row.Profit == nil) || row.ID == id && row.Profit != nil && *row.Profit != goods-cost {
					t.Errorf("%s: %s has a profit of %v", what, path, row.Profit)
				}
			}
		}
		return o
	}

	early := place(t, b, draft(variant, 1, 1, ""))
	check("no cost yet", early.ID, 100_000, -1)
	cost("40000")
	check("a cost that came later", early.ID, 100_000, 40_000)

	o := place(t, b, draft(variant, 3, 1, ""))
	path := fmt.Sprintf("/v1/orders/%d", o.ID)
	cost("60000")
	check("after the cost went up", o.ID, 300_000, 120_000)
	b.want(200, "POST", path+"/items", fmt.Sprintf(`{"key":"%s","variantId":%d,"quantity":1}`, uuid.New(), variant))
	if o := check("with one more", o.ID, 400_000, 180_000); *o.Lines[0].UnitCost != 40_000 || *o.Lines[1].UnitCost != 60_000 {
		t.Errorf("lines: %+v", o.Lines)
	}
	cost("null")
	check("after the cost was cleared", o.ID, 400_000, 180_000)

	// Taken off: one goes back into stock, one was damaged.
	for _, restock := range []bool{true, false} {
		b.want(200, "POST", path+"/removals", fmt.Sprintf(`{"key":"%s","items":[{"fulfillmentOrderLineId":%d,"quantity":1}],"restock":%t,"reason":"other"}`,
			uuid.New(), o.FulfillmentOrders[0].Lines[0].ID, restock))
	}
	check("with one back in stock and one lost", o.ID, 200_000, 140_000)

	// The last of the first three is shipped and comes back.
	b.want(200, "POST", path+"/fulfillments", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":1}]}`,
		uuid.New(), o.FulfillmentOrders[0].ID, o.FulfillmentOrders[0].Lines[0].ID)).decode(t, &o)
	b.want(200, "POST", path+"/returns", fmt.Sprintf(`{"key":"%s","shippingFee":0,"items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"other"}]}`,
		uuid.New(), o.Fulfillments[0].ID, o.FulfillmentOrders[0].Lines[0].ID)).decode(t, &o)
	b.want(200, "POST", fmt.Sprintf("%s/returns/%d/receipts", path, o.Returns[0].ID), fmt.Sprintf(`{"key":"%s","locationId":%d,"items":[{"returnLineId":%d,"quantity":1,"restock":true}]}`,
		uuid.New(), location.ID, o.Returns[0].Lines[0].ID))
	check("after the return", o.ID, 100_000, 100_000)

	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/cancel", early.ID), `{"reason":"customer","restock":true}`)
	check("cancelled", early.ID, 0, 0)
}

func TestOrderCostsAreHidden(t *testing.T) {
	app := newTestApp(t)
	b, p, _ := openShopIn(t, app)
	if _, err := app.pool.Exec(t.Context(), `UPDATE inventory_item SET unit_cost = 41234`); err != nil {
		t.Fatal(err)
	}
	o := place(t, b, draft(p.Variants[0].ID, 1, 1, ""))
	paths := []string{fmt.Sprintf("/v1/orders/%d", o.ID), "/v1/orders", "/v1/orders/export"}
	seller := app.staff(t, "seller", "orders.view", "products.view", "export")
	for _, path := range paths {
		body := seller.want(200, "GET", path, "").body
		if !strings.Contains(body, `"profit":null`) || strings.Contains(body, "41234") || strings.Contains(body, "58766") {
			t.Errorf("%s shows the cost: %s", path, body)
		}
	}
	app.allow(t, "seller", "orders.view", "products.view", "export", "costs.view")
	for _, path := range paths {
		if body := seller.want(200, "GET", path, "").body; !strings.Contains(body, "41234") && !strings.Contains(body, "58766") {
			t.Errorf("%s hides the cost: %s", path, body)
		}
	}
}
