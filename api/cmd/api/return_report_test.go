package main

import (
	"fmt"
	"testing"
	"uuid"
)

type returnNumbers struct {
	Orders, Cancelled, Reached, Refused, Delivered, Returned, Exchanged, CancelledGoods, ReturnedGoods int64
	Reason                                                                                             *string
}

type returnReport struct {
	Totals returnNumbers
	Total  int
	Items  []struct {
		ID   string
		Name *string
		returnNumbers
	}
}

type reasonReport struct {
	Items []struct {
		Kind, Reason         string
		Orders, Quantity, Of int64
	}
}

type discountNumbers struct{ Orders, Products, Shipping, Amount, Sales int64 }

type discountReport struct {
	Totals              discountNumbers
	AllOrders, AllSales int64
	Items               []struct {
		ID, Title  string
		DiscountID *int64
		Code       *string
		Automatic  bool
		discountNumbers
	}
}

type buyerNumbers struct {
	Buyers, New, Returning, FirstOrders, RepeatOrders, FirstSales, RepeatSales, OtherOrders, OtherSales, Sales int64
}

type buyerReport struct {
	Totals buyerNumbers
	Items  []struct {
		From string
		buyerNumbers
	}
}

// checkOrderReports compares the reports about returns, discounts and customers
// in the demo shop with the overview, the sales report and the list of orders.
func checkOrderReports(t *testing.T, _ *testApp, b *browser) {
	t.Helper()
	for _, period := range []string{"range=30d", "range=90d", "range=90d&channelId=1", "from=" + shopDay(t, -300)} {
		type rate struct{ Count, Of struct{ Current int64 } }
		var overview struct {
			Sales, Orders                           struct{ Current int64 }
			Returning, Refused, Returned, Exchanged rate
		}
		b.want(200, "GET", "/v1/dashboard/summary?"+period, "").decode(t, &overview)
		var sales salesReport
		b.want(200, "GET", "/v1/reports/sales?"+period, "").decode(t, &sales)

		for _, by := range []string{"day", "week", "month", "product", "variant", "category", "channel", "city"} {
			var r returnReport
			b.want(200, "GET", "/v1/reports/returns/export?by="+by+"&"+period, "").decode(t, &r)
			n := r.Totals
			if n.Refused != overview.Refused.Count.Current || n.Reached != overview.Refused.Of.Current || n.Returned != overview.Returned.Count.Current || n.Delivered != overview.Returned.Of.Current ||
				n.Exchanged != overview.Exchanged.Count.Current || n.Returned != overview.Exchanged.Of.Current || n.Exchanged == 0 && period == "range=90d" ||
				n.Orders-n.Cancelled != overview.Orders.Current || n.ReturnedGoods != sales.Totals.Returns {
				t.Errorf("returns by %s %s: %+v, the overview says %+v", by, period, n, overview)
			}
			var sum returnNumbers
			for _, row := range r.Items {
				sum.Orders += row.Orders
				sum.Cancelled += row.Cancelled
				sum.CancelledGoods += row.CancelledGoods
				sum.ReturnedGoods += row.ReturnedGoods
				if row.Returned > row.Delivered || row.Exchanged > row.Returned || row.Refused > row.Reached || (row.Returned > 0) && row.Reason == nil {
					t.Errorf("returns by %s %s: %+v", by, period, row)
				}
			}
			if sum.CancelledGoods != n.CancelledGoods || sum.ReturnedGoods != n.ReturnedGoods || r.Total != len(r.Items) {
				t.Errorf("returns by %s %s: the rows add up to %+v, not %+v", by, period, sum, n)
			}
			// An order can be about several products, but has one day and one city.
			if by != "product" && by != "variant" && by != "category" && (sum.Orders != n.Orders || sum.Cancelled != n.Cancelled) {
				t.Errorf("returns by %s %s: the rows have %+v orders, not %+v", by, period, sum, n)
			}
			var list struct{ Total int64 }
			b.want(200, "GET", "/v1/orders?state=cancelled&pageSize=10&"+dates(sales.From, sales.To)+channelOf(period), "").decode(t, &list)
			if list.Total != n.Cancelled {
				t.Errorf("%s: %d cancelled orders in the list, %d in the report", period, list.Total, n.Cancelled)
			}
		}
		var reasons reasonReport
		b.want(200, "GET", "/v1/reports/returns/reasons/export?"+period, "").decode(t, &reasons)
		units := map[string]int64{}
		for _, row := range reasons.Items {
			units[row.Kind] += row.Quantity
		}
		for _, row := range reasons.Items {
			if row.Of != units[row.Kind] || row.Orders == 0 {
				t.Errorf("reasons %s: %+v of %d", period, row, units[row.Kind])
			}
		}
		if len(units) != 4 && period == "range=90d" {
			t.Errorf("reasons: %+v", reasons)
		}

		for _, by := range []string{"code", "discount"} {
			var r discountReport
			b.want(200, "GET", "/v1/reports/discounts/export?by="+by+"&"+period, "").decode(t, &r)
			var sum discountNumbers
			for _, row := range r.Items {
				sum.Amount += row.Amount
				sum.Orders += row.Orders
				if row.Automatic && row.Code != nil || by == "code" && !row.Automatic && row.Code == nil || row.Products+row.Shipping != row.Amount {
					t.Errorf("discounts by %s %s: %+v", by, period, row)
				}
			}
			if n := r.Totals; sum.Amount != n.Amount || sum.Orders < n.Orders || n.Orders == 0 || n.Orders > r.AllOrders || r.AllOrders != overview.Orders.Current || r.AllSales != overview.Sales.Current {
				t.Errorf("discounts by %s %s: %+v, rows %+v", by, period, r, sum)
			}
		}

		for _, by := range []string{"day", "week", "month"} {
			var r buyerReport
			b.want(200, "GET", "/v1/reports/customers/export?by="+by+"&"+period, "").decode(t, &r)
			var sum buyerNumbers
			for _, row := range r.Items {
				sum.New += row.New
				sum.FirstOrders += row.FirstOrders
				sum.RepeatOrders += row.RepeatOrders
				sum.Sales += row.Sales
			}
			n := r.Totals
			if n.Returning != overview.Returning.Count.Current || n.Buyers != overview.Returning.Of.Current || n.Sales != overview.Sales.Current || n.FirstOrders+n.RepeatOrders+n.OtherOrders != overview.Orders.Current ||
				n.FirstSales+n.RepeatSales+n.OtherSales != n.Sales {
				t.Errorf("customers by %s %s: %+v, the overview says %+v", by, period, n, overview)
			}
			if sum.New != n.New || sum.FirstOrders != n.FirstOrders || sum.RepeatOrders != n.RepeatOrders || sum.Sales != n.Sales {
				t.Errorf("customers by %s %s: the rows add up to %+v, not %+v", by, period, sum, n)
			}
		}
	}
	for path, sorts := range map[string][]string{
		"returns":   {"name", "orders", "cancelled", "refused", "returned", "exchanged", "cancelledGoods", "returnedGoods"},
		"discounts": {"title", "code", "orders", "products", "shipping", "amount", "sales"},
	} {
		for _, sort := range sorts {
			b.want(200, "GET", "/v1/reports/"+path+"?pageSize=2&page=2&dir=desc&sort="+sort, "")
		}
		b.want(422, "GET", "/v1/reports/"+path+"?sort=nonsense", "")
	}
}

func dates(from, to string) string { return "from=" + from + "&to=" + to }

func channelOf(period string) string {
	if len(period) > 12 && period[len(period)-12:] == "&channelId=1" {
		return "&channelId=1"
	}
	return ""
}

func TestReturnDiscountAndCustomerReports(t *testing.T) {
	app := newTestApp(t)
	b, p, location := openShopIn(t, app)
	b.want(201, "POST", "/v1/discounts", `{"title":"Ten","method":"code","kind":"amount_off_order","valueType":"fixed","value":10000,"startsAt":"2020-01-01T00:00:00Z","codes":["TEN","OTHER"]}`)
	cancelled := place(t, b, draft(p.Variants[0].ID, 1, 1, ""))
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/cancel", cancelled.ID), `{"reason":"inventory","restock":true}`)
	// The first that counts, though the same customer had cancelled one before.
	place(t, b, draft(p.Variants[0].ID, 1, 1, `"TEN"`))
	sent := place(t, b, draft(p.Variants[0].ID, 2, 1, `"other"`))
	path := fmt.Sprintf("/v1/orders/%d", sent.ID)
	line := sent.FulfillmentOrders[0].Lines[0].ID
	b.want(200, "POST", path+"/fulfillments", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":2}]}`, uuid.New(), sent.FulfillmentOrders[0].ID, line)).decode(t, &sent)
	b.want(200, "POST", fmt.Sprintf("%s/fulfillments/%d/delivery", path, sent.Fulfillments[0].ID), `{"status":"delivered"}`)
	b.want(200, "POST", path+"/returns", fmt.Sprintf(`{"key":"%s","shippingFee":0,"items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"too_small"}]}`,
		uuid.New(), sent.Fulfillments[0].ID, line))

	var r returnReport
	b.want(200, "GET", "/v1/reports/returns?by=product", "").decode(t, &r)
	if n := r.Totals; n.Orders != 3 || n.Cancelled != 1 || n.Reached != 1 || n.Refused != 0 || n.Delivered != 1 || n.Returned != 1 || n.CancelledGoods != 100_000 || n.Reason == nil || *n.Reason != "too_small" || len(r.Items) != 1 {
		t.Errorf("returns: %+v", r)
	}
	var reasons reasonReport
	b.want(200, "GET", "/v1/reports/returns/reasons", "").decode(t, &reasons)
	if fmt.Sprint(reasons.Items) != "[{cancelled inventory 1 1 1} {returned too_small 1 1 1}]" {
		t.Errorf("reasons: %+v", reasons.Items)
	}
	// They get an L for the other one.
	b.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", p.Variants[1].InventoryItemID), fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":1,"reason":"received"}`, uuid.New(), location.ID))
	b.want(200, "POST", path+"/returns", fmt.Sprintf(`{"key":"%s","shippingFee":0,"items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"too_small"}],"exchange":[{"variantId":%d,"quantity":1}]}`,
		uuid.New(), sent.Fulfillments[0].ID, line, p.Variants[1].ID))
	b.want(200, "GET", "/v1/reports/returns?by=product", "").decode(t, &r)
	b.want(200, "GET", "/v1/reports/returns/reasons", "").decode(t, &reasons)
	if n := r.Totals; n.Returned != 1 || n.Exchanged != 1 || fmt.Sprint(reasons.Items) != "[{cancelled inventory 1 1 1} {exchanged too_small 1 1 1} {returned too_small 1 1 1}]" {
		t.Errorf("one returned and one exchanged: %+v, %+v", n, reasons.Items)
	}
	var d discountReport
	b.want(200, "GET", "/v1/reports/discounts?sort=code", "").decode(t, &d)
	if n := d.Totals; len(d.Items) != 2 || *d.Items[0].Code != "OTHER" || d.Items[1].Sales != 90_000 || n.Orders != 2 || n.Amount != 20_000 || d.AllOrders != 2 {
		t.Errorf("discounts: %+v", d)
	}
	b.want(200, "GET", "/v1/reports/discounts?by=discount", "").decode(t, &d)
	if len(d.Items) != 1 || d.Items[0].Orders != 2 || d.Items[0].Code != nil || d.Items[0].Automatic {
		t.Errorf("discounts together: %+v", d)
	}
	var c buyerReport
	b.want(200, "GET", "/v1/reports/customers?range=today", "").decode(t, &c)
	if n := c.Totals; n.Buyers != 1 || n.New != 1 || n.Returning != 1 || n.FirstSales != 90_000 || n.RepeatSales != 190_000 {
		t.Errorf("customers: %+v", c)
	}

	reporter := app.staff(t, "reporter", "reports.view")
	for _, path := range []string{"returns", "returns/reasons", "discounts", "customers"} {
		reporter.want(200, "GET", "/v1/reports/"+path, "")
		reporter.want(403, "GET", "/v1/reports/"+path+"/export", "")
	}
}

// The panel refuses a page without a size, so a shop where nothing has happened yet would only see an error.
func TestReportsOfANewShop(t *testing.T) {
	alice := newTestApp(t).login(t, "alice")
	for _, path := range []string{"sales", "sales?by=product", "tax", "payments", "returns", "returns?by=product", "returns/reasons", "discounts", "customers", "stock", "unpaid"} {
		var page struct{ PageSize int }
		if alice.want(200, "GET", "/v1/reports/"+path, "").decode(t, &page); page.PageSize < 1 {
			t.Errorf("%s: %+v", path, page)
		}
	}
}
