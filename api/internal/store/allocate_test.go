package store

import (
	"context"
	"errors"
	"testing"
)

// Each location ships its part when none has everything.
func TestSeveralLocations(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `INSERT INTO location (id, name, priority) OVERRIDING SYSTEM VALUE VALUES (3, 'HUE', 3)`)
	s.exec(t, `INSERT INTO product (id, title, handle, status) OVERRIDING SYSTEM VALUE VALUES (3, 'Polo', 'polo', 'active')`)
	s.exec(t, `INSERT INTO inventory_item (id, tracked) OVERRIDING SYSTEM VALUE VALUES (4, true), (5, true), (6, true), (7, false)`)
	s.exec(t, `INSERT INTO product_variant (id, product_id, inventory_item_id, price, oversell) OVERRIDING SYSTEM VALUE
		VALUES (4, 3, 4, 1000, false), (5, 3, 5, 1000, false), (6, 3, 6, 1000, true), (7, 3, 7, 1000, false)`)

	for _, c := range []struct {
		name, stock string // location, item, available
		lines       [][2]int64
		want        string // location:variants
	}{
		{"one has everything", `(2, 4, 9), (1, 4, 9), (1, 5, 9)`, [][2]int64{{4, 1}, {5, 1}}, "1:4,5"},
		{"two", `(2, 4, 9), (1, 5, 9)`, [][2]int64{{5, 1}, {4, 1}}, "2:4 1:5"},
		{"as few as possible", `(2, 4, 9), (3, 4, 9), (3, 5, 9), (1, 6, 9)`, [][2]int64{{4, 1}, {5, 1}, {6, 1}}, "3:4,5,6"},
		{"the first one when it makes no difference", `(1, 4, 9), (1, 5, 9), (2, 4, 9), (2, 5, 9)`, [][2]int64{{4, 1}, {5, 1}}, "2:4,5"},
		{"sold without stock, from where there is some", `(2, 4, 9), (2, 6, 0), (1, 5, 9), (1, 6, 9)`, [][2]int64{{4, 1}, {5, 1}, {6, 2}}, "1:5,6 2:4"},
		{"not tracked", `(2, 4, 9), (1, 5, 9)`, [][2]int64{{4, 1}, {5, 1}, {7, 50}}, "2:4,7 1:5"},
		{"the same product twice", `(2, 4, 2), (1, 4, 3), (2, 5, 9)`, [][2]int64{{4, 2}, {4, 1}, {5, 1}}, "2:5 1:4,4"},
		{"a product isn't split", `(2, 4, 2), (1, 4, 3)`, [][2]int64{{4, 4}}, ""},
	} {
		t.Run(c.name, func(t *testing.T) {
			s.exec(t, `UPDATE stock_level SET available = 0, committed = 0`)
			s.exec(t, `DELETE FROM stock_movement WHERE inventory_item_id > 3`)
			s.exec(t, `DELETE FROM stock_level WHERE inventory_item_id > 3`)
			s.exec(t, `INSERT INTO stock_level (location_id, inventory_item_id, available) VALUES `+c.stock)
			cart := s.cart(t, "x@example.com", 1, nil, c.lines...)
			if ok, err := s.InStock(ctx, cart); err != nil || ok != (c.want != "") {
				t.Errorf("in stock: %t, %v", ok, err)
			}
			id, _, err := s.Checkout(ctx, cart, s.quote(t, cart).Quote.Total)
			var refused *OrderError
			if c.want == "" && errors.As(err, &refused) && refused.Code == "OUT_OF_STOCK" {
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			if got := s.row(t, `SELECT string_agg(part, ' ' ORDER BY id) FROM (
				SELECT f.id, f.location_id || ':' || string_agg(o.variant_id::text, ',' ORDER BY o.variant_id) AS part
				FROM fulfillment_order f JOIN fulfillment_order_line l ON l.fulfillment_order_id = f.id JOIN order_line o ON o.id = l.order_line_id
				WHERE f.order_id = $1 GROUP BY f.id) p`, id); got != c.want {
				t.Errorf("shipped from %s, want %s", got, c.want)
			}
			// What each of them still has to ship is what it holds back, and comes back when the order is cancelled.
			const wrong = `SELECT count(*) FROM stock_level s JOIN inventory_item i ON i.id = s.inventory_item_id WHERE i.tracked AND s.committed <> (
				SELECT coalesce(sum(l.remaining_quantity), 0) FROM fulfillment_order_line l JOIN fulfillment_order f ON f.id = l.fulfillment_order_id
				JOIN order_line o ON o.id = l.order_line_id WHERE f.order_id = $1 AND f.location_id = s.location_id AND o.inventory_item_id = s.inventory_item_id)`
			if n := get[int](t, s, wrong, id); n != 0 {
				t.Errorf("%d levels are wrong", n)
			}
			if err := s.Cancel(ctx, id, "customer", true, 0); err != nil {
				t.Fatal(err)
			}
			if n := get[int](t, s, wrong, id); n != 0 {
				t.Errorf("%d levels are wrong after cancelling", n)
			}
		})
	}
}
