package main

import (
	"fmt"
	"maps"
	"net/url"
	"testing"

	"github.com/jackc/pgx/v5"
)

type salesNumbers struct {
	Orders, Quantity, Returned, Goods, Discounts, Returns, Sales, PreviousSales int64
	Cost, Profit, UnknownCost                                                   *int64
}

type salesReport struct {
	From, To string
	Totals   salesNumbers
	Total    int
	Items    []struct {
		ID                                                               string
		Name, Variant, From, To                                          *string
		ProductID, VariantID, CategoryID, ChannelID, CustomerID, StaffID *int64
		salesNumbers
	}
}

// checkSalesReport compares the sales report of the demo shop with the overview
// and with the list of orders.
func checkSalesReport(t *testing.T, app *testApp, b *browser) {
	t.Helper()
	// One line in five orders has no cost, like those from before costs were kept.
	if _, err := app.pool.Exec(t.Context(), `UPDATE order_line SET unit_cost = NULL WHERE id IN (SELECT min(id) FROM order_line WHERE order_id % 5 = 0 GROUP BY order_id)`); err != nil {
		t.Fatal(err)
	}
	for _, period := range []string{"range=30d", "range=90d", "range=month&compare=year", "range=90d&channelId=1"} {
		var overview struct {
			Sales, Orders struct{ Current, Previous int64 }
			Profit        struct{ Current, UnknownCost int64 }
		}
		b.want(200, "GET", "/v1/dashboard/summary?"+period, "").decode(t, &overview)
		for _, by := range []string{"day", "week", "month", "product", "variant", "category", "channel", "city", "customer", "staff"} {
			name := by + " " + period
			var r salesReport
			b.want(200, "GET", "/v1/reports/sales/export?by="+by+"&"+period, "").decode(t, &r)
			if n := r.Totals; n.Sales != overview.Sales.Current || n.PreviousSales != overview.Sales.Previous || n.Orders != overview.Orders.Current ||
				*n.Profit != overview.Profit.Current || *n.UnknownCost != overview.Profit.UnknownCost || n.Goods-n.Discounts-n.Returns != n.Sales {
				t.Errorf("%s: %+v, the overview says %+v", name, n, overview)
			}
			if *r.Totals.UnknownCost == 0 {
				t.Errorf("%s: no order with an unknown cost", name)
			}
			var sum salesNumbers
			var profit int64
			for _, row := range r.Items {
				sum.Sales += row.Sales
				sum.PreviousSales += row.PreviousSales
				sum.Quantity += row.Quantity
				profit += *row.Profit
			}
			if sum.Sales != r.Totals.Sales || sum.PreviousSales != r.Totals.PreviousSales || sum.Quantity != r.Totals.Quantity || profit != *r.Totals.Profit {
				t.Errorf("%s: the rows add up to %+v and %d, not %+v", name, sum, profit, r.Totals)
			}
			if len(r.Items) != r.Total || r.Total == 0 {
				t.Fatalf("%s: %d of %d rows", name, len(r.Items), r.Total)
			}
			// The first row opens a list of exactly its orders.
			row := r.Items[0]
			if by == "staff" && row.StaffID == nil && len(r.Items) > 1 {
				row = r.Items[1] // Nothing opens what customers ordered themselves.
			}
			query := url.Values{"state": {"valid"}, "from": {r.From}, "to": {r.To}}
			if period == "range=90d&channelId=1" {
				query.Set("channelId", "1")
			}
			for param, id := range map[string]*int64{"productId": row.ProductID, "variantId": row.VariantID, "categoryId": row.CategoryID, "channelId": row.ChannelID, "customerId": row.CustomerID, "staffId": row.StaffID} {
				if id != nil {
					query.Set(param, fmt.Sprint(*id))
				}
			}
			if by == "city" {
				query.Set("city", *row.Name)
			}
			if row.From != nil {
				query.Set("from", *row.From)
				query.Set("to", *row.To)
			}
			var list struct{ Total int64 }
			b.want(200, "GET", "/v1/orders?"+query.Encode(), "").decode(t, &list)
			if list.Total != row.Orders {
				t.Errorf("%s: %d orders in the list %s, %d in the report", name, list.Total, query.Encode(), row.Orders)
			}
		}
	}
	for _, sort := range []string{"name", "orders", "quantity", "returned", "goods", "discounts", "returns", "sales", "previousSales", "cost", "profit", "margin"} {
		b.want(200, "GET", "/v1/reports/sales?by=variant&pageSize=10&page=2&sort="+sort, "")
	}
	// One category: fewer sales, and no other categories.
	var all, one salesReport
	b.want(200, "GET", "/v1/reports/sales?by=category&range=90d", "").decode(t, &all)
	b.want(200, "GET", fmt.Sprintf("/v1/reports/sales?by=category&range=90d&categoryId=%d", *all.Items[0].CategoryID), "").decode(t, &one)
	if one.Total != 1 || one.Totals.Sales != all.Items[0].Sales || all.Total < 2 {
		t.Errorf("one category: %+v, all: %+v", one, all)
	}
	checkSalesByView(t, app, b)
	// A page after the last one still has the numbers of all rows, and a period without orders has zeros.
	var past, empty salesReport
	b.want(200, "GET", "/v1/reports/sales?by=category&range=90d&page=99", "").decode(t, &past)
	if past.Items == nil || len(past.Items) != 0 || past.Total != all.Total || fmt.Sprint(past.Totals.Sales, *past.Totals.Cost) != fmt.Sprint(all.Totals.Sales, *all.Totals.Cost) {
		t.Errorf("after the last page: %+v, all: %+v", past, all)
	}
	for by, rows := range map[string]int{"product": 0, "city": 0, "day": 2} {
		b.want(200, "GET", "/v1/reports/sales?from=2001-01-01&to=2001-01-02&by="+by, "").decode(t, &empty)
		if n := empty.Totals; empty.Items == nil || len(empty.Items) != rows || empty.Total != rows || n.Orders != 0 || n.Sales != 0 || n.Cost == nil || *n.Cost != 0 || *n.UnknownCost != 0 {
			t.Errorf("no orders by %s: %+v", by, empty)
		}
	}
}

// checkSalesByView compares every row with the views that say what a line sold for
// and what an order cost. It leaves some orders without a channel or city, and
// writes one city in two ways.
func checkSalesByView(t *testing.T, app *testApp, b *browser) {
	t.Helper()
	if _, err := app.pool.Exec(t.Context(), `UPDATE orders SET channel_id = CASE WHEN id % 7 <> 0 THEN channel_id END,
		shipping_address = CASE id % 7 WHEN 0 THEN NULL WHEN 1 THEN shipping_address || '{"city":"TP.HCM"}' WHEN 2 THEN shipping_address || '{"city":"Hồ Chí Minh"}' ELSE shipping_address END`); err != nil {
		t.Fatal(err)
	}
	for by, id := range map[string]string{
		"variant": "coalesce(l.variant_id::text, concat_ws(' ', 'title', l.title, l.variant_title))", "category": "p.category_id::text",
		"channel": "o.channel_id::text", "staff": "o.staff_id::text", "city": "city_key(o.shipping_address->>'city')",
	} {
		for _, category := range []int64{0, 1} {
			var r salesReport
			b.want(200, "GET", fmt.Sprintf("/v1/reports/sales/export?by=%s&range=90d&categoryId=%d", by, category), "").decode(t, &r)
			got := map[string]string{}
			for _, row := range r.Items {
				if row.Orders > 0 {
					got[row.ID] = fmt.Sprint(row.Orders, row.Quantity, row.Returned, row.Goods, row.Discounts, row.Returns, row.Sales, *row.Cost, *row.Profit, *row.UnknownCost)
				}
			}
			rows, err := app.pool.Query(t.Context(), `
				SELECT coalesce(`+id+`, ''), concat_ws(' ', count(DISTINCT o.id), sum(l.quantity), sum(s.returned), sum(s.goods), sum(s.discounts), sum(s.returns), sum(s.goods - s.discounts - s.returns),
				       coalesce(sum(x.cost) FILTER (WHERE c.cost IS NOT NULL), 0), coalesce(sum(s.goods - s.discounts - s.returns - x.cost) FILTER (WHERE c.cost IS NOT NULL), 0),
				       count(DISTINCT o.id) FILTER (WHERE c.cost IS NULL))
				FROM orders o JOIN order_profit c ON c.order_id = o.id JOIN order_line l ON l.order_id = o.id JOIN order_line_sales s ON s.order_line_id = l.id
				LEFT JOIN product p ON p.id = l.product_id CROSS JOIN LATERAL (SELECT coalesce(l.unit_cost, 0) * (l.quantity - s.restocked) AS cost) x
				WHERE o.cancelled_at IS NULL AND (o.created_at AT TIME ZONE $1)::date BETWEEN $2::text::date AND $3::text::date AND ($4::bigint = 0 OR p.category_id = $4)
				GROUP BY 1`, "Asia/Ho_Chi_Minh", r.From, r.To, category)
			if err != nil {
				t.Fatal(err)
			}
			want := map[string]string{}
			var key, numbers string
			if _, err := pgx.ForEachRow(rows, []any{&key, &numbers}, func() error { want[key] = numbers; return nil }); err != nil {
				t.Fatal(err)
			}
			if len(want) == 0 || !maps.Equal(got, want) {
				t.Errorf("sales by %s of category %d: %v, the views say %v", by, category, got, want)
			}
		}
	}
}

func TestSalesReportPermissions(t *testing.T) {
	app := newTestApp(t)
	app.login(t, "alice")
	b := app.staff(t, "reporter", "reports.view")
	var r salesReport
	b.want(200, "GET", "/v1/reports/sales?by=day&range=7d", "").decode(t, &r)
	if len(r.Items) != 7 || r.Items[0].Cost != nil || r.Totals.Cost != nil || r.Totals.Profit != nil || r.Totals.UnknownCost != nil {
		t.Errorf("without costs.view: %+v", r)
	}
	b.want(200, "GET", "/v1/reports/sales", "")
	// Not even the order of the rows gives the costs away.
	b.want(403, "GET", "/v1/reports/sales?sort=margin", "")
	b.want(403, "GET", "/v1/reports/sales?by=customer", "")
	b.want(403, "GET", "/v1/reports/sales/export", "")
}
