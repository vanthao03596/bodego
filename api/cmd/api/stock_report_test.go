package main

import (
	"fmt"
	"testing"
	"time"
	"uuid"
)

type stockNumbers struct {
	Opening, In, Out, Closing, Received, Returned, Shipped, Transferred, Adjusted int64
	Value, UnknownCost                                                            *int64
}

type stockReport struct {
	Totals stockNumbers
	Total  int
	Items  []struct {
		ID   int64
		Name string
		stockNumbers
	}
}

type stockGroup struct {
	Items              int
	Value, UnknownCost *int64
}

type stockHealth struct {
	Groups map[string]stockGroup
	Total  int
	Items  []struct {
		ID, Available, OnHand, Sold int64
		DaysLeft, Value             *int64
		LastSoldAt                  *time.Time
	}
}

// checkStockReports compares the reports about stock in the demo shop with the
// stock as it is, with each other and with the overview.
func checkStockReports(t *testing.T, app *testApp, b *browser) {
	t.Helper()
	today := time.Now()
	date := func(days int) string { return today.AddDate(0, 0, days).Format(time.DateOnly) }
	for _, filter := range []string{"", "&locationId=1", "&categoryId=1", "&q=ao"} {
		var closing int64
		for i, period := range []string{"from=" + date(-300) + "&to=" + date(-41), "from=" + date(-40) + "&to=" + date(-8), "from=" + date(-7)} {
			var items, locations stockReport
			b.want(200, "GET", "/v1/reports/stock/export?"+period+filter, "").decode(t, &items)
			b.want(200, "GET", "/v1/reports/stock/export?by=location&"+period+filter, "").decode(t, &locations)
			for _, r := range []stockReport{items, locations} {
				var sum stockNumbers
				for _, row := range append(r.Items[:len(r.Items):len(r.Items)], struct {
					ID   int64
					Name string
					stockNumbers
				}{0, "total", r.Totals}) {
					n := row.stockNumbers
					if n.Opening+n.In-n.Out != n.Closing || n.Received+n.Returned-n.Shipped+n.Transferred+n.Adjusted != n.In-n.Out {
						t.Errorf("stock %s%s: %s has %+v", period, filter, row.Name, n)
					}
					if row.Name != "total" {
						sum.Opening, sum.In, sum.Out, sum.Closing = sum.Opening+n.Opening, sum.In+n.In, sum.Out+n.Out, sum.Closing+n.Closing
					}
				}
				if n := r.Totals; sum != (stockNumbers{Opening: n.Opening, In: n.In, Out: n.Out, Closing: n.Closing}) || len(r.Items) == 0 || *n.Value <= 0 && i > 0 {
					t.Errorf("stock %s%s: the rows add up to %+v, not %+v", period, filter, sum, n)
				}
			}
			if i > 0 && items.Totals.Opening != closing {
				t.Errorf("stock %s%s: starts with %d after %d", period, filter, items.Totals.Opening, closing)
			}
			closing = items.Totals.Closing
		}
		var now stockHealth
		b.want(200, "GET", "/v1/reports/stock-health/export?group=all"+filter, "").decode(t, &now)
		var onHand int64
		for _, item := range now.Items {
			onHand += item.OnHand
		}
		// The first report has the archived products as well.
		var archived int64
		if filter == "" {
			if err := app.pool.QueryRow(t.Context(), `SELECT coalesce(sum(l.on_hand), 0) FROM stock_level l JOIN inventory_item i ON i.id = l.inventory_item_id
				JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id WHERE i.tracked AND p.status = 'archived'`).Scan(&archived); err != nil {
				t.Fatal(err)
			}
		}
		if onHand+archived != closing || onHand == 0 {
			t.Errorf("stock %s: %d now, the report ends with %d", filter, onHand, closing)
		}
	}

	var todo struct {
		Stock struct {
			Low, Idle int
			IdleValue int64
		}
	}
	b.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
	for group, count := range map[string]int{"low": todo.Stock.Low, "idle": todo.Stock.Idle} {
		var r stockHealth
		b.want(200, "GET", "/v1/reports/stock-health/export?group="+group, "").decode(t, &r)
		if r.Total != count || r.Groups[group].Items != count || len(r.Items) != count || count == 0 {
			t.Errorf("%s: %d items, %+v, the overview says %d", group, r.Total, r.Groups, count)
		}
		if group == "idle" && *r.Groups[group].Value != todo.Stock.IdleValue {
			t.Errorf("idle: %+v, the overview says %d", r.Groups[group], todo.Stock.IdleValue)
		}
		for _, item := range r.Items {
			if group == "low" && (item.DaysLeft == nil || *item.DaysLeft >= 14) || group == "idle" && item.LastSoldAt != nil && today.Sub(*item.LastSoldAt) < 60*24*time.Hour {
				t.Errorf("%s: %+v", group, item)
			}
		}
	}
	for path, sorts := range map[string][]string{
		"stock":        {"name", "sku", "opening", "in", "out", "closing", "received", "returned", "shipped", "transferred", "adjusted", "value"},
		"stock-health": {"name", "sku", "available", "incoming", "onHand", "sold", "daysLeft", "lastSoldAt", "value"},
	} {
		for _, sort := range sorts {
			b.want(200, "GET", "/v1/reports/"+path+"?pageSize=10&page=2&dir=desc&sort="+sort, "")
		}
	}
}

func TestStockReport(t *testing.T) {
	app := newTestApp(t)
	b, p, first := openShopIn(t, app)
	item := p.Variants[0].InventoryItemID
	var second ref
	b.want(201, "POST", "/v1/locations", `{"name":"Second","priority":2}`).decode(t, &second)
	// The ten that came in are from last month.
	if _, err := app.pool.Exec(t.Context(), `UPDATE stock_movement SET created_at = created_at - interval '20 days'`); err != nil {
		t.Fatal(err)
	}
	change := func(path string, delta int, reason string) {
		t.Helper()
		b.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/%s", item, path), fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":%d,"reason":"%s"}`, uuid.New(), first.ID, delta, reason))
	}
	change("set-aside", 1, "quality_check")
	change("adjustments", -1, "damaged")
	change("adjustments", 3, "correction")
	transfer := func(from string, quantity, received int) {
		t.Helper()
		var tr struct {
			ID    int64
			Lines []struct{ ID int64 }
		}
		b.want(201, "POST", "/v1/transfers", fmt.Sprintf(`{"key":"%s","fromLocationId":%s,"toLocationId":%d,"reference":"","expectedOn":null,"items":[{"inventoryItemId":%d,"quantity":%d}]}`,
			uuid.New(), from, second.ID, item, quantity)).decode(t, &tr)
		b.want(200, "POST", fmt.Sprintf("/v1/transfers/%d/receive", tr.ID), fmt.Sprintf(`{"key":"%s","items":[{"lineId":%d,"quantity":%d}]}`, uuid.New(), tr.Lines[0].ID, received))
	}
	transfer(fmt.Sprint(first.ID), 5, 3) // Two are still on their way.
	transfer("null", 20, 20)
	// Two are ordered, and one of them leaves.
	o := place(t, b, draft(p.Variants[0].ID, 2, 1, ""))
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/fulfillments", o.ID), fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":1}]}`,
		uuid.New(), o.FulfillmentOrders[0].ID, o.FulfillmentOrders[0].Lines[0].ID))

	for query, want := range map[string]stockNumbers{
		"range=7d": {Opening: 10, In: 26, Out: 7, Closing: 29, Received: 20, Shipped: 1, Transferred: -2, Adjusted: 2},
		fmt.Sprintf("range=7d&locationId=%d", first.ID):  {Opening: 10, In: 3, Out: 7, Closing: 6, Shipped: 1, Transferred: -5, Adjusted: 2},
		fmt.Sprintf("range=7d&locationId=%d", second.ID): {In: 23, Closing: 23, Received: 20, Transferred: 3},
		"range=30d": {In: 36, Out: 7, Closing: 29, Received: 30, Shipped: 1, Transferred: -2, Adjusted: 2},
		"from=" + time.Now().AddDate(0, 0, -15).Format(time.DateOnly) + "&to=" + time.Now().AddDate(0, 0, -10).Format(time.DateOnly): {Opening: 10, Closing: 10},
	} {
		var r stockReport
		b.want(200, "GET", "/v1/reports/stock?"+query, "").decode(t, &r)
		r.Totals.Value, r.Totals.UnknownCost = nil, nil
		if r.Totals != want || r.Total != 1 || r.Items[0].ID != item {
			t.Errorf("%s: %+v, want %+v", query, r, want)
		}
	}
	var health stockHealth
	b.want(200, "GET", fmt.Sprintf("/v1/reports/stock-health?locationId=%d", first.ID), "").decode(t, &health)
	// The other variant was never in stock.
	if len(health.Items) != 1 || health.Items[0].ID == item || health.Groups["all"].Items != 2 {
		t.Errorf("running low at the first location: %+v", health)
	}
	b.want(200, "GET", fmt.Sprintf("/v1/reports/stock-health?group=all&locationId=%d&sort=sold&dir=desc", first.ID), "").decode(t, &health)
	// Of the six that are there, one is set aside and one is for the customer.
	if i := health.Items[0]; i.ID != item || i.Available != 4 || i.OnHand != 6 || i.Sold != 2 || *i.DaysLeft != 60 || i.LastSoldAt == nil {
		t.Errorf("at the first location: %+v", i)
	}
}

// The value of a period is at what things cost when it ended.
func TestStockReportCosts(t *testing.T) {
	app := newTestApp(t)
	b, p, main := openShopIn(t, app)
	m, l := p.Variants[0].InventoryItemID, p.Variants[1].InventoryItemID
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := app.pool.Exec(t.Context(), sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE stock_movement SET created_at = created_at - interval '20 days'`)
	check := func(when string, daysAgo int, value, unknown int64) {
		t.Helper()
		day := time.Now().AddDate(0, 0, -daysAgo).Format(time.DateOnly)
		for _, by := range []string{"item", "location"} {
			var r stockReport
			b.want(200, "GET", "/v1/reports/stock?by="+by+"&from="+day+"&to="+day, "").decode(t, &r)
			if *r.Totals.Value != value || *r.Totals.UnknownCost != unknown {
				t.Errorf("%s, by %s: worth %d with %d unknown, want %d with %d", when, by, *r.Totals.Value, *r.Totals.UnknownCost, value, unknown)
			}
		}
	}
	exec(`UPDATE inventory_item SET unit_cost = NULL WHERE id = $1`, m)
	exec(`DELETE FROM inventory_cost_change`)
	check("without a cost", 0, 0, 1)

	// Entered late, it's also what the ten cost before.
	exec(`UPDATE inventory_item SET unit_cost = 50000 WHERE id = $1`, m)
	check("entered late", 15, 500_000, 0)
	exec(`UPDATE inventory_item SET unit_cost = 60000 WHERE id = $1`, m)
	exec(`UPDATE inventory_item SET unit_cost = 60000 WHERE id = $1`, m)
	exec(`UPDATE inventory_cost_change SET created_at = created_at - interval '10 days'`)

	// Ten more at 80,000 make it 70,000, and five of what never had a cost.
	var supplier ref
	b.want(201, "POST", "/v1/suppliers", `{"name":"Tân Bình"}`).decode(t, &supplier)
	var o purchaseOrder
	b.want(201, "POST", "/v1/purchase-orders", keyed(fmt.Sprintf(`"supplierId":%d,"toLocationId":%d,"lines":[{"inventoryItemId":%d,"quantity":10,"unitCost":80000,"taxRateBps":0},{"inventoryItemId":%d,"quantity":5,"unitCost":70000,"taxRateBps":0}]`,
		supplier.ID, main.ID, m, l))).decode(t, &o)
	b.want(200, "PATCH", fmt.Sprintf("/v1/purchase-orders/%d", o.ID), `{"place":true}`).decode(t, &o)
	transfer := fmt.Sprintf("/v1/transfers/%d", *o.TransferID)
	var tr arrival
	b.want(200, "GET", transfer, "").decode(t, &tr)
	b.want(200, "POST", transfer+"/receive", keyed(fmt.Sprintf(`"items":[{"lineId":%d,"quantity":10},{"lineId":%d,"quantity":5}]`, tr.Lines[0].ID, tr.Lines[1].ID)))

	check("before the first change", 15, 500_000, 0)
	check("on the day of the change", 10, 600_000, 0)
	check("before the goods came in", 1, 600_000, 0)
	check("today", 0, 20*70_000+5*70_000, 0)
}

func TestStockReportPermissions(t *testing.T) {
	app := newTestApp(t)
	openShopIn(t, app)
	app.staff(t, "reporter", "reports.view").want(403, "GET", "/v1/reports/stock", "")
	app.staff(t, "stocker", "inventory.view").want(403, "GET", "/v1/reports/stock", "")
	b := app.staff(t, "both", "reports.view", "inventory.view")
	for _, path := range []string{"stock", "stock-health"} {
		b.want(403, "GET", "/v1/reports/"+path+"/export", "")
		b.want(403, "GET", "/v1/reports/"+path+"?sort=value", "")
	}
	var flow stockReport
	b.want(200, "GET", "/v1/reports/stock", "").decode(t, &flow)
	var health stockHealth
	b.want(200, "GET", "/v1/reports/stock-health?group=all", "").decode(t, &health)
	if flow.Totals.Value != nil || flow.Items[0].Value != nil || health.Groups["all"].Value != nil || health.Items[0].Value != nil {
		t.Errorf("costs without costs.view: %+v, %+v", flow, health)
	}
}
