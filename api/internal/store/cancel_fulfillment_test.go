package store

import (
	"context"
	"fmt"
	"testing"
	"uuid"
)

// An order whose parcel never left the shop is as it was before it shipped.
func TestCancelFulfillment(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `UPDATE stock_level SET available = 50, committed = 0`)
	s.exec(t, `INSERT INTO stock_movement (idempotency_key, location_id, inventory_item_id, state, delta, quantity_after, reason)
		SELECT gen_random_uuid(), location_id, inventory_item_id, 'available', 50, 50, 'received' FROM stock_level`)
	do := func(t *testing.T, err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	// What has to ship from where, what is reserved, and what everyone hears about the order.
	state := func(t *testing.T, order int64) string {
		t.Helper()
		return s.row(t, `SELECT concat_ws(' ', o.fulfillment_status, o.return_status, CASE WHEN o.closed_at IS NOT NULL THEN 'archived' END,
			(SELECT string_agg(f.location_id || '/' || f.status || ':' || x.lines, ' ' ORDER BY f.id) FROM fulfillment_order f CROSS JOIN LATERAL
			  (SELECT string_agg(ol.variant_id || '×' || l.remaining_quantity || '/' || l.quantity, ',' ORDER BY ol.variant_id) AS lines
			   FROM fulfillment_order_line l JOIN order_line ol ON ol.id = l.order_line_id WHERE l.fulfillment_order_id = f.id) x WHERE f.order_id = o.id),
			'due ' || (SELECT string_agg(number || ':' || status || ':' || due, ' ') FROM order_parcels(o.id)),
			'reserved ' || (SELECT string_agg(location_id || '.' || inventory_item_id || '=' || available || '/' || committed, ' ' ORDER BY location_id, inventory_item_id) FROM stock_level WHERE committed > 0))
			FROM orders o WHERE o.id = $1`, order)
	}
	order := func(t *testing.T, lines ...[2]int64) int64 {
		t.Helper()
		s.exec(t, `UPDATE stock_level SET available = available + committed, committed = 0`)
		cart := s.cart(t, "x@example.com", 1, nil, lines...)
		id, _, err := s.Checkout(ctx, cart, s.quote(t, cart).Quote.Total)
		do(t, err)
		return id
	}
	ship := func(t *testing.T, order int64, items ...Item) int64 {
		t.Helper()
		id, err := s.Fulfill(ctx, uuid.New().String(), Shipment{FulfillmentOrderID: s.fulfillmentOrderOf(t, order), Items: items}, 0)
		do(t, err)
		return id
	}

	t.Run("everything", func(t *testing.T) {
		o := order(t, [2]int64{1, 2}, [2]int64{2, 1})
		before := state(t, o)
		parcel := ship(t, o)
		s.exec(t, `UPDATE orders SET closed_at = now() WHERE id = $1`, o)
		for range 2 { // The second time is a double click.
			do(t, s.CancelFulfillment(ctx, parcel, 0))
			if got := state(t, o); got != before {
				t.Errorf("the order is\n%s, and was\n%s", got, before)
			}
		}
		if got := s.row(t, `SELECT string_agg(type || ' ' || payload, ' ') FROM order_event WHERE order_id = $1 AND type LIKE '%cancelled'`, o); got != `order_fulfillment_cancelled {"quantity": 3, "fulfillment": "`+s.row(t, `SELECT name FROM fulfillment WHERE id = $1`, parcel)+`"}` {
			t.Errorf("events: %s", got)
		}
		if got := s.row(t, `SELECT string_agg(inventory_item_id || state || delta, ' ' ORDER BY id) FROM stock_movement WHERE reason = 'order_unfulfilled'`); got != "1committed2 2committed1" {
			t.Errorf("movements: %s", got)
		}
		if err := s.SetDelivery(ctx, parcel, "delivered", 0); code(err) != "PARCEL_CANCELLED" {
			t.Errorf("a cancelled parcel arrived: %v", err)
		}
		// Shipping it again makes another parcel.
		if name := s.row(t, `SELECT right(name, 3) FROM fulfillment WHERE id = $1`, ship(t, o)); name != "-F2" {
			t.Errorf("the next parcel is called %s", name)
		}
	})
	t.Run("then the order", func(t *testing.T) {
		o := order(t, [2]int64{1, 2})
		parcel := ship(t, o)
		if err := s.Cancel(ctx, o, "customer", true, 0); code(err) != "ORDER_ALREADY_FULFILLED" {
			t.Errorf("cancelled though it has shipped: %v", err)
		}
		do(t, s.CancelFulfillment(ctx, parcel, 0))
		do(t, s.Cancel(ctx, o, "customer", true, 0))
		if got := s.statuses(t, o); got != "voided not_required no_return cancelled closed" {
			t.Errorf("status: %s", got)
		}
	})
	t.Run("one parcel of two", func(t *testing.T) {
		o := order(t, [2]int64{1, 3})
		first := ship(t, o, Item{s.lineOf(t, o), 1})
		between := state(t, o)
		do(t, s.CancelFulfillment(ctx, ship(t, o), 0))
		if got := state(t, o); got != between {
			t.Errorf("the order is\n%s, and was\n%s", got, between)
		}
		do(t, s.SetDelivery(ctx, first, "delivered", 0))
		if err := s.CancelFulfillment(ctx, first, 0); code(err) != "PARCEL_ARRIVED" {
			t.Errorf("cancelled though it has arrived: %v", err)
		}
	})
	t.Run("what was added since then goes with it", func(t *testing.T) {
		o := order(t, [2]int64{1, 2})
		parcel := ship(t, o)
		_, err := s.AddItem(ctx, uuid.New().String(), o, 2, 1, 0)
		do(t, err)
		if n := get[int](t, s, `SELECT count(*) FROM fulfillment_order WHERE order_id = $1`, o); n != 2 {
			t.Fatalf("%d groups to ship before", n)
		}
		do(t, s.CancelFulfillment(ctx, parcel, 0))
		if got := s.row(t, `SELECT string_agg(f.status || ol.variant_id || '×' || l.remaining_quantity, ' ' ORDER BY ol.variant_id) || count(DISTINCT f.id)
			FROM fulfillment_order f JOIN fulfillment_order_line l ON l.fulfillment_order_id = f.id JOIN order_line ol ON ol.id = l.order_line_id WHERE f.order_id = $1`, o); got != "open1×2 open2×11" {
			t.Errorf("to ship: %s", got)
		}
		ship(t, o)
	})
	t.Run("then from another location", func(t *testing.T) {
		o := order(t, [2]int64{1, 2})
		do(t, s.CancelFulfillment(ctx, ship(t, o), 0))
		from := get[int64](t, s, `SELECT location_id FROM fulfillment_order WHERE order_id = $1`, o)
		do(t, s.MoveItems(ctx, uuid.New().String(), o, Move{FulfillmentOrderID: s.fulfillmentOrderOf(t, o), LocationID: 3 - from}, 0))
		// Shipped from there, moved back and cancelled, the same product is in two groups of the order.
		some := ship(t, o, Item{s.lineOf(t, o), 1})
		do(t, s.MoveItems(ctx, uuid.New().String(), o, Move{FulfillmentOrderID: s.fulfillmentOrderOf(t, o), LocationID: from}, 0))
		do(t, s.CancelFulfillment(ctx, some, 0))
		if got := s.row(t, `SELECT string_agg(f.location_id || ':' || l.remaining_quantity, ' ' ORDER BY f.location_id = $2) FROM fulfillment_order f JOIN fulfillment_order_line l ON l.fulfillment_order_id = f.id WHERE f.order_id = $1`, o, from); got != fmt.Sprintf("%d:1 %d:1", 3-from, from) {
			t.Errorf("to ship: %s", got)
		}
	})
	t.Run("what the customer picked up", func(t *testing.T) {
		o := order(t, [2]int64{1, 2})
		s.exec(t, `UPDATE fulfillment_order SET delivery_method = 'pickup' WHERE order_id = $1`, o)
		before := state(t, o)
		do(t, s.CancelFulfillment(ctx, ship(t, o), 0))
		if got := state(t, o); got != before {
			t.Errorf("the order is\n%s, and was\n%s", got, before)
		}
	})
	t.Run("one that the customer refused", func(t *testing.T) {
		parcel := ship(t, order(t, [2]int64{1, 2}))
		do(t, s.SetDelivery(ctx, parcel, "refused", 0))
		if err := s.CancelFulfillment(ctx, parcel, 0); code(err) != "PARCEL_HAS_RETURN" {
			t.Errorf("cancelled though it comes back: %v", err)
		}
		// That was a mistake. The next return has a name of its own, also when an older one is gone.
		o := get[int64](t, s, `SELECT order_id FROM fulfillment WHERE id = $1`, parcel)
		do(t, s.SetDelivery(ctx, parcel, "in_transit", 0))
		do(t, s.CancelFulfillment(ctx, parcel, 0))
		if n := get[int](t, s, `SELECT count(*) FROM order_return WHERE order_id = $1`, o); n != 0 {
			t.Errorf("%d returns are left", n)
		}
		first, second := ship(t, o, Item{s.lineOf(t, o), 1}), ship(t, o)
		do(t, s.SetDelivery(ctx, first, "refused", 0))
		do(t, s.SetDelivery(ctx, second, "refused", 0))
		do(t, s.SetDelivery(ctx, first, "in_transit", 0))
		do(t, s.CancelFulfillment(ctx, first, 0))
		do(t, s.SetDelivery(ctx, ship(t, o), "refused", 0))
		if got := s.row(t, `SELECT string_agg(right(name, 3) || status, ' ' ORDER BY id) FROM order_return WHERE order_id = $1`, o); got != "-R2open -R3open" {
			t.Errorf("returns: %s", got)
		}
	})
	t.Run("one with a waybill", func(t *testing.T) {
		parcel := ship(t, order(t, [2]int64{1, 2}))
		s.exec(t, `INSERT INTO waybill (code, carrier, fulfillment_id, place_id, test, status, cod, fee) VALUES ('W', 'ghn', $1, 1, false, 'ready_to_pick', 0, 0)`, parcel)
		if err := s.CancelFulfillment(ctx, parcel, 0); code(err) != "PARCEL_HAS_WAYBILL" {
			t.Errorf("cancelled though a courier comes: %v", err)
		}
		s.exec(t, `UPDATE waybill SET cancelled_at = now()`)
		do(t, s.CancelFulfillment(ctx, parcel, 0))
	})
	if err := s.CancelFulfillment(ctx, 9999, 0); code(err) != "FULFILLMENT_ORDER_NOT_FOUND" {
		t.Errorf("a parcel that isn't there: %v", err)
	}
}
