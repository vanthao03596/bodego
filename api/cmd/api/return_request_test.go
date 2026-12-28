package main

import (
	"fmt"
	"testing"
	"time"
	"uuid"
)

type storeReturns struct {
	Shipped             bool
	Total, CurrentTotal int64
	ReturnUntil         *time.Time
	Lines               []struct{ Quantity, Returned, Removed int64 }
	Returnable          []struct {
		ParcelID, LineID, Quantity int64
		Swaps                      []struct {
			VariantID, Difference int64
			Title                 string
			Same, SoldOut         bool
		}
	}
	Returns []struct {
		Name, Status, DeclineReason string
		ShippingFee                 int64
		Items, Exchange             []struct{ Quantity int64 }
		ExchangeSent                bool
	}
}

// A customer got two M a while ago, and asks on the website for an L and for their money.
func TestCustomersAskToReturn(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	m, l := p.Variants[0], p.Variants[1]
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":3}`, m.ID)).decode(t, &c)
	cart := "/v1/store/carts/" + c.ID + "/order"
	var placed storeOrder
	visitor.want(200, "POST", cart, fmt.Sprintf(`{"details":%s,"paymentMethod":"cod","total":%d}`, receiver, c.Total)).decode(t, &placed)
	var orders struct{ Items []struct{ ID int64 } }
	staff.want(200, "GET", "/v1/orders", "").decode(t, &orders)
	path := fmt.Sprintf("/v1/orders/%d", orders.Items[0].ID)
	var o orderDetail
	staff.want(200, "GET", path, "").decode(t, &o)
	line := o.FulfillmentOrders[0].Lines[0].ID
	staff.want(200, "POST", path+"/fulfillments", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":3}]}`, uuid.New(), o.FulfillmentOrders[0].ID, line)).decode(t, &o)
	parcel := o.Fulfillments[0].ID
	staff.want(200, "PATCH", "/v1/return-settings", `{"days":7}`)

	var seen storeReturns
	offers := func(want int64) {
		t.Helper()
		seen = storeReturns{}
		visitor.want(200, "GET", cart, "").decode(t, &seen)
		got := int64(0)
		for _, item := range seen.Returnable {
			got += item.Quantity
		}
		if got != want || (want > 0) != (seen.ReturnUntil != nil) {
			t.Errorf("the page offers to return %d until %v, want %d", got, seen.ReturnUntil, want)
		}
	}
	received := func(when string) {
		t.Helper()
		if _, err := staff.app.pool.Exec(t.Context(), `UPDATE fulfillment SET delivery_changed_at = `+when+` WHERE id = $1`, parcel); err != nil {
			t.Fatal(err)
		}
	}
	offers(0) // Still on its way.
	staff.want(200, "POST", fmt.Sprintf("%s/fulfillments/%d/delivery", path, parcel), `{"status":"delivered"}`)
	offers(3)
	// The seventh day counts until midnight in the shop's time zone, and the eighth doesn't.
	const today = `date_trunc('day', now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AT TIME ZONE 'Asia/Ho_Chi_Minh'`
	received(today + ` - interval '7 days'`)
	offers(3)
	received(today + ` - interval '7 days 1 second'`)
	offers(0)
	ask := func(quantity int64, variant int64) string {
		return fmt.Sprintf(`"key":"%s","items":[{"parcelId":%d,"lineId":%d,"quantity":%d,"reason":"too_small","note":" chật vai ","variantId":%d}]`, uuid.New(), parcel, line, quantity, variant)
	}
	visitor.want(409, "POST", cart+"/returns", "{"+ask(1, 0)+"}")
	received(`now()`)
	for _, setting := range []string{`{"online":false}`, `{"online":true,"days":0}`} {
		staff.want(200, "PATCH", "/v1/return-settings", setting)
		offers(0)
	}
	staff.want(200, "PATCH", "/v1/return-settings", `{"days":7}`)
	offers(3)

	// Nothing is held for a request, but what's sold out can't be asked for.
	swaps := seen.Returnable[0].Swaps
	if len(swaps) != 2 || !swaps[0].Same || swaps[0].SoldOut || swaps[1].Title != "L" || !swaps[1].SoldOut || swaps[1].Difference != 20_000 {
		t.Errorf("swaps: %+v", swaps)
	}
	visitor.want(409, "POST", cart+"/returns", "{"+ask(1, l.ID)+"}")
	var locations struct{ Items []struct{ ID int64 } }
	staff.want(200, "GET", "/v1/locations", "").decode(t, &locations)
	home := locations.Items[0].ID
	staff.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", l.InventoryItemID), fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":1,"reason":"received"}`, uuid.New(), home))
	swap := "{" + ask(1, l.ID) + "}"
	for range 2 { // The second time after the first answer got lost.
		visitor.want(200, "POST", cart+"/returns", swap).decode(t, &seen)
	}
	if len(seen.Returns) != 1 || seen.Returns[0].Status != "requested" || len(seen.Returns[0].Exchange) != 1 || seen.Returnable[0].Quantity != 2 {
		t.Errorf("after asking: %+v", seen)
	}
	stock(t, staff, l.InventoryItemID, home, [4]int64{1, 0, 0, 0})
	visitor.want(409, "POST", cart+"/returns", "{"+ask(3, 0)+"}")

	// Someone else needs both the number and the phone number.
	who := `"number":"` + placed.Number + `","phone":`
	visitor.want(404, "POST", "/v1/store/orders/lookup/returns", "{"+who+`"0901234568",`+ask(1, 0)+"}")
	visitor.want(200, "POST", "/v1/store/orders/lookup/returns", "{"+who+`"0901234567",`+ask(1, 0)+"}").decode(t, &seen)
	staff.want(200, "GET", path, "").decode(t, &o)
	if len(o.Returns) != 2 {
		t.Fatalf("returns: %+v", o.Returns)
	}

	answer := func(i int, what, body string) {
		t.Helper()
		staff.want(200, "POST", fmt.Sprintf("%s/returns/%d/%s", path, o.Returns[i].ID, what), body).decode(t, &o)
	}
	answer(0, "approve", `{"shippingFee":15000}`)
	answer(1, "decline", `{"reason":"Áo đã giặt"}`)
	stock(t, staff, l.InventoryItemID, home, [4]int64{0, 1, 0, 0})
	offers(2)
	if r := seen.Returns; r[0].Status != "open" || r[0].ShippingFee != 15_000 || r[1].Status != "declined" || r[1].DeclineReason != "Áo đã giặt" {
		t.Errorf("after the answers: %+v", r)
	}
	// What they get instead doesn't make the whole order one that has yet to ship. It costs 22.000 more with tax, and the postage 15.000.
	b := fmt.Sprintf(`{"key":"%s","locationId":%d,"items":[{"returnLineId":%d,"quantity":1,"restock":true}]}`, uuid.New(), home, o.Returns[0].Lines[0].ID)
	answer(0, "receipts", b)
	offers(2)
	if l := seen.Lines; len(l) != 2 || l[0].Returned != 1 || l[0].Removed != 0 || l[1].Returned != 0 {
		t.Errorf("lines after the exchange: %+v", l)
	}
	if r := seen.Returns[0]; r.Status != "closed" || !r.ExchangeSent || !seen.Shipped || seen.CurrentTotal != placed.Total+37_000 {
		t.Errorf("after the exchange: %+v", seen)
	}

	// A reason that staff wrote for a request of their own stays inside the shop.
	staff.want(200, "POST", path+"/returns", fmt.Sprintf(`{"key":"%s","shippingFee":0,"requested":true,"items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"other"}]}`, uuid.New(), parcel, line)).decode(t, &o)
	answer(2, "decline", `{"reason":"Khách này hay đổi ý"}`)
	offers(2)
	if r := seen.Returns; len(r) != 3 || r[2].DeclineReason != "" {
		t.Errorf("the customer reads what staff wrote for themselves: %+v", r)
	}
	for _, body := range []string{`{"days":-1}`, `{"days":366}`, `{"days":null}`} {
		staff.want(422, "PATCH", "/v1/return-settings", body)
	}
	for range 10 {
		visitor.do("POST", cart+"/returns", "{"+ask(9, 0)+"}")
	}
	visitor.want(429, "POST", cart+"/returns", "{"+ask(1, 0)+"}")
}
