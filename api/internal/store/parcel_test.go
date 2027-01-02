package store

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"uuid"
)

// An order with 300,000 ₫ of goods in one location, 2 × 100,000 ₫ in the other, and 30,000 ₫ for delivery. Each step is
// what happens to the first (1) or second (2) parcel, or a payment.
func TestMoneyOfEachParcel(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `UPDATE discount SET ends_at = starts_at + interval '1 second'`)
	s.exec(t, `UPDATE tax_category_rate SET rate_bps = 0`)
	s.exec(t, `UPDATE tax_setting SET rate_bps = 0`)
	s.exec(t, `UPDATE shipping_rate SET price = 30000 WHERE method_id = 1`)
	s.exec(t, `UPDATE product_variant SET price = CASE id WHEN 1 THEN 300000 ELSE 100000 END WHERE id IN (1, 2)`)
	must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 1, 1, -11, "", 0))
	must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 2, 1, 1000, "", 0))
	must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 1, 2, 1000, "", 0))

	for _, c := range []struct{ name, steps, want string }{
		{"both wait, and delivery goes with the first", "", "330000 200000"},
		{"the first ships", "ship:1", "330000 200000"},
		{"the second ships first", "ship:2", "330000 200000"},
		{"the first has arrived, and nobody noted the money yet", "ship:1 arrive:1", "330000 200000"},
		{"the money of the first is noted", "ship:1 arrive:1 cod:330000", "0 200000"},
		{"the second arrives first", "ship:2 arrive:2 cod:200000", "330000 0"},
		{"both have arrived", "ship:1 arrive:1 cod:330000 ship:2 arrive:2", "0 200000"},
		{"and the first after it", "ship:2 arrive:2 cod:200000 ship:1 arrive:1", "330000 0"},
		{"couriers bring the second first", "ship:1 waybill:1:330000 ship:2 waybill:2:200000 arrive:2 cod:200000 arrive:1", "330000 0"},
		{"a deposit is taken off the first", "transfer:100000", "230000 200000"},
		{"and not once more when it has arrived", "transfer:100000 ship:1 arrive:1 cod:230000", "0 200000"},
		{"a deposit above what the first costs", "transfer:400000", "0 130000"},
		{"everything is paid", "transfer:530000", "0 0"},
		{"the courier collects everything with the first", "ship:1 waybill:1:530000", "530000 0"},
		{"the courier collects nothing with the first", "ship:1 waybill:1:0", "0 530000"},
		{"the courier collects too little with the first", "ship:1 waybill:1:300000", "300000 230000"},
		{"the waybill is cancelled", "ship:1 waybill:1:0 unwaybill:1", "330000 200000"},
		{"couriers bring both", "ship:1 waybill:1:330000 ship:2 waybill:2:200000", "330000 200000"},
		{"the money of the first is noted, while the second is on its way", "ship:1 waybill:1:330000 ship:2 waybill:2:200000 arrive:1 cod:330000", "0 200000"},
		{"a transfer, while couriers are on their way", "ship:1 waybill:1:330000 ship:2 waybill:2:200000 transfer:530000", "0 0"},
		{"the first is refused, and delivery goes with the second", "ship:1 refuse:1", "0 230000"},
		{"and is back", "ship:1 refuse:1 back:1", "0 230000"},
		{"the second is refused", "ship:2 refuse:2", "330000 0"},
		{"both are refused", "ship:1 refuse:1 ship:2 refuse:2", "0 0"},
		{"a product is taken off", "remove:2", "330000"},
		{"half of the second ships", "ship:2:1", "330000 100000 100000"},
		{"and the rest after it", "ship:2:1 arrive:2 cod:100000 ship:2", "330000 0 100000"},
		{"one parcel after all", "move:1", "530000"},
		{"half of the second moves to the first", "move:2:1", "430000 100000"},
	} {
		t.Run(c.name, func(t *testing.T) {
			cart := s.cart(t, "x@example.com", 1, nil, [2]int64{1, 1}, [2]int64{2, 2})
			order := must[int64](t)(first(s.Checkout(ctx, cart, 530000)))
			key := func() string { return uuid.New().String() }
			for step := range strings.FieldsSeq(c.steps) {
				what, rest, _ := strings.Cut(step, ":")
				var n, amount int64
				_, _ = fmt.Sscanf(strings.Replace(rest, ":", " ", 1), "%d %d", &n, &amount) // Not every step has an amount.
				var fo, line, parcel, location int64
				if n <= 2 {
					if err := s.DB.QueryRow(ctx, `SELECT f.id, l.id, f.location_id, coalesce((SELECT max(fulfillment_id) FROM fulfillment_line WHERE fulfillment_order_line_id = l.id), 0)
						FROM fulfillment_order f JOIN fulfillment_order_line l ON l.fulfillment_order_id = f.id JOIN order_line o ON o.id = l.order_line_id
						WHERE f.order_id = $1 AND o.variant_id = $2`, order, n).Scan(&fo, &line, &location, &parcel); err != nil {
						t.Fatal(err)
					}
				}
				var items []Item
				if amount > 0 {
					items = []Item{{line, amount}}
				}
				var err error
				switch what {
				case "ship":
					_, err = s.Fulfill(ctx, key(), Shipment{FulfillmentOrderID: fo, Items: items}, 0)
				case "arrive":
					err = s.SetDelivery(ctx, parcel, "delivered", 0)
				case "refuse":
					err = s.SetDelivery(ctx, parcel, "refused", 0)
				case "back":
					_, err = s.ProcessReturn(ctx, key(), Receipt{ReturnID: get[int64](t, s, `SELECT id FROM order_return WHERE order_id = $1`, order), LocationID: location}, 0)
				case "waybill":
					_, err = s.DB.Exec(ctx, `INSERT INTO waybill (code, carrier, fulfillment_id, place_id, test, status, cod, fee) VALUES ($1::bigint::text, 'ghn', $1, 1, false, 'ready_to_pick', $2, 0)`, parcel, amount)
				case "unwaybill":
					_, err = s.DB.Exec(ctx, `UPDATE waybill SET cancelled_at = now() WHERE fulfillment_id = $1`, parcel)
				case "remove":
					_, err = s.RemoveItems(ctx, key(), order, []Item{{line, 2}}, true, "", 0)
				case "move":
					err = s.MoveItems(ctx, key(), order, Move{FulfillmentOrderID: fo, LocationID: 3 - location, Items: items, Transfer: true}, 0)
				case "cod":
					_, err = s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: key(), Amount: n})
				case "transfer":
					_, err = s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: key(), Amount: n, Gateway: "bank_deposit"})
				}
				if err != nil {
					t.Fatalf("%s: %v", step, err)
				}
			}
			if got := s.row(t, `SELECT string_agg(due::text, ' ' ORDER BY number) FROM order_parcels($1)`, order); got != c.want {
				t.Errorf("%s, want %s", got, c.want)
			}
		})
	}
	s.checkBooks(t)
}
