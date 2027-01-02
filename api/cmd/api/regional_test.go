package main

import (
	"fmt"
	"testing"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/country"
)

// The time zone in the settings decides which day an order belongs to, from the
// next request on. The order itself stays as it is.
func TestTimezone(t *testing.T) {
	b, visitor, p := openWebsite(t)
	order := placeOrder(t, b, p.Variants[0].ID, 1)
	// 3 in the morning of the 11th in Vietnam, and still the 10th in London.
	b.app.exec(t, `UPDATE orders SET created_at = '2026-12-10T20:00:00Z' WHERE id = $1`, order.ID)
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

// A shop chooses where it is and what it sells in before its first order.
func TestCountry(t *testing.T) {
	b, visitor, p := openWebsite(t)
	b.app.exec(t, `
		UPDATE inventory_item SET unit_cost = 40000;
		INSERT INTO collection (title, handle) VALUES ('Cheap', 'cheap');
		INSERT INTO collection_condition (collection_id, field, relation, value) SELECT id, 'price', 'lt', '150000' FROM collection;
		INSERT INTO shipping_method (zone_id, name, rate_basis, free_from) SELECT id, 'By amount', 'subtotal', 900000 FROM shipping_zone;
		INSERT INTO shipping_rate SELECT id, v, 20000 FROM shipping_method, unnest(ARRAY[0, 5000, 500000]) v WHERE name = 'By amount'`)
	b.want(201, "POST", "/v1/price-lists", `{"name":"All","adjustmentBps":0,"assignments":[],"prices":[]}`)
	b.want(201, "POST", "/v1/discounts", `{"title":"Less","method":"code","codes":["LESS"],"kind":"amount_off_order","valueType":"fixed","value":10000,"startsAt":"2026-01-01T00:00:00Z","minSubtotal":50000}`)
	b.want(201, "POST", "/v1/discounts", `{"title":"Tenth","method":"code","codes":["TENTH"],"kind":"amount_off_order","valueType":"percentage","value":1000,"maxDiscount":30000,"startsAt":"2026-01-01T00:00:00Z"}`)

	var countries []struct{ Code, Currency, Timezone, DateFormat, TimeFormat string }
	b.want(200, "GET", "/v1/countries", "").decode(t, &countries)
	if countries[0].Code != "VN" || countries[1].Code != "SG" || countries[1].Currency != "SGD" || countries[0].TimeFormat != "24h" || countries[1].TimeFormat != "12h" {
		t.Errorf("countries: %+v", countries[:2])
	}
	for _, body := range []string{`{"country":"XX"}`, `{"country":null}`, `{"currency":"XXX"}`, `{"currency":"SGD","country":"XX"}`} {
		b.want(422, "PATCH", "/v1/regional-settings", body)
	}

	type settings struct {
		Country, Currency, Locale string
		CurrencyDigits            int
		CurrencyFixed             bool
	}
	var now settings
	b.want(200, "PATCH", "/v1/regional-settings", `{"country":"SG","currency":"SGD","timezone":"Asia/Singapore"}`).decode(t, &now)
	if now != (settings{"SG", "SGD", "en-SG", 2, false}) {
		t.Errorf("settings: %+v", now)
	}
	var shop settings
	visitor.want(200, "GET", "/v1/store/shop", "").decode(t, &shop)
	if shop != now {
		t.Errorf("website: %+v", shop)
	}
	// The same numbers as before, with cents.
	for what, sql := range map[string]string{
		"100000.00": `SELECT min(price) FROM product_variant`,
		"40000.00":  `SELECT min(unit_cost) FROM inventory_item`,
		"150000.00": `SELECT value::bigint FROM collection_condition`,
		"10000.00":  `SELECT value FROM discount WHERE title = 'Less'`,
		"50000.00":  `SELECT min_subtotal FROM discount WHERE title = 'Less'`,
		"10.00":     `SELECT value FROM discount WHERE title = 'Tenth'`,
		"30000.00":  `SELECT max_discount FROM discount WHERE title = 'Tenth'`,
		"900000.00": `SELECT free_from FROM shipping_method WHERE name = 'By amount'`,
		"505000.00": `SELECT sum(from_value) FROM shipping_rate`,
	} {
		cents := get[int64](t, b.app, sql)
		if got := fmt.Sprintf("%d.%02d", cents/100, cents%100); got != what {
			t.Errorf("%s: %s, want %s", sql, got, what)
		}
	}
	// The log still says what people typed then.
	var log struct {
		Items []struct {
			Currency       string
			CurrencyDigits int
		}
	}
	b.want(200, "PATCH", "/v1/return-settings", `{"days":14}`)
	b.want(200, "GET", "/v1/activity?dir=desc", "").decode(t, &log)
	if len(log.Items) < 5 {
		t.Errorf("only %d entries", len(log.Items))
	}
	for i, e := range log.Items {
		// The last two are the new currency and what came after it.
		if code := map[bool]string{true: "SGD", false: "VND"}[i < 2]; e.Currency != code || e.CurrencyDigits != country.Digits(code) {
			t.Errorf("entry %d from the last is in %+v, want %s", i, e, code)
		}
	}
	if noted := get[int](t, b.app, `SELECT count(*) FROM inventory_cost_change`); noted != 0 {
		t.Errorf("%d changes of cost", noted)
	}

	b.want(201, "POST", "/v1/shipping-zones", `{"name":"SG","regions":[{"country":"SG","city":"*"}],
		"methods":[{"name":"Local","active":true,"rateBasis":"flat","freeFrom":null,"minDays":1,"maxDays":1,"rates":[{"fromValue":0,"price":400}]}]}`)
	var cart struct {
		Shipping []struct {
			Name  string
			Price int64
		}
	}
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, p.Variants[0].ID)).decode(t, &cart)
	if len(cart.Shipping) != 1 || cart.Shipping[0].Name != "Local" || cart.Shipping[0].Price != 400 {
		t.Errorf("delivery in Singapore: %+v", cart.Shipping)
	}
	// Without cents two steps for the price of delivery would become one.
	b.app.exec(t, `INSERT INTO shipping_rate SELECT id, v, 0 FROM shipping_method, unnest(ARRAY[60000020, 60000040]) v WHERE name = 'By amount'`)
	b.says(422, "PATCH", "/v1/regional-settings", `{"currency":"JPY"}`, "hai mức chỉ khác nhau phần lẻ")
	b.app.exec(t, `DELETE FROM shipping_rate WHERE from_value = 60000040`)
	// Nothing is sold yet, so the shop can still think better of it, and end up in Singapore again. The cart goes along.
	for _, c := range append(countries, countries[1]) {
		b.want(200, "PATCH", "/v1/regional-settings", fmt.Sprintf(`{"country":%q,"currency":%q,"timezone":%q,"dateFormat":%q}`, c.Code, c.Currency, c.Timezone, c.DateFormat))
	}

	_, placed := buyFor(t, visitor, p.Variants[0].ID, 1, `{"name":"Tan Ah Kow","phone":"8123 4567","address1":"1 Raffles Place","postcode":"048616","note":""}`, "bank_transfer")
	var order struct {
		ID, Total       int64
		Currency        string
		ShippingAddress struct{ Country string }
	}
	var list struct{ Items []struct{ ID int64 } }
	b.want(200, "GET", "/v1/orders", "").decode(t, &list)
	path := fmt.Sprintf("/v1/orders/%d", list.Items[0].ID)
	b.want(200, "GET", path, "").decode(t, &order)
	if order.Currency != "SGD" || order.ShippingAddress.Country != "SG" || order.Total != placed.Total || order.Total != 11_000_400 {
		t.Errorf("order: %+v, on the website %d", order, placed.Total)
	}
	b.says(422, "POST", path+"/payments", fmt.Sprintf(`{"key":"%s","amount":99999999,"gateway":"cash"}`, uuid.New()), "Khách chỉ còn nợ $110,004.00.")

	// From the first order on another currency would change what customers paid.
	b.want(200, "GET", "/v1/regional-settings", "").decode(t, &now)
	if !now.CurrencyFixed {
		t.Error("the currency can still change")
	}
	b.want(422, "PATCH", "/v1/regional-settings", `{"currency":"USD"}`)
	b.want(200, "PATCH", "/v1/regional-settings", `{"country":"MY","currency":"SGD"}`)
}
