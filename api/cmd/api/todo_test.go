package main

import (
	"fmt"
	"testing"
	"uuid"
)

// The dashboard and the tabs add up the money of all orders at once. It has to
// come to what the view order_balance says of each of them.
func TestTodoFollowsTheBalances(t *testing.T) {
	app := newTestApp(t)
	b := app.login(t, "alice")
	type counts struct{ Unpaid, UnpaidAmount, DeliveredUnpaid, DeliveredUnpaidAmount, Owed, OwedAmount int64 }
	check := func(want counts) {
		t.Helper()
		var todo struct{ Orders counts }
		b.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
		if todo.Orders != want {
			t.Errorf("dashboard: %+v, want %+v", todo.Orders, want)
		}
		var tabs struct{ Payment, Refund int64 }
		b.want(200, "GET", "/v1/orders/counts", "").decode(t, &tabs)
		if tabs.Payment != want.Unpaid || tabs.Refund != want.Owed {
			t.Errorf("tabs: %+v, want %+v", tabs, want)
		}
	}
	check(counts{}) // An empty shop.

	_, p, location := openShopIn(t, app)
	do := func(o *orderDetail, path, body string, args ...any) {
		t.Helper()
		b.want(200, "POST", fmt.Sprintf("/v1/orders/%d%s", o.ID, path), fmt.Sprintf(body, args...)).decode(t, o)
	}
	pay := func(o *orderDetail, amount int64) {
		t.Helper()
		do(o, "/payments", `{"key":"%s","amount":%d,"gateway":"cash"}`, uuid.New(), amount)
	}
	refund := func(o *orderDetail, amount int64, keepOwing bool) {
		t.Helper()
		do(o, "/refunds", `{"key":"%s","amount":%d,"keepOwing":%t}`, uuid.New(), amount, keepOwing)
	}
	cancel := func(o *orderDetail) {
		t.Helper()
		do(o, "/cancel", `{"reason":"customer","restock":true}`)
	}
	deliver := func(o *orderDetail) {
		t.Helper()
		do(o, "/fulfillments", `{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":1}]}`, uuid.New(), o.FulfillmentOrders[0].ID, o.FulfillmentOrders[0].Lines[0].ID)
		do(o, fmt.Sprintf("/fulfillments/%d/delivery", o.Fulfillments[0].ID), `{"status":"delivered"}`)
	}
	giveBack := func(o *orderDetail) {
		t.Helper()
		do(o, "/returns", `{"key":"%s","shippingFee":20000,"items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"other"}]}`, uuid.New(), o.Fulfillments[0].ID, o.FulfillmentOrders[0].Lines[0].ID)
		do(o, fmt.Sprintf("/returns/%d/receipts", o.Returns[0].ID), `{"key":"%s","locationId":%d,"items":[{"returnLineId":%d,"quantity":1,"restock":true}]}`, uuid.New(), location.ID, o.Returns[0].Lines[0].ID)
	}
	// Each is worth 140,000: 100,000 + 10% + 30,000 for shipping.
	for _, c := range []struct {
		name    string
		balance int64
		change  func(o *orderDetail)
	}{
		{"unpaid", -140_000, func(*orderDetail) {}},
		{"partly paid", -90_000, func(o *orderDetail) { pay(o, 50_000) }},
		{"partly paid and delivered", -100_000, func(o *orderDetail) { pay(o, 40_000); deliver(o) }},
		{"paid in two parts", 0, func(o *orderDetail) { pay(o, 50_000); pay(o, 90_000) }},
		{"paid, then something given back", 0, func(o *orderDetail) { pay(o, 140_000); refund(o, 5_000, false) }},
		{"returned, less the fee", 90_000, func(o *orderDetail) { pay(o, 140_000); deliver(o); giveBack(o) }},
		{"returned and partly refunded", 60_000, func(o *orderDetail) { pay(o, 140_000); deliver(o); giveBack(o); refund(o, 30_000, true) }},
		{"returned and settled for less", 0, func(o *orderDetail) { pay(o, 140_000); deliver(o); giveBack(o); refund(o, 30_000, false) }},
		{"returned, never paid", -50_000, func(o *orderDetail) { deliver(o); giveBack(o) }},
		{"cancelled", 0, cancel},
		{"cancelled after paying", 140_000, func(o *orderDetail) { pay(o, 140_000); cancel(o) }},
		{"cancelled and refunded", 0, func(o *orderDetail) { pay(o, 140_000); cancel(o); refund(o, 140_000, false) }},
	} {
		o := place(t, b, draft(p.Variants[0].ID, 1, 1, ""))
		c.change(&o)
		if o.Balance != c.balance {
			t.Errorf("%s: balance %d, want %d", c.name, o.Balance, c.balance)
		}
	}
	// Money that never came in: only what succeeded counts, and holding it isn't collecting it.
	if _, err := app.pool.Exec(t.Context(), `INSERT INTO payment_transaction (order_id, kind, status, gateway, amount, idempotency_key)
		SELECT o.id, x.kind, x.status, 'cash', 1000, gen_random_uuid() FROM orders o,
		(VALUES ('sale', 'pending'), ('sale', 'failure'), ('capture', 'failure'), ('authorization', 'success')) x (kind, status)`); err != nil {
		t.Fatal(err)
	}
	want := counts{
		Unpaid: 4, UnpaidAmount: 140_000 + 90_000 + 100_000 + 50_000, DeliveredUnpaid: 2, DeliveredUnpaidAmount: 100_000 + 50_000,
		Owed: 3, OwedAmount: 90_000 + 60_000 + 140_000,
	}
	check(want)
	var view counts
	if err := app.pool.QueryRow(t.Context(), `SELECT count(*) FILTER (WHERE balance < 0), (-sum(balance) FILTER (WHERE balance < 0))::bigint,
		count(*) FILTER (WHERE balance > 0), (sum(balance) FILTER (WHERE balance > 0))::bigint FROM order_balance`).Scan(&view.Unpaid, &view.UnpaidAmount, &view.Owed, &view.OwedAmount); err != nil {
		t.Fatal(err)
	}
	view.DeliveredUnpaid, view.DeliveredUnpaidAmount = want.DeliveredUnpaid, want.DeliveredUnpaidAmount
	if view != want {
		t.Errorf("order_balance: %+v, want %+v", view, want)
	}
}

// A cart isn't abandoned if the same customer, email or phone number ordered
// after it. Each is compared exactly, and one that is missing matches nothing.
func TestWhichCartsAreAbandoned(t *testing.T) {
	app := newTestApp(t)
	b, p, _ := openShopIn(t, app)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := app.pool.Exec(t.Context(), sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO customer (id, email) OVERRIDING SYSTEM VALUE VALUES (901, 'one@example.com'), (902, 'two@example.com'), (903, 'three@example.com')`)
	order := func(customer, email, phone any, ago string) {
		t.Helper()
		exec(`INSERT INTO orders (number, currency, subtotal, customer_id, email, phone, created_at) VALUES (gen_random_uuid()::text, 'VND', 0, $1, $2, $3, now() - $4::interval)`, customer, email, phone, ago)
	}
	order(901, "Buyer@Example.com", "0901000001", "1 hour")
	order(nil, "only@example.com", nil, "1 hour")
	order(nil, nil, "0901000002", "1 hour")
	order(nil, nil, nil, "1 hour")
	order(902, "early@example.com", "0901000003", "3 hours") // Before the carts.

	want := map[string]string{}
	for _, c := range []struct {
		name                   string
		customer, email, phone any
		ago                    string
		draft, abandoned       bool
	}{
		{"same customer", 901, nil, nil, "2 hours", false, false},
		{"same customer, other contacts", 901, "x@example.com", "0901999999", "2 hours", false, false},
		{"same email", nil, "Buyer@Example.com", nil, "2 hours", false, false},
		{"same email, other customer and phone", 903, "Buyer@Example.com", "0901999999", "2 hours", false, false},
		{"same email in lower case", nil, "buyer@example.com", nil, "2 hours", false, true},
		{"same email in upper case", nil, "BUYER@EXAMPLE.COM", nil, "2 hours", false, true},
		{"same email with a space", nil, "Buyer@Example.com ", nil, "2 hours", false, true},
		{"same phone", nil, nil, "0901000001", "2 hours", false, false},
		{"same phone, other customer and email", 903, "x@example.com", "0901000001", "2 hours", false, false},
		{"same phone, written differently", nil, nil, "+84901000001", "2 hours", false, true},
		{"email of an order with nothing else", 903, "only@example.com", "0901999999", "2 hours", false, false},
		{"phone of an order with nothing else", 903, "x@example.com", "0901000002", "2 hours", false, false},
		{"each from another order", 902, "only@example.com", "0901000002", "2 hours", false, false},
		{"nobody ordered", 903, "x@example.com", "0901999999", "2 hours", false, true},
		{"only a customer", 903, nil, nil, "2 hours", false, true},
		{"only an email", nil, "x@example.com", nil, "2 hours", false, true},
		{"only a phone", nil, nil, "0901999999", "2 hours", false, true},
		{"ordered before", 902, "early@example.com", "0901000003", "2 hours", false, true},
		{"nobody to reach", nil, nil, nil, "2 hours", false, false},
		{"still busy", 903, "x@example.com", "0901999999", "30 minutes", false, false},
		{"entered by staff", 903, "x@example.com", "0901999999", "2 hours", true, false},
	} {
		id := uuid.New().String()
		exec(`INSERT INTO cart (id, currency, customer_id, email, phone, updated_at, draft) VALUES ($1, 'VND', $2, $3, $4, now() - $5::interval, $6)`, id, c.customer, c.email, c.phone, c.ago, c.draft)
		exec(`INSERT INTO cart_line (cart_id, variant_id, quantity) VALUES ($1, $2, 1)`, id, p.Variants[0].ID)
		if c.abandoned {
			want[id] = c.name
		}
	}
	var list struct {
		Total int
		Items []struct{ ID string }
	}
	b.want(200, "GET", "/v1/draft-orders?kind=abandoned&pageSize=100", "").decode(t, &list)
	var todo struct {
		Orders struct{ AbandonedCarts, AbandonedAmount int }
	}
	b.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
	if n := len(want); list.Total != n || todo.Orders.AbandonedCarts != n || todo.Orders.AbandonedAmount != n*100_000 {
		t.Errorf("%d in the list, %+v on the dashboard, want %d", list.Total, todo.Orders, n)
	}
	for _, c := range list.Items {
		if want[c.ID] == "" {
			t.Errorf("cart %s is in the list", c.ID)
		}
		delete(want, c.ID)
	}
	for _, name := range want {
		t.Errorf("%s: not in the list", name)
	}
}
