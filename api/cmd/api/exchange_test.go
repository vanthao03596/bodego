package main

import (
	"fmt"
	"strings"
	"testing"
	"uuid"
)

// The customer has an M that is too small. They get an L, which costs 20,000 more, and later their money for the other M.
func TestExchange(t *testing.T) {
	app := newTestApp(t)
	app.taxes(t, 1000, true)
	b, p, location := openShopIn(t, app)
	m, l := p.Variants[0], p.Variants[1]
	b.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", l.InventoryItemID), fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":2,"reason":"received"}`, uuid.New(), location.ID))
	o := placeOrder(t, b, m.ID, 2) // 200,000 + 30,000
	path := fmt.Sprintf("/v1/orders/%d", o.ID)
	do := func(action, format string, args ...any) {
		t.Helper()
		b.want(200, "POST", path+action, fmt.Sprintf(format, args...)).decode(t, &o)
	}
	do("/payments", `{"key":"%s","amount":230000,"gateway":"cash"}`, uuid.New())
	line := o.FulfillmentOrders[0].Lines[0].ID
	do("/fulfillments", `{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":2}]}`, uuid.New(), o.FulfillmentOrders[0].ID, line)

	type settlement struct{ Returned, Fees, Exchanged, Expected, Balance int64 }
	terms := func(quantity int, exchange string) string {
		return fmt.Sprintf(`"items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":%d,"reason":"too_small"}],"exchange":[%s],"shippingFee":15000`, o.Fulfillments[0].ID, line, quantity, exchange)
	}
	want := func(url, body string, want settlement) {
		t.Helper()
		var got settlement
		b.want(200, "POST", path+url, body).decode(t, &got)
		if got != want {
			t.Errorf("%s: %+v, want %+v", url, got, want)
		}
	}
	oneL := fmt.Sprintf(`{"variantId":%d,"quantity":1}`, l.ID)
	want("/returns/preview", "{"+terms(1, oneL)+"}", settlement{100_000, 15_000, 120_000, 0, -35_000})
	res := b.want(409, "POST", path+"/returns/preview", "{"+terms(1, fmt.Sprintf(`{"variantId":%d,"quantity":3}`, l.ID))+"}")
	if !strings.Contains(res.body, "Tee / L") {
		t.Errorf("which one is out of stock? %s", res.body)
	}
	b.want(422, "POST", path+"/returns/preview", "{"+terms(1, fmt.Sprintf(`{"variantId":%d,"quantity":1,"discount":120001}`, l.ID))+"}")
	stock(t, b, l.InventoryItemID, location.ID, [4]int64{2, 0, 0, 0})

	do("/returns", `{"key":"%s",%s}`, uuid.New(), terms(2, oneL))
	r := o.Returns[0]
	if len(r.Exchange) != 1 || r.Exchange[0].UnitPrice != 120_000 || r.Exchange[0].Location == nil || r.Value != 185_000 || o.Balance != 0 {
		t.Fatalf("return with an exchange: %+v", o)
	}
	stock(t, b, l.InventoryItemID, location.ID, [4]int64{1, 1, 0, 0})
	back := fmt.Sprintf("/returns/%d", r.ID)
	do(back+"/exchange", `{"items":[{"variantId":%d,"quantity":2}]}`, l.ID)
	stock(t, b, l.InventoryItemID, location.ID, [4]int64{0, 2, 0, 0})
	do(back+"/exchange", `{"items":[%s]}`, oneL)

	// The L goes out first. Nobody asks for its price while an M is on its way.
	b.want(200, "POST", path+back+"/exchange/send", "").decode(t, &o)
	if o.Balance != 0 || o.Expected != 120_000 || o.Returns[0].ExchangeSentAt == nil || len(o.Lines) != 2 || o.CurrentTotal != 350_000 {
		t.Errorf("sent first: %+v", o)
	}
	b.want(409, "POST", path+back+"/exchange", `{"items":[]}`)
	arrival := func(quantity int) string {
		return fmt.Sprintf(`"locationId":%d,"items":[{"returnLineId":%d,"quantity":%d,"restock":true}]`, location.ID, o.Returns[0].Lines[0].ID, quantity)
	}
	want(back+"/receipts/preview", "{"+arrival(1)+"}", settlement{100_000, 15_000, 120_000, 35_000, 0})
	want(back+"/receipts/preview", "{"+arrival(2)+"}", settlement{200_000, 15_000, 120_000, 0, 65_000})
	// Refunding takes a permission of its own.
	receipt := fmt.Sprintf(`{"key":"%s","refund":65000,%s}`, uuid.New(), arrival(2))
	warehouse := app.staff(t, "warehouse", "orders.view", "orders.return")
	warehouse.want(403, "POST", path+back+"/receipts", receipt)
	b.want(409, "POST", path+back+"/receipts", strings.Replace(receipt, "65000", "64000", 1))
	for range 2 {
		b.want(200, "POST", path+back+"/receipts", receipt).decode(t, &o)
	}
	if o.Balance != 0 || o.Refunded != 65_000 || o.Returns[0].Status != "closed" || o.FulfillmentStatus != "partially_fulfilled" {
		t.Errorf("in the end: %+v", o)
	}
	stock(t, b, m.InventoryItemID, location.ID, [4]int64{10, 0, 0, 0})
	stock(t, b, l.InventoryItemID, location.ID, [4]int64{1, 1, 0, 0})
	b.want(404, "POST", fmt.Sprintf("/v1/orders/%d%s/close", o.ID+1, back), "")
}
