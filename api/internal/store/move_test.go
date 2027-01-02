package store

import (
	"context"
	"errors"
	"testing"
	"time"
	"uuid"
)

func TestMoveItems(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `INSERT INTO location (id, name, priority) OVERRIDING SYSTEM VALUE VALUES (3, 'HUE', 3)`)
	s.exec(t, `INSERT INTO product (id, title, handle, status) OVERRIDING SYSTEM VALUE VALUES (3, 'Polo', 'polo', 'active')`)
	s.exec(t, `INSERT INTO inventory_item (id, tracked, requires_shipping) OVERRIDING SYSTEM VALUE VALUES (4, true, true), (5, true, true), (6, true, true), (7, false, true), (8, true, false)`)
	s.exec(t, `INSERT INTO product_variant (id, product_id, inventory_item_id, price, oversell) OVERRIDING SYSTEM VALUE
		VALUES (4, 3, 4, 1000, false), (5, 3, 5, 1000, false), (6, 3, 6, 1000, true), (7, 3, 7, 1000, false), (8, 3, 8, 1000, false)`)
	// What each part of an order has left to ship, and has shipped or lost already: location:variant×left+gone.
	shipments := func(order int64) string {
		return s.row(t, `SELECT string_agg(part, ' ' ORDER BY location_id, id) FROM (
			SELECT f.location_id, f.id, f.location_id || ':' || string_agg(o.variant_id || '×' || l.remaining_quantity
			         || CASE WHEN l.quantity > l.remaining_quantity THEN '+' || l.quantity - l.remaining_quantity ELSE '' END, ',' ORDER BY o.variant_id, l.id) AS part
			FROM fulfillment_order f JOIN fulfillment_order_line l ON l.fulfillment_order_id = f.id JOIN order_line o ON o.id = l.order_line_id
			WHERE f.order_id = $1 GROUP BY f.id) p`, order)
	}
	// What can be sold, is kept for orders and is on its way: location:item available/committed/incoming.
	levels := func() string {
		return s.row(t, `SELECT string_agg(format('%s:%s %s/%s/%s', location_id, inventory_item_id, available, committed, incoming), ', ' ORDER BY location_id, inventory_item_id)
			FROM stock_level WHERE inventory_item_id > 3 AND (available, committed, incoming) <> (0, 0, 0)`)
	}
	shipmentAt := func(order, location int64) int64 {
		return get[int64](t, s, `SELECT id FROM fulfillment_order WHERE order_id = $1 AND location_id = $2 ORDER BY delivery_method DESC, id DESC LIMIT 1`, order, location)
	}
	part := func(shipment, variant, quantity int64) []Item {
		return []Item{{get[int64](t, s, `SELECT l.id FROM fulfillment_order_line l JOIN order_line o ON o.id = l.order_line_id
			WHERE l.fulfillment_order_id = $1 AND o.variant_id = $2 ORDER BY l.id LIMIT 1`, shipment, variant), quantity}}
	}

	for _, c := range []struct {
		name, stock string // location, item, available
		lines       [][2]int64
		first       func(order int64) error // before the move
		from, to    int64
		only        [2]int64 // one variant and how many of it, instead of everything
		transfer    bool
		refused     string // the code of the refusal
		want, after string
	}{
		{name: "into the parcel of the other location", stock: `(2, 4, 1), (1, 5, 1), (2, 5, 0)`, lines: [][2]int64{{4, 1}, {5, 1}},
			first: func(int64) error {
				_, err := s.AdjustStock(ctx, uuid.New().String(), 2, 5, 3, "received", 0)
				return err
			},
			from: 1, to: 2, want: "2:4×1,5×1", after: "1:5 1/0/0, 2:4 0/1/0, 2:5 2/1/0"},
		{name: "to a location that had nothing of the order", stock: `(2, 4, 5), (3, 4, 5)`, lines: [][2]int64{{4, 2}},
			from: 2, to: 3, want: "3:4×2", after: "2:4 5/0/0, 3:4 3/2/0"},
		{name: "some of them", stock: `(2, 4, 5), (3, 4, 5)`, lines: [][2]int64{{4, 3}},
			from: 2, to: 3, only: [2]int64{4, 1}, want: "2:4×2 3:4×1", after: "2:4 3/2/0, 3:4 4/1/0"},
		{name: "what has shipped stays", stock: `(2, 4, 5), (3, 4, 5)`, lines: [][2]int64{{4, 3}},
			first: func(order int64) error {
				shipment := shipmentAt(order, 2)
				_, err := s.Fulfill(ctx, uuid.New().String(), Shipment{FulfillmentOrderID: shipment, Items: part(shipment, 4, 1)}, 0)
				return err
			},
			from: 2, to: 3, want: "2:4×0+1 3:4×2", after: "2:4 4/0/0, 3:4 3/2/0"},
		{name: "what was taken off the order stays", stock: `(2, 4, 5), (3, 4, 5)`, lines: [][2]int64{{4, 3}},
			first: func(order int64) error {
				_, err := s.RemoveItems(ctx, uuid.New().String(), order, part(shipmentAt(order, 2), 4, 1), true, "", 0)
				return err
			},
			from: 2, to: 3, want: "2:4×0+1 3:4×2", after: "2:4 5/0/0, 3:4 3/2/0"},
		{name: "not enough there", stock: `(2, 4, 5), (3, 4, 1)`, lines: [][2]int64{{4, 2}},
			from: 2, to: 3, refused: "NOT_ENOUGH_STOCK", want: "2:4×2", after: "2:4 3/2/0, 3:4 1/0/0"},
		{name: "what is missing comes with a transfer", stock: `(2, 4, 5), (3, 4, 1)`, lines: [][2]int64{{4, 3}},
			from: 2, to: 3, transfer: true, want: "3:4×3", after: "2:4 3/0/0, 3:4 -2/3/2"},
		{name: "nothing is missing for a transfer", stock: `(2, 4, 5), (3, 4, 9)`, lines: [][2]int64{{4, 3}},
			from: 2, to: 3, transfer: true, want: "3:4×3", after: "2:4 5/0/0, 3:4 6/3/0"},
		{name: "the first one lacks it too", stock: `(2, 4, 2), (3, 4, 1)`, lines: [][2]int64{{4, 2}},
			first: func(int64) error {
				_, err := s.AdjustStock(ctx, uuid.New().String(), 2, 4, -2, "damaged", 0)
				return err
			},
			from: 2, to: 3, transfer: true, refused: "NOT_ENOUGH_STOCK", want: "2:4×2", after: "2:4 -2/2/0, 3:4 1/0/0"},
		{name: "the same product twice", stock: `(2, 4, 5), (3, 4, 2)`, lines: [][2]int64{{4, 1}, {4, 2}},
			from: 2, to: 3, transfer: true, want: "3:4×1,4×2", after: "2:4 4/0/0, 3:4 -1/3/1"},
		{name: "sold without stock", stock: `(2, 6, 0)`, lines: [][2]int64{{6, 2}},
			from: 2, to: 3, transfer: true, want: "3:6×2", after: "3:6 -2/2/0"},
		{name: "not tracked", stock: `(2, 4, 1)`, lines: [][2]int64{{7, 2}},
			from: 2, to: 3, want: "3:7×2", after: "2:4 1/0/0"},
		{name: "what needs no shipping", stock: `(2, 8, 1), (3, 8, 1)`, lines: [][2]int64{{8, 1}},
			from: 2, to: 3, refused: "NOT_SHIPPED_TO_CUSTOMER", want: "2:8×1", after: "2:8 0/1/0, 3:8 1/0/0"},
		{name: "to the same location", stock: `(2, 4, 5)`, lines: [][2]int64{{4, 1}},
			from: 2, to: 2, refused: "SAME_LOCATION", want: "2:4×1", after: "2:4 4/1/0"},
		{name: "to no location", stock: `(2, 4, 5)`, lines: [][2]int64{{4, 1}},
			from: 2, to: 99, refused: "LOCATION_NOT_FOUND", want: "2:4×1", after: "2:4 4/1/0"},
		{name: "more than are left", stock: `(2, 4, 5), (3, 4, 5)`, lines: [][2]int64{{4, 1}},
			from: 2, to: 3, only: [2]int64{4, 2}, refused: "QUANTITY_INVALID", want: "2:4×1", after: "2:4 4/1/0, 3:4 5/0/0"},
		{name: "a cancelled order", stock: `(2, 4, 5), (3, 4, 5)`, lines: [][2]int64{{4, 1}},
			first: func(order int64) error { return s.Cancel(ctx, order, "customer", true, 0) },
			from:  2, to: 3, refused: "ORDER_CANCELLED", want: "2:4×0+1", after: "2:4 5/0/0, 3:4 5/0/0"},
	} {
		t.Run(c.name, func(t *testing.T) {
			s.exec(t, `DELETE FROM stock_movement WHERE inventory_item_id > 3`)
			s.exec(t, `DELETE FROM stock_level WHERE inventory_item_id > 3`)
			s.exec(t, `INSERT INTO stock_level (location_id, inventory_item_id, available) VALUES `+c.stock)
			cart := s.cart(t, "x@example.com", 1, nil, c.lines...)
			order, _, err := s.Checkout(ctx, cart, s.quote(t, cart).Quote.Total)
			if err != nil {
				t.Fatal(err)
			}
			if c.first != nil {
				if err := c.first(order); err != nil {
					t.Fatal(err)
				}
			}
			move := Move{FulfillmentOrderID: shipmentAt(order, c.from), LocationID: c.to, Transfer: c.transfer}
			if c.only[1] > 0 {
				move.Items = part(move.FulfillmentOrderID, c.only[0], c.only[1])
			}
			before := s.statuses(t, order)
			key := uuid.New().String()
			for range 2 { // The second time is the same press again.
				err = s.MoveItems(ctx, key, order, move, 0)
				var refused *OrderError
				if c.refused == "" && err != nil || c.refused != "" && (!errors.As(err, &refused) || refused.Code != c.refused) {
					t.Errorf("answered %v, want %q", err, c.refused)
				}
				if got := shipments(order); got != c.want {
					t.Errorf("ships from %s, want %s", got, c.want)
				}
				if got := levels(); got != c.after {
					t.Errorf("stock is %s, want %s", got, c.after)
				}
			}
			if after := s.statuses(t, order); after != before {
				t.Errorf("the order went from %s to %s", before, after)
			}
		})
	}
}

// The goods that an order waits for arrive, and it ships in one parcel.
func TestMoveItemsWithATransfer(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `UPDATE stock_level SET available = CASE WHEN (location_id, inventory_item_id) IN ((1, 1), (2, 2)) THEN 1 ELSE 0 END, committed = 0`)
	cart := s.cart(t, "x@example.com", 1, nil, [2]int64{1, 1}, [2]int64{2, 1})
	order, _, err := s.Checkout(ctx, cart, s.quote(t, cart).Quote.Total)
	if err != nil {
		t.Fatal(err)
	}
	shipment := get[int64](t, s, `SELECT id FROM fulfillment_order WHERE order_id = $1 AND location_id = 1`, order)
	if err := s.MoveItems(ctx, uuid.New().String(), order, Move{FulfillmentOrderID: shipment, LocationID: 2, Transfer: true}, 0); err != nil {
		t.Fatal(err)
	}
	transfer := get[int64](t, s, `SELECT id FROM stock_transfer WHERE order_id = $1 AND (from_location_id, to_location_id, status) = (1, 2, 'in_transit')
		AND reference = (SELECT number FROM orders WHERE id = $1)`, order)
	line := get[int64](t, s, `SELECT id FROM stock_transfer_line WHERE transfer_id = $1 AND inventory_item_id = 1 AND quantity = 1`, transfer)
	if err := s.ReceiveTransfer(ctx, uuid.New().String(), transfer, []ArrivedItem{{LineID: line, Quantity: 1, Action: "accept"}}, false, 0); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Fulfill(ctx, uuid.New().String(), Shipment{FulfillmentOrderID: s.fulfillmentOrderOf(t, order)}, 0); err != nil {
		t.Fatal(err)
	}
	if got := s.row(t, `SELECT (SELECT count(*) FROM fulfillment WHERE order_id = $1) || ' ' || fulfillment_status FROM orders WHERE id = $1`, order); got != "1 fulfilled" {
		t.Errorf("parcels and status: %s", got)
	}
	if n := get[int](t, s, `SELECT count(*) FROM stock_level WHERE (available, committed, incoming) <> (0, 0, 0)`); n != 0 {
		t.Errorf("%d levels aren't empty", n)
	}
}

// Stock of an order in two locations goes back on sale while a transfer of the same products starts. Neither may wait
// for what the other has locked.
func TestGivingStockBackDuringATransfer(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	for name, giveBack := range map[string]string{
		"cancelling the order":   `SELECT cancel_order($1)`,
		"cancelling an exchange": `SELECT drop_exchange($1, (SELECT max(id) FROM order_return WHERE order_id = $1), NULL)`,
	} {
		t.Run(name, func(t *testing.T) {
			// Location 2 comes first, and it has the product that comes last.
			s.exec(t, `UPDATE stock_level SET committed = 0, available = CASE WHEN (location_id, inventory_item_id) IN ((1, 1), (2, 2)) THEN 5 ELSE 0 END`)
			cart := s.cart(t, "x@example.com", 1, nil, [2]int64{1, 1}, [2]int64{2, 1})
			order, _, err := s.Checkout(ctx, cart, s.quote(t, cart).Quote.Total)
			if err != nil {
				t.Fatal(err)
			}
			s.exec(t, `WITH r AS (INSERT INTO order_return (order_id, name, idempotency_key) VALUES ($1, gen_random_uuid()::text, gen_random_uuid()) RETURNING id)
				INSERT INTO exchange_line (return_id, inventory_item_id, location_id, title, quantity, unit_price)
				SELECT r.id, x.item, x.location, 'New', 1, 1 FROM r, (VALUES (1, 1), (2, 2)) AS x(item, location)`, order)

			transfer, err := s.DB.Begin(ctx)
			if err != nil {
				t.Fatal(err)
			}
			defer transfer.Rollback(ctx) //nolint:errcheck // It may be over already.
			if _, err := transfer.Exec(ctx, `SELECT lock_stock(1, 1, 2)`); err != nil {
				t.Fatal(err)
			}
			given := make(chan error, 1)
			go func() { given <- s.do(ctx, giveBack, order) }()
			for get[int](t, s, `SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`) == 0 {
				select {
				case err := <-given:
					t.Fatalf("it waited for nothing: %v", err)
				case <-time.After(5 * time.Millisecond):
				}
			}
			if _, err := transfer.Exec(ctx, `SELECT lock_stock(2, 1, 2)`); err != nil {
				t.Errorf("the transfer: %v", err)
			}
			if err := transfer.Rollback(ctx); err != nil {
				t.Fatal(err)
			}
			if err := <-given; err != nil {
				t.Error(err)
			}
		})
	}
}
