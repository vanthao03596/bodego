package main

import (
	"fmt"
	"testing"
	"time"
	"uuid"

	"github.com/vanthao03596/tanstack-admin/api/internal/config"
)

type paymentNumbers struct {
	Payments, Collected, Refunded, Net, PreviousNet int64
	Gateways                                        map[string]int64
}

type paymentReport struct {
	Totals paymentNumbers
	Items  []struct {
		ID, From, To string
		Gateway      *string
		paymentNumbers
	}
}

type paymentList struct {
	Amount int64
	Total  int64
	Items  []struct{ ID, OrderID, Amount int64 }
}

type taxNumbers struct{ Goods, Shipping, Returns, Revenue, Tax, Adjustments, Total int64 }

type taxReport struct {
	Documents int64
	Totals    taxNumbers
	Items     []struct {
		From, To  string
		Documents int64
		taxNumbers
	}
}

type documentList struct {
	Total  int64
	Totals taxNumbers
	Items  []struct {
		ID, Kind, Number string
		OrderID          int64
		taxNumbers
	}
}

// checkMoneyReports compares the reports about money and tax in the demo shop
// with each other, with the overview and with the orders.
func checkMoneyReports(t *testing.T, app *testApp, b *browser) {
	t.Helper()
	for _, period := range []string{"range=30d", "range=year", "range=90d&channelId=1", "range=quarter&compare=year"} {
		var list paymentList
		b.want(200, "GET", "/v1/reports/payments/entries/export?"+period, "").decode(t, &list)
		if list.Total != int64(len(list.Items)) || list.Total == 0 {
			t.Errorf("payments %s: %d of %d", period, len(list.Items), list.Total)
		}
		var previous int64
		for i, by := range []string{"day", "week", "month", "gateway"} {
			var r paymentReport
			b.want(200, "GET", "/v1/reports/payments?by="+by+"&"+period, "").decode(t, &r)
			if i == 0 {
				previous = r.Totals.PreviousNet
			}
			if n := r.Totals; n.Net != list.Amount || n.Payments != list.Total || n.Collected-n.Refunded != n.Net || n.PreviousNet != previous {
				t.Errorf("payments by %s %s: %+v, the list has %d in %d", by, period, n, list.Amount, list.Total)
			}
			var net, byGateway int64
			for _, row := range r.Items {
				net += row.Net
				for _, amount := range row.Gateways {
					byGateway += amount
				}
			}
			if net != r.Totals.Net || byGateway != net {
				t.Errorf("payments by %s %s: the rows add up to %d and %d, not %d", by, period, net, byGateway, r.Totals.Net)
			}
		}

		var documents documentList
		b.want(200, "GET", "/v1/reports/tax/entries/export?"+period, "").decode(t, &documents)
		for _, by := range []string{"day", "month"} {
			var r taxReport
			b.want(200, "GET", "/v1/reports/tax?by="+by+"&"+period, "").decode(t, &r)
			var sum taxNumbers
			for _, row := range r.Items {
				sum.Revenue += row.Revenue
				sum.Tax += row.Tax
				sum.Total += row.Total
			}
			if r.Totals != documents.Totals || r.Documents != documents.Total || sum.Revenue != r.Totals.Revenue || sum.Tax != r.Totals.Tax || sum.Total != r.Totals.Total {
				t.Errorf("tax by %s %s: %+v, rows %+v, documents %+v", by, period, r, sum, documents.Totals)
			}
			if n := r.Totals; n.Goods+n.Shipping-n.Returns != n.Revenue || n.Revenue+n.Tax-n.Adjustments != n.Total || n.Tax <= 0 {
				t.Errorf("tax by %s %s: %+v", by, period, n)
			}
		}
	}
	checkBooks(t, app, b)

	var todo struct {
		Orders struct{ Unpaid, UnpaidAmount, DeliveredUnpaid, DeliveredUnpaidAmount int64 }
	}
	b.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
	type owed struct{ Orders, Amount int64 }
	for _, group := range []string{"", "delivered", "week", "month"} {
		var r struct {
			Groups map[string]owed
			Total  int64
			Items  []struct {
				Customer          *string
				Total, Paid, Owed int64
			}
		}
		query := ""
		if group != "" {
			query = "?group=" + group
		}
		b.want(200, "GET", "/v1/reports/unpaid/export"+query, "").decode(t, &r)
		if n := todo.Orders; r.Groups["all"] != (owed{n.Unpaid, n.UnpaidAmount}) || r.Groups["delivered"] != (owed{n.DeliveredUnpaid, n.DeliveredUnpaidAmount}) {
			t.Errorf("unpaid: %+v, the overview says %+v", r.Groups, n)
		}
		var sum int64
		for _, o := range r.Items {
			sum += o.Owed
			if o.Total-o.Paid != o.Owed || o.Customer == nil {
				t.Errorf("unpaid: %+v", o)
			}
		}
		if group == "" {
			group = "all"
		}
		if r.Groups[group] != (owed{r.Total, sum}) {
			t.Errorf("unpaid %s: %d orders with %d, not %+v", group, r.Total, sum, r.Groups[group])
		}
	}
	for path, sorts := range map[string][]string{"unpaid": {"createdAt", "deliveredAt", "total", "owed"}, "payments/entries": {"at", "amount"}, "tax/entries": {"at", "revenue", "tax", "total"}} {
		for _, sort := range sorts {
			b.want(200, "GET", "/v1/reports/"+path+"?pageSize=10&page=2&dir=desc&sort="+sort, "")
		}
	}
}

// checkBooks compares the documents of every order that has nothing left to send
// with what the order is worth.
func checkBooks(t *testing.T, app *testApp, b *browser) {
	t.Helper()
	var documents documentList
	b.want(200, "GET", "/v1/reports/tax/entries/export?from="+time.Now().AddDate(0, 0, -360).Format(time.DateOnly), "").decode(t, &documents)
	booked := map[int64]int64{}
	for _, d := range documents.Items {
		booked[d.OrderID] += d.Total
	}
	rows, err := app.pool.Query(t.Context(), `SELECT b.order_id, b.current_total, (SELECT count(*) FROM order_line l WHERE l.order_id = b.order_id) FROM order_balance b
		WHERE EXISTS (SELECT 1 FROM fulfillment f WHERE f.order_id = b.order_id)
		AND NOT EXISTS (SELECT 1 FROM fulfillment_order o JOIN fulfillment_order_line l ON l.fulfillment_order_id = o.id WHERE o.order_id = b.order_id AND l.remaining_quantity > 0)`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	checked := 0
	for rows.Next() {
		var id, total, lines int64
		if err := rows.Scan(&id, &total, &lines); err != nil {
			t.Fatal(err)
		}
		// Spreading a discount over the units of a line can be one dong off.
		if off := booked[id] - total; off > lines || off < -lines {
			t.Errorf("order %d: %d in the books, worth %d", id, booked[id], total)
		}
		checked++
	}
	if rows.Err() != nil || checked == 0 {
		t.Errorf("no orders in the books: %v", rows.Err())
	}
}

// An order that leaves in parts counts part by part, and what was taken off it never does.
func TestBooksOfAnOrderInParts(t *testing.T) {
	app := newTestApp(t, func(s *config.Shop) { s.TaxIncluded = true })
	b, p, location := openShopIn(t, app)
	b.want(201, "POST", "/v1/discounts", `{"title":"Odd","method":"code","kind":"amount_off_order","valueType":"fixed","value":10000,"startsAt":"2020-01-01T00:00:00Z","codes":["ODD"]}`)
	o := place(t, b, draft(p.Variants[0].ID, 4, 1, `"ODD"`))
	path := fmt.Sprintf("/v1/orders/%d", o.ID)
	line := o.FulfillmentOrders[0].Lines[0].ID
	book := func(documents int64, shipping, adjustments, total int64) {
		t.Helper()
		var r taxReport
		b.want(200, "GET", "/v1/reports/tax?range=7d&by=day", "").decode(t, &r)
		if n := r.Totals; r.Documents != documents || n.Shipping != shipping || n.Adjustments != adjustments || n.Total < total-1 || n.Total > total+1 {
			t.Errorf("%+v, want %d documents worth %d", r, documents, total)
		}
	}
	ship := func() {
		t.Helper()
		b.want(200, "POST", path+"/fulfillments", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":1}]}`, uuid.New(), o.FulfillmentOrders[0].ID, line)).decode(t, &o)
	}
	// Paid, and 5,000 given back before anything has left.
	b.want(200, "POST", path+"/payments", fmt.Sprintf(`{"key":"%s","amount":%d,"gateway":"cash"}`, uuid.New(), o.Total))
	b.want(200, "POST", path+"/refunds", fmt.Sprintf(`{"key":"%s","amount":5000,"keepOwing":false}`, uuid.New()))
	book(0, 0, 0, 0)
	ship()
	book(2, 27_273, 5_000, 97_500+30_000-5_000)
	b.want(200, "POST", path+"/removals", fmt.Sprintf(`{"key":"%s","items":[{"fulfillmentOrderLineId":%d,"quantity":1}],"restock":true,"reason":"other"}`, uuid.New(), line))
	ship()
	ship()
	book(4, 27_273, 5_000, 3*97_500+30_000-5_000)
	b.want(200, "POST", path+"/returns", fmt.Sprintf(`{"key":"%s","shippingFee":20000,"items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"other"}]}`,
		uuid.New(), o.Fulfillments[0].ID, line)).decode(t, &o)
	b.want(200, "POST", fmt.Sprintf("%s/returns/%d/receipts", path, o.Returns[0].ID), fmt.Sprintf(`{"key":"%s","locationId":%d,"items":[{"returnLineId":%d,"quantity":1,"restock":true}]}`,
		uuid.New(), location.ID, o.Returns[0].Lines[0].ID))
	book(5, 27_273, 5_000-20_000, 2*97_500+30_000-5_000+20_000)
	checkBooks(t, app, b)

	var r paymentReport
	b.want(200, "GET", "/v1/reports/payments?range=today&by=gateway", "").decode(t, &r)
	if n := r.Totals; n.Collected != o.Total || n.Refunded != 5_000 || n.Payments != 2 || len(r.Items) != 1 || r.Items[0].ID != "cash" {
		t.Errorf("payments: %+v", r)
	}
}

func TestMoneyReportPermissions(t *testing.T) {
	app := newTestApp(t)
	admin, p, _ := openShopIn(t, app)
	place(t, admin, draft(p.Variants[0].ID, 1, 1, ""))
	b := app.staff(t, "reporter", "reports.view")
	for _, path := range []string{"payments", "payments/entries", "unpaid", "tax", "tax/entries"} {
		b.want(200, "GET", "/v1/reports/"+path, "")
		b.want(403, "GET", "/v1/reports/"+path+"/export", "")
	}
	var r struct{ Items []struct{ Customer *string } }
	b.want(200, "GET", "/v1/reports/unpaid", "").decode(t, &r)
	if len(r.Items) != 1 || r.Items[0].Customer != nil {
		t.Errorf("without orders.view: %+v", r)
	}
}
