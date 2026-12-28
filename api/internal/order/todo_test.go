package order

import (
	"testing"

	"github.com/vanthao03596/tanstack-admin/api/internal/postgres/pgtest"
)

// balances says in its own way what the view order_balance says. Whoever changes one has to change
// the other, and this fails if they forget.
func TestBalancesFollowTheView(t *testing.T) {
	t.Parallel()
	db := pgtest.New(t)
	// The orders below only have what the view reads now. If it reads more, they need that too.
	var reads string
	if err := db.QueryRow(t.Context(), `SELECT string_agg(table_name || '.' || column_name, ' ' ORDER BY table_name COLLATE "C", column_name COLLATE "C")
		FROM information_schema.view_column_usage WHERE view_name = 'order_balance'`).Scan(&reads); err != nil {
		t.Fatal(err)
	}
	if want := "order_return.exchange_sent_at order_return.id order_return.order_id order_return.status orders.id orders.number orders.total payment_transaction.amount payment_transaction.kind payment_transaction.order_id payment_transaction.status " +
		"refund.adjustment refund.id refund.order_id refund_line.amount refund_line.refund_id"; reads != want {
		t.Errorf("order_balance reads other columns now. Change balances in todo.go, and then this test.\ngot  %s\nwant %s", reads, want)
	}
	// Random orders, refunds and their lines, returns with an exchange, and payments of every kind and status there is.
	if _, err := db.Exec(t.Context(), `
		INSERT INTO orders (number, currency, subtotal, discount_total, shipping_total, tax_total, tax_included, cancelled_at)
		SELECT i, 'VND', random(0, 900000), random(0, 90000), random(0, 50000), random(0, 90000), random() < 0.5, CASE WHEN random() < 0.2 THEN now() END FROM generate_series(1, 500) i;
		INSERT INTO order_line (order_id, title, unit_price, quantity, requires_shipping) SELECT id, 'Tee', 1000, 9, true FROM orders;
		INSERT INTO refund (order_id, kind, adjustment, idempotency_key)
		SELECT id, 'payment', random(-50000, 50000), gen_random_uuid() FROM orders, generate_series(1, 3) WHERE random() < 0.3;
		INSERT INTO refund_line (refund_id, order_line_id, quantity, restock_type, subtotal, discount, tax, tax_included)
		SELECT f.id, l.id, 1, 'no_restock', random(0, 90000), random(0, 9000), random(0, 9000), random() < 0.5
		FROM refund f JOIN order_line l USING (order_id), generate_series(1, 3) WHERE random() < 0.4;
		INSERT INTO location (name) VALUES ('Main');
		INSERT INTO fulfillment_order (order_id, location_id, delivery_method) SELECT id, 1, 'shipping' FROM orders;
		INSERT INTO fulfillment_order_line (fulfillment_order_id, order_line_id, quantity, remaining_quantity) SELECT f.id, l.id, 9, 0 FROM fulfillment_order f JOIN order_line l USING (order_id);
		INSERT INTO fulfillment (order_id, name, idempotency_key) SELECT id, 'F' || id, gen_random_uuid() FROM orders;
		INSERT INTO fulfillment_line SELECT f.id, l.id, 9 FROM fulfillment f JOIN fulfillment_order o USING (order_id) JOIN fulfillment_order_line l ON l.fulfillment_order_id = o.id;
		INSERT INTO order_return (order_id, name, status, shipping_fee, idempotency_key, exchange_sent_at)
		SELECT id, 'R' || id || '-' || i, CASE WHEN random() < 0.7 THEN 'open' ELSE 'closed' END, random(0, 2000), gen_random_uuid(), CASE WHEN random() < 0.7 THEN now() END
		FROM orders, generate_series(1, 2) i WHERE random() < 0.4;
		INSERT INTO return_line (return_id, fulfillment_id, fulfillment_order_line_id, quantity, reason)
		SELECT r.id, f.id, l.fulfillment_order_line_id, random(1, 9), 'other' FROM order_return r JOIN fulfillment f USING (order_id) JOIN fulfillment_line l ON l.fulfillment_id = f.id;
		INSERT INTO payment_transaction (order_id, kind, status, gateway, amount, idempotency_key) VALUES (1, 'sale', 'success', 'cash', 1, gen_random_uuid());
		INSERT INTO payment_transaction (order_id, parent_id, refund_id, kind, status, gateway, amount, idempotency_key)
		SELECT o.id, (SELECT min(id) FROM payment_transaction), (SELECT min(id) FROM refund), k.kind[1], s.status[1], 'cash', random(1, 900000), gen_random_uuid()
		FROM orders o, regexp_matches((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'payment_transaction_kind_check'), '''(\w+)''', 'g') k (kind),
		     regexp_matches((SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'payment_transaction_status_check'), '''(\w+)''', 'g') s (status), generate_series(1, 3)
		WHERE random() < 0.1`); err != nil {
		t.Fatal(err)
	}
	var orders, expecting, wrong int
	if err := db.QueryRow(t.Context(), `SELECT count(*), count(*) FILTER (WHERE a.expected > 0), count(*) FILTER (WHERE a.balance IS DISTINCT FROM b.balance)
		FROM order_balance a FULL JOIN `+balances+` b USING (order_id)`).Scan(&orders, &expecting, &wrong); err != nil {
		t.Fatal(err)
	}
	if orders != 500 || expecting == 0 || wrong > 0 {
		t.Errorf("%d of %d orders have another balance in balances than in order_balance; %d expect something back", wrong, orders, expecting)
	}
}
