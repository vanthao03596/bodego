package main

import (
	"fmt"
	"net/url"
	"testing"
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
func checkSalesReport(t *testing.T, _ *testApp, b *browser) {
	t.Helper()
	for _, period := range []string{"range=30d", "range=90d", "range=last_month&compare=year", "range=90d&channelId=1"} {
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
	// One category: fewer sales, and no other categories.
	var all, one salesReport
	b.want(200, "GET", "/v1/reports/sales?by=category&range=90d", "").decode(t, &all)
	b.want(200, "GET", fmt.Sprintf("/v1/reports/sales?by=category&range=90d&categoryId=%d", *all.Items[0].CategoryID), "").decode(t, &one)
	if one.Total != 1 || one.Totals.Sales != all.Items[0].Sales || all.Total < 2 {
		t.Errorf("one category: %+v, all: %+v", one, all)
	}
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
