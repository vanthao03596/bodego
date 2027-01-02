package main

import (
	"fmt"
	"strings"
	"testing"
	"uuid"
)

func TestLimitSetLaterCountsEarlierUses(t *testing.T) {
	b, p, _ := openShop(t)
	var d ref
	b.want(201, "POST", "/v1/discounts", `{"title":"Ten","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,
		"getsAll":true,"codes":["TEN"],"startsAt":"2020-01-01T00:00:00Z"}`).decode(t, &d)
	order := draft(p.Variants[0].ID, 1, 1, `"TEN"`)
	discount := func() int64 {
		t.Helper()
		var q quoteBody
		b.want(200, "PUT", "/v1/draft-orders/"+uuid.New().String(), order).decode(t, &q)
		return q.DiscountTotal
	}
	place(t, b, order)
	place(t, b, order)
	path := fmt.Sprintf("/v1/discounts/%d", d.ID)
	b.want(200, "PATCH", path, `{"usageLimit":3}`)
	if discount() != 10_000 {
		t.Error("two of three uses are gone, the third is refused")
	}
	place(t, b, order)
	if discount() != 0 {
		t.Error("a fourth use of a code limited to three")
	}

	// Uses while there's no limit count as well once there is one again.
	b.want(200, "PATCH", path, `{"usageLimit":null}`)
	place(t, b, order)
	b.want(200, "PATCH", path, `{"usageLimit":4}`)
	if discount() != 0 {
		t.Error("a fifth use of a code limited to four")
	}
	b.want(200, "PATCH", path, `{"usageLimit":5}`)
	if discount() != 10_000 {
		t.Error("the fifth of five uses is refused")
	}
}

func TestPercentageUpToAnAmount(t *testing.T) {
	b, p, _ := openShop(t)
	var d struct {
		ID          int64
		MaxDiscount *int64
	}
	b.want(201, "POST", "/v1/discounts", `{"title":"Ten","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,"maxDiscount":15000,
		"getsAll":true,"codes":["TEN"],"startsAt":"2020-01-01T00:00:00Z"}`).decode(t, &d)
	if d.MaxDiscount == nil || *d.MaxDiscount != 15_000 {
		t.Fatalf("saved %+v", d)
	}
	path := fmt.Sprintf("/v1/discounts/%d", d.ID)
	off := func(quantity, want int64) { // Of shirts of 100.000.
		t.Helper()
		id := place(t, b, draft(p.Variants[0].ID, quantity, 1, `"TEN"`)).ID
		if got := get[int64](t, b.app, fmt.Sprintf(`SELECT discount_total FROM orders WHERE id = %d`, id)); got != want {
			t.Errorf("%d for %d, want %d", got, quantity, want)
		}
	}
	off(1, 10_000)
	off(3, 15_000)

	// An amount is a limit already. Free shipping has another one.
	for _, body := range []string{`{"valueType":"fixed"}`, `{"kind":"free_shipping"}`, `{"maxDiscount":0}`} {
		b.want(422, "PATCH", path, body)
	}
	b.want(200, "PATCH", path, `{"maxDiscount":null}`)
	off(3, 30_000)
}

// Whoever cancels, the customer can use the code again.
func TestCancelledOrderGivesItsCodeBack(t *testing.T) {
	b, p, _ := openShop(t)
	var d ref
	b.want(201, "POST", "/v1/discounts", `{"title":"Once","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,
		"getsAll":true,"codes":["ONCE"],"usageLimit":1,"oncePerCustomer":true,"startsAt":"2020-01-01T00:00:00Z"}`).decode(t, &d)
	order := draft(p.Variants[0].ID, 1, 1, `"ONCE"`)
	used := func(want int64) {
		t.Helper()
		var got struct{ UsedCount int64 }
		if b.want(200, "GET", fmt.Sprintf("/v1/discounts/%d", d.ID), "").decode(t, &got); got.UsedCount != want {
			t.Errorf("used %d times, want %d", got.UsedCount, want)
		}
	}
	for range 2 {
		o := place(t, b, order)
		if o.Total != 129_000 {
			t.Fatalf("without the code: %+v", o)
		}
		used(1)
		cancel := fmt.Sprintf("/v1/orders/%d/cancel", o.ID)
		b.want(200, "POST", cancel, `{"reason":"customer","restock":true}`)
		b.do("POST", cancel, `{"reason":"customer","restock":true}`) // Once more changes nothing.
		used(0)
	}
}

func TestAddedItemFollowsThePriceRules(t *testing.T) {
	b, p, _ := openShop(t)
	variant := p.Variants[0].ID
	var wholesale, returning, member ref
	b.want(201, "POST", "/v1/customer-groups", `{"name":"Wholesale"}`).decode(t, &wholesale)
	b.want(201, "POST", "/v1/customer-groups", `{"name":"Returning","minOrders":1}`).decode(t, &returning)
	b.want(201, "POST", "/v1/customers", fmt.Sprintf(`{"email":"w@example.com","groupIds":[%d]}`, wholesale.ID)).decode(t, &member)
	b.want(201, "POST", "/v1/price-lists", fmt.Sprintf(`{"name":"Wholesale","adjustmentBps":0,"assignments":[{"channelId":null,"groupId":%d,"priority":1}],
		"prices":[{"variantId":%d,"minQty":1,"price":90000},{"variantId":%d,"minQty":4,"price":70000}]}`, wholesale.ID, variant, variant))
	b.want(201, "POST", "/v1/price-lists", fmt.Sprintf(`{"name":"Returning","adjustmentBps":-5000,"assignments":[{"channelId":null,"groupId":%d,"priority":2}],"prices":[]}`, returning.ID))

	// orderBy is a new order of someone who was chosen, or who only left an email.
	orderBy := func(customer int64, email string, quantity int64) orderDetail {
		t.Helper()
		body := strings.Replace(draft(variant, quantity, 1, ""), "Buyer@example.com", email, 1)
		body = strings.Replace(body, `"phone":"0901234567",`, "", 1)
		if customer != 0 {
			body = strings.Replace(body, `{`, fmt.Sprintf(`{"customerId":%d,`, customer), 1)
		}
		return place(t, b, body)
	}
	added := func(o orderDetail, quantity int64) int64 {
		t.Helper()
		b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/items", o.ID), fmt.Sprintf(`{"key":"%s","variantId":%d,"quantity":%d}`, uuid.New(), variant, quantity))
		return get[int64](t, b.app, `SELECT unit_price FROM order_line WHERE order_id = $1 ORDER BY id DESC LIMIT 1`, o.ID)
	}
	check := func(what string, got, want int64) {
		t.Helper()
		if got != want {
			t.Errorf("%s: %d, want %d", what, got, want)
		}
	}

	o := orderBy(member.ID, "w@example.com", 2)
	check("third unit", added(o, 1), 90_000)
	check("fourth unit reaches the quantity break", added(o, 1), 70_000)
	// Removed units don't count towards it.
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/removals", o.ID), fmt.Sprintf(`{"key":"%s","items":[{"fulfillmentOrderLineId":%d,"quantity":2}],"restock":true,"reason":"customer"}`,
		uuid.New(), o.FulfillmentOrders[0].Lines[0].ID))
	check("third unit again", added(o, 1), 90_000)

	check("someone who only left an email", added(orderBy(0, "w@example.com", 1), 1), 100_000)

	var first ref
	b.want(201, "POST", "/v1/customers", `{"email":"new@example.com"}`).decode(t, &first)
	check("a first order", added(orderBy(first.ID, "new@example.com", 1), 1), 100_000)
	check("a second order", added(orderBy(first.ID, "new@example.com", 1), 1), 50_000)
}

func TestTrackingTurnedOffAndOnAgain(t *testing.T) {
	b, p, location := openShop(t)
	variant, item := p.Variants[0].ID, p.Variants[0].InventoryItemID
	track := func(on bool) {
		t.Helper()
		b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"options":[{"name":"Size","values":["M"]}],
			"variants":[{"id":%d,"optionValues":["M"],"price":100000,"sku":"TEE-M","tracked":%t,"requiresShipping":true,"taxable":true,"oversell":false,"weightG":200}]}`, variant, on))
	}

	// Shipped while it's off: nothing stays reserved.
	o := place(t, b, draft(variant, 2, 1, ""))
	stock(t, b, item, location.ID, [4]int64{8, 2, 0, 0})
	track(false)
	b.ship(&o, 2)
	track(true)
	stock(t, b, item, location.ID, [4]int64{8, 0, 0, 0})

	// Ordered while it's off: reserved once it's on, so both can be shipped or cancelled.
	track(false)
	shipped, cancelled := place(t, b, draft(variant, 3, 1, "")), place(t, b, draft(variant, 1, 1, ""))
	stock(t, b, item, location.ID, [4]int64{8, 0, 0, 0})
	track(true)
	s := stock(t, b, item, location.ID, [4]int64{4, 4, 0, 0})
	if s.Movements[0].Reason != "tracking_resumed" {
		t.Errorf("newest movement: %+v", s.Movements[0])
	}
	track(true) // Saved again without a change.
	stock(t, b, item, location.ID, [4]int64{4, 4, 0, 0})
	b.ship(&shipped, 3)
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/cancel", cancelled.ID), `{"reason":"customer","restock":true}`)
	stock(t, b, item, location.ID, [4]int64{5, 0, 0, 0})
}

// Transfers and exchanges that are under way while tracking is off still count once it's on again.
func TestUnderWayWhileTrackingIsOff(t *testing.T) {
	b, p, main := openShop(t)
	m, l := p.Variants[0], p.Variants[1]
	track := func(on bool) {
		t.Helper()
		b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"options":[{"name":"Size","values":["M","L"]}],"variants":[
			{"id":%d,"optionValues":["M"],"price":100000,"sku":"TEE-M","tracked":%t,"requiresShipping":true,"taxable":true,"oversell":false,"weightG":200},
			{"id":%d,"optionValues":["L"],"price":120000,"sku":"TEE-L","tracked":%[2]t,"requiresShipping":true,"taxable":true,"oversell":false,"weightG":220}]}`, m.ID, on, l.ID))
	}
	var second ref
	b.want(201, "POST", "/v1/locations", `{"name":"Second","priority":2}`).decode(t, &second)
	send := func(from string, to int64, quantity int) (tr arrival) {
		t.Helper()
		b.want(201, "POST", "/v1/transfers", fmt.Sprintf(`{"key":"%s","fromLocationId":%s,"toLocationId":%d,"items":[{"inventoryItemId":%d,"quantity":%d}]}`,
			uuid.New(), from, to, m.InventoryItemID, quantity)).decode(t, &tr)
		return tr
	}
	received, cancelled := send("null", main.ID, 20), send(fmt.Sprint(main.ID), second.ID, 3)

	b.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", l.InventoryItemID), fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":5,"reason":"received"}`, uuid.New(), main.ID))
	order := func() (o orderDetail) {
		t.Helper()
		o = place(t, b, draft(m.ID, 1, 1, ""))
		b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/fulfillments", o.ID), fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":1}]}`,
			uuid.New(), o.FulfillmentOrders[0].ID, o.FulfillmentOrders[0].Lines[0].ID)).decode(t, &o)
		return o
	}
	exchange := func(o orderDetail) (back string) {
		t.Helper()
		b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/returns", o.ID), fmt.Sprintf(`{"key":"%s","items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"too_small"}],"exchange":[{"variantId":%d,"quantity":1}],"shippingFee":0}`,
			uuid.New(), o.Fulfillments[0].ID, o.FulfillmentOrders[0].Lines[0].ID, l.ID)).decode(t, &o)
		return fmt.Sprintf("/v1/orders/%d/returns/%d", o.ID, o.Returns[0].ID)
	}
	first, other := order(), order()
	before := exchange(first)
	stock(t, b, m.InventoryItemID, main.ID, [4]int64{5, 0, 0, 20})

	track(false)
	b.want(200, "POST", fmt.Sprintf("/v1/transfers/%d/receive", received.ID), fmt.Sprintf(`{"key":"%s","items":[{"lineId":%d,"quantity":20}]}`, uuid.New(), received.Lines[0].ID))
	b.want(200, "POST", fmt.Sprintf("/v1/transfers/%d/cancel", cancelled.ID), "")
	meanwhile := exchange(other)
	track(true)
	stock(t, b, m.InventoryItemID, main.ID, [4]int64{28, 0, 0, 0})
	stock(t, b, m.InventoryItemID, second.ID, [4]int64{0, 0, 0, 0})
	stock(t, b, l.InventoryItemID, main.ID, [4]int64{3, 2, 0, 0})
	b.want(200, "POST", before+"/close", "")
	b.want(200, "POST", meanwhile+"/exchange", `{"items":[]}`)
	stock(t, b, l.InventoryItemID, main.ID, [4]int64{5, 0, 0, 0})
}

func TestSoldBeforeItWasEverInStock(t *testing.T) {
	b, p, main := openShop(t)
	var second ref
	b.want(201, "POST", "/v1/locations", `{"name":"Second","priority":2}`).decode(t, &second)
	add := func(handle string) (variant, item int64) {
		t.Helper()
		var p productDetail
		b.want(201, "POST", "/v1/products", fmt.Sprintf(`{"title":"Pre-order","handle":%q,"status":"active","options":[],"channels":[],
			"variants":[{"optionValues":[],"price":100000,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":true}]}`, handle)).decode(t, &p)
		return p.Variants[0].ID, p.Variants[0].InventoryItemID
	}
	variant, item := add("new")
	path := "/v1/draft-orders/" + uuid.New().String()
	var q quoteBody
	b.want(200, "PUT", path, draft(variant, 2, 1, "")).decode(t, &q)
	if !q.OneLocation {
		t.Error("the draft says it can't be ordered")
	}
	var o orderDetail
	b.want(201, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total)).decode(t, &o)
	stock(t, b, item, main.ID, [4]int64{-2, 2, 0, 0})
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/cancel", o.ID), `{"reason":"customer","restock":true}`)
	stock(t, b, item, main.ID, [4]int64{0, 0, 0, 0})

	// A location that has had it goes before one that hasn't.
	variant, item = add("elsewhere")
	b.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", item), fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":5,"reason":"received"}`, uuid.New(), second.ID))
	place(t, b, draft(variant, 1, 1, ""))
	stock(t, b, item, second.ID, [4]int64{4, 1, 0, 0})

	// What isn't sold without stock still needs it.
	b.want(200, "PUT", "/v1/draft-orders/"+uuid.New().String(), draft(p.Variants[1].ID, 1, 1, "")).decode(t, &q)
	if q.OneLocation {
		t.Error("a product that was never in stock can be ordered")
	}
}

// Two people save the places of two zones at the same moment.
func TestZonesSavedAtOnce(t *testing.T) {
	app := newTestApp(t)
	b := app.login(t, "alice")
	// Makes sure that both are in the middle of it.
	app.exec(t, `CREATE FUNCTION slow() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(0.2); RETURN NULL; END $$`)
	app.exec(t, `CREATE TRIGGER slow AFTER DELETE ON shipping_zone_region FOR EACH STATEMENT EXECUTE FUNCTION slow()`)
	regions := []string{`"regions":[{"country":"VN","city":"*"}]`, `"regions":[{"country":"SG","city":"*"}]`}
	var zones [2]ref
	for i := range zones {
		b.want(201, "POST", "/v1/shipping-zones", fmt.Sprintf(`{"name":"%d",%s,"methods":[]}`, i, regions[i])).decode(t, &zones[i])
	}
	results := make(chan response, 2)
	for i, zone := range zones {
		go func() { results <- b.do("PATCH", fmt.Sprintf("/v1/shipping-zones/%d", zone.ID), "{"+regions[i]+"}") }()
	}
	for range zones {
		if got := <-results; got.status != 200 {
			t.Errorf("%d %s", got.status, got.body)
		}
	}
}

func TestOnePlaceIsInOneZone(t *testing.T) {
	b, _, _ := openShop(t)
	zone := func(name, cities string) string {
		return fmt.Sprintf(`{"name":%q,"regions":[%s],"methods":[]}`, name, cities)
	}
	place := func(city string) string { return fmt.Sprintf(`{"country":"VN","city":%q}`, city) }
	var south, north ref
	b.want(201, "POST", "/v1/shipping-zones", zone("Nam", place("TP.HCM"))).decode(t, &south)
	b.says(422, "POST", "/v1/shipping-zones", zone("Bắc", place("Hà Nội")+","+place("Hồ Chí Minh")), "Hồ Chí Minh đã thuộc khu vực Nam, ghi là TP.HCM.")
	b.want(422, "POST", "/v1/shipping-zones", zone("Bắc", place("TP.HCM")))
	b.want(201, "POST", "/v1/shipping-zones", zone("Bắc", place("Hà Nội"))).decode(t, &north)
	b.want(422, "PATCH", fmt.Sprintf("/v1/shipping-zones/%d", north.ID), `{"regions":[`+place("Sài Gòn")+`]}`)
	// A zone can be saved again, and write its own place another way.
	b.want(200, "PATCH", fmt.Sprintf("/v1/shipping-zones/%d", south.ID), `{"regions":[`+place("Hồ Chí Minh")+`]}`)
}

func TestOncePerCustomerByEmailAndPhone(t *testing.T) {
	b, p, _ := openShop(t)
	b.want(201, "POST", "/v1/discounts", `{"title":"Once","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,
		"getsAll":true,"codes":["ONCE"],"oncePerCustomer":true,"startsAt":"2020-01-01T00:00:00Z"}`)
	order := func(email, phone string) string {
		body := strings.Replace(draft(p.Variants[0].ID, 1, 1, `"ONCE"`), "Buyer@example.com", email, 1)
		return strings.Replace(body, "0901234567", phone, 1)
	}
	place(t, b, order("buyer@example.com", "0901234567"))
	for _, who := range []struct {
		email, phone string
		reason       string
	}{
		{"BUYER@example.com", "", "ALREADY_USED"},
		{"", "+84 901 234 567", "ALREADY_USED"},
		{"other@example.com", "0901234567", "ALREADY_USED"},
		{"other@example.com", "0907654321", ""},
	} {
		var q quoteBody
		b.want(200, "PUT", "/v1/draft-orders/"+uuid.New().String(), order(who.email, who.phone)).decode(t, &q)
		if len(q.Codes) != 1 || q.Codes[0].Reason != who.reason {
			t.Errorf("%q %q: %+v", who.email, who.phone, q.Codes)
		}
	}

	// A customer that staff chose, whatever contact they leave.
	var member ref
	b.want(201, "POST", "/v1/customers", `{"email":"m@example.com"}`).decode(t, &member)
	chosen := func(email, phone string) string {
		return strings.Replace(order(email, phone), `{`, fmt.Sprintf(`{"customerId":%d,`, member.ID), 1)
	}
	place(t, b, chosen("m@example.com", ""))
	var q quoteBody
	b.want(200, "PUT", "/v1/draft-orders/"+uuid.New().String(), chosen("new@example.com", "")).decode(t, &q)
	if q.Codes[0].Reason != "ALREADY_USED" {
		t.Errorf("chosen customer: %+v", q.Codes)
	}

	// Two drafts that were both priced before either was placed.
	first, second := "/v1/draft-orders/"+uuid.New().String(), "/v1/draft-orders/"+uuid.New().String()
	b.want(200, "PUT", first, order("late@example.com", "0911111111")).decode(t, &q)
	b.want(200, "PUT", second, order("", "0911111111"))
	b.want(201, "POST", first+"/place", fmt.Sprintf(`{"total":%d}`, q.Total))
	b.want(409, "POST", second+"/place", fmt.Sprintf(`{"total":%d}`, q.Total))
}
