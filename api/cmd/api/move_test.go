package main

import (
	"fmt"
	"math/rand/v2"
	"testing"
	"uuid"
)

type destinations struct {
	Items []struct {
		FulfillmentOrderID, LocationID int64
		Location                       string
		Lines                          []struct{ FulfillmentOrderLineID, Ready, Movable int64 }
	}
}

// move ships some of an order's first line from another location.
func (b *browser) move(status int, o orderDetail, to, quantity int64, transfer bool) response {
	b.t.Helper()
	lot := o.FulfillmentOrders[0]
	return b.want(status, "POST", fmt.Sprintf("/v1/orders/%d/moves", o.ID),
		fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"locationId":%d,"transfer":%t,"items":[{"fulfillmentOrderLineId":%d,"quantity":%d}]}`, uuid.New(), lot.ID, to, transfer, lot.Lines[0].ID, quantity))
}

func TestShippingFromAnotherLocation(t *testing.T) {
	app := newTestApp(t)
	b, p, main := openShopIn(t, app)
	item := p.Variants[0].InventoryItemID
	o := placeOrder(t, b, p.Variants[0].ID, 2)
	if o.FulfillmentOrders[0].Movable {
		t.Error("it can move though there is only one location")
	}
	var shop ref
	b.want(201, "POST", "/v1/locations", `{"name":"Shop","priority":2}`).decode(t, &shop)
	path := fmt.Sprintf("/v1/orders/%d", o.ID)
	b.want(200, "GET", path, "").decode(t, &o)
	var to destinations
	b.want(200, "GET", path+"/moves", "").decode(t, &to)
	if !o.FulfillmentOrders[0].Movable || len(to.Items) != 1 || to.Items[0].Location != "Shop" || to.Items[0].Lines[0].Ready != 0 || to.Items[0].Lines[0].Movable != 2 {
		t.Errorf("%+v could go to %+v", o.FulfillmentOrders, to)
	}

	packer := app.staff(t, "packer", "orders.view", "orders.ship")
	packer.says(409, "POST", path+"/moves", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"locationId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":2}]}`,
		uuid.New(), o.FulfillmentOrders[0].ID, shop.ID, o.FulfillmentOrders[0].Lines[0].ID), "Ở đó chỉ còn 0 Tee, M.")
	packer.move(403, o, shop.ID, 2, true)
	app.staff(t, "seller", "orders.view", "orders.edit").move(403, o, shop.ID, 2, false)
	b.move(404, o, shop.ID+1, 2, true)

	b.move(200, o, shop.ID, 2, true).decode(t, &o)
	lot := o.FulfillmentOrders[0]
	if len(o.FulfillmentOrders) != 1 || lot.Location != "Shop" || len(lot.Coming) != 1 || lot.Coming[0].From != "Main" || lot.Coming[0].Quantity != 2 || o.Events[0].Type != "order_items_moved" {
		t.Fatalf("after the move: %+v", o)
	}
	stock(t, b, item, main.ID, [4]int64{8, 0, 0, 0})
	stock(t, b, item, shop.ID, [4]int64{-2, 2, 0, 2})
	// Nobody ordered anything then.
	app.exec(t, `UPDATE stock_movement SET created_at = now() - interval '40 days' WHERE reason = 'order_created'`)
	if n := get[int](t, app, `SELECT count(*) FROM stock_movement WHERE reason = 'order_moved' AND state = 'available'`); n != 2 {
		t.Errorf("%d movements", n)
	}
	var health struct {
		Items []struct {
			Sold       int64
			LastSoldAt *string
		}
	}
	b.want(200, "GET", "/v1/reports/stock-health?group=all&q=tee", "").decode(t, &health)
	if sold := get[string](t, app, `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') FROM stock_movement WHERE reason = 'order_created' LIMIT 1`); len(health.Items) == 0 ||
		health.Items[0].LastSoldAt == nil || (*health.Items[0].LastSoldAt)[:10] != sold || health.Items[0].Sold != 0 {
		t.Errorf("last sold on %s: %+v", sold, health.Items)
	}

	var transfer struct {
		OrderID   *int64
		Reference string
		Lines     []ref
	}
	arrival := fmt.Sprintf("/v1/transfers/%d", lot.Coming[0].TransferID)
	b.want(200, "GET", arrival, "").decode(t, &transfer)
	if transfer.OrderID == nil || *transfer.OrderID != o.ID || transfer.Reference != o.Number {
		t.Errorf("the transfer: %+v", transfer)
	}
	b.want(200, "POST", arrival+"/receive", fmt.Sprintf(`{"key":"%s","items":[{"lineId":%d,"quantity":2}]}`, uuid.New(), transfer.Lines[0].ID))
	stock(t, b, item, shop.ID, [4]int64{0, 2, 0, 0})
	b.ship(&o, 2)
	if o.FulfillmentStatus != "fulfilled" || len(o.FulfillmentOrders[0].Coming) != 0 {
		t.Errorf("after shipping: %+v", o)
	}
	stock(t, b, item, shop.ID, [4]int64{})
}

// What the page offers is what can be done.
func TestOfferedMovesWork(t *testing.T) {
	app := newTestApp(t)
	b, p, main := openShopIn(t, app)
	var shop ref
	b.want(201, "POST", "/v1/locations", `{"name":"Shop","priority":2}`).decode(t, &shop)
	r := rand.New(rand.NewPCG(1, 2))
	seen := map[string]int{}
	for range 30 {
		oversell, tracked := r.IntN(4) == 0, r.IntN(6) > 0
		app.exec(t, `UPDATE product_variant SET oversell = $2 WHERE id = $1`, p.Variants[0].ID, oversell)
		app.exec(t, `UPDATE inventory_item SET tracked = $2 WHERE id = $1`, p.Variants[0].InventoryItemID, tracked)
		app.exec(t, `UPDATE stock_level SET available = 9, committed = 0 WHERE inventory_item_id = $1`, p.Variants[0].InventoryItemID)
		o := placeOrder(t, b, p.Variants[0].ID, 3)
		app.exec(t, `INSERT INTO stock_level (location_id, inventory_item_id) VALUES ($1, $3), ($2, $3) ON CONFLICT DO NOTHING`, main.ID, shop.ID, p.Variants[0].InventoryItemID)
		app.exec(t, `UPDATE stock_level SET available = CASE location_id WHEN $2 THEN $3::integer ELSE $4::integer END WHERE inventory_item_id = $1`,
			p.Variants[0].InventoryItemID, main.ID, r.IntN(6)-3, r.IntN(6)-1)
		var to destinations
		b.want(200, "GET", fmt.Sprintf("/v1/orders/%d/moves", o.ID), "").decode(t, &to)
		line := to.Items[0].Lines[0]
		quantity := int64(1 + r.IntN(3))
		for _, try := range []struct {
			transfer bool
			most     int64
		}{{false, line.Ready}, {true, line.Movable}} {
			if quantity > try.most {
				if !oversell { // Without a transfer it may go anyway. The page doesn't offer that.
					b.move(409, o, shop.ID, quantity, try.transfer)
					seen["refused"]++
				}
				continue
			}
			before := get[int](t, app, `SELECT count(*) FROM stock_transfer`)
			b.move(200, o, shop.ID, quantity, try.transfer)
			if made := get[int](t, app, `SELECT count(*) FROM stock_transfer`) - before; (made == 1) != (quantity > line.Ready) {
				t.Errorf("%d transfers for %d of %+v", made, quantity, line)
			}
			seen[fmt.Sprintf("moved, transfer %t", quantity > line.Ready)]++
			break
		}
	}
	for _, what := range []string{"refused", "moved, transfer false", "moved, transfer true"} {
		if seen[what] < 3 {
			t.Errorf("%s only %d times", what, seen[what])
		}
	}
}

// The order says what it still waits for, and what won't come.
func TestWhatAMovedOrderWaitsFor(t *testing.T) {
	app := newTestApp(t)
	b, p, main := openShopIn(t, app)
	item := p.Variants[0].InventoryItemID
	var shop ref
	b.want(201, "POST", "/v1/locations", `{"name":"Shop","priority":2}`).decode(t, &shop)
	o := placeOrder(t, b, p.Variants[0].ID, 3)
	b.move(200, o, shop.ID, 3, true).decode(t, &o)
	path, lot := fmt.Sprintf("/v1/orders/%d", o.ID), o.FulfillmentOrders[0]
	transfer := lot.Coming[0].TransferID
	waits := func(coming, missing int64) {
		t.Helper()
		b.want(200, "GET", path, "").decode(t, &o)
		var got [2]int64
		for _, c := range o.FulfillmentOrders[0].Coming {
			got = [2]int64{c.Quantity, c.Missing}
		}
		if want := [2]int64{coming, missing}; got != want || len(o.FulfillmentOrders[0].Coming) != int(min(coming+missing, 1)) {
			t.Errorf("waits for %+v, want %v", o.FulfillmentOrders[0].Coming, want)
		}
	}
	batch := func(text string) {
		t.Helper()
		b.says(200, "POST", "/v1/orders/batch/shipments", fmt.Sprintf(`{"key":"%s","items":[{"orderId":%d}]}`, uuid.New(), o.ID), text)
	}
	waits(3, 0)
	batch("Đơn này còn chờ hàng chuyển kho về.")
	b.says(409, "POST", "/v1/transfers", fmt.Sprintf(`{"key":"%s","fromLocationId":%d,"toLocationId":%d,"items":[{"inventoryItemId":%d,"quantity":1}]}`, uuid.New(), shop.ID, main.ID, item), "Ở đó chỉ còn 0 Tee, M.")

	b.want(200, "POST", path+"/removals", fmt.Sprintf(`{"key":"%s","items":[{"fulfillmentOrderLineId":%d,"quantity":1}],"restock":true,"reason":"customer"}`, uuid.New(), lot.Lines[0].ID))
	waits(2, 0) // The third one is for the shelf.
	line := get[int64](t, app, `SELECT id FROM stock_transfer_line WHERE transfer_id = $1`, transfer)
	b.want(200, "POST", fmt.Sprintf("/v1/transfers/%d/receive", transfer),
		fmt.Sprintf(`{"key":"%s","items":[{"lineId":%d,"quantity":1,"rejected":1}]}`, uuid.New(), line))
	waits(1, 0) // The broken one isn't needed.
	b.want(200, "POST", fmt.Sprintf("/v1/transfers/%d/cancel", transfer), "")
	waits(0, 1)
	// Another order waits for its own, and this one still lacks something until more is there.
	other := placeOrder(t, b, p.Variants[0].ID, 2)
	b.move(200, other, shop.ID, 2, true)
	b.want(201, "POST", "/v1/transfers", fmt.Sprintf(`{"key":"%s","fromLocationId":%d,"toLocationId":%d,"items":[{"inventoryItemId":%d,"quantity":1}]}`, uuid.New(), main.ID, shop.ID, item))
	waits(0, 1)
	adjust := func(delta int) {
		b.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", item), fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":%d,"reason":"received"}`, uuid.New(), shop.ID, delta))
	}
	adjust(1) // Found one.
	waits(0, 0)
	batch(`"error":null`)
}
