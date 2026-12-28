package main

import "testing"

// The time zone in the settings decides which day an order belongs to, from the
// next request on. The order itself stays as it is.
func TestTimezone(t *testing.T) {
	b, visitor, p := openWebsite(t)
	order := placeOrder(t, b, p.Variants[0].ID, 1)
	// 3 in the morning of the 11th in Vietnam, and still the 10th in London.
	if _, err := b.app.pool.Exec(t.Context(), `UPDATE orders SET created_at = '2026-12-10T20:00:00Z' WHERE id = $1`, order.ID); err != nil {
		t.Fatal(err)
	}
	on := func(day string, want int) {
		t.Helper()
		days := "from=" + day + "&to=" + day
		var list struct{ Total int }
		b.want(200, "GET", "/v1/orders?"+days, "").decode(t, &list)
		var sales struct{ Totals struct{ Orders int } }
		b.want(200, "GET", "/v1/reports/sales?by=day&"+days, "").decode(t, &sales)
		if list.Total != want || sales.Totals.Orders != want {
			t.Errorf("%s: %d in the list, %d in the report; want %d", day, list.Total, sales.Totals.Orders, want)
		}
	}
	on("2026-12-10", 0)
	on("2026-12-11", 1)

	b.want(200, "PATCH", "/v1/regional-settings", `{"timezone":"Europe/London","dateFormat":"yyyy-MM-dd","timeFormat":"12h"}`)
	on("2026-12-10", 1)
	on("2026-12-11", 0)

	var shop struct{ Timezone, DateFormat, TimeFormat string }
	visitor.want(200, "GET", "/v1/store/shop", "").decode(t, &shop)
	if shop.Timezone != "Europe/London" || shop.DateFormat != "yyyy-MM-dd" || shop.TimeFormat != "12h" {
		t.Errorf("website: %+v", shop)
	}

	// Names that Go or the database doesn't know would break every report.
	for _, body := range []string{`{"timezone":"Asia/Hanoi"}`, `{"timezone":"Local"}`, `{"timezone":""}`, `{"dateFormat":"d/M/yy"}`, `{"timeFormat":"13h"}`} {
		b.want(422, "PATCH", "/v1/regional-settings", body)
	}
}
