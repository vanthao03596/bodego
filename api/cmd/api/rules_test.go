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
		var price int64
		if err := b.app.pool.QueryRow(t.Context(), `SELECT unit_price FROM order_line WHERE order_id = $1 ORDER BY id DESC LIMIT 1`, o.ID).Scan(&price); err != nil {
			t.Fatal(err)
		}
		return price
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
	ship := func(o orderDetail, quantity int64) {
		t.Helper()
		b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/fulfillments", o.ID), fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":%d}]}`,
			uuid.New(), o.FulfillmentOrders[0].ID, o.FulfillmentOrders[0].Lines[0].ID, quantity))
	}

	// Shipped while it's off: nothing stays reserved.
	o := place(t, b, draft(variant, 2, 1, ""))
	stock(t, b, item, location.ID, [4]int64{8, 2, 0, 0})
	track(false)
	ship(o, 2)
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
	ship(shipped, 3)
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/cancel", cancelled.ID), `{"reason":"customer","restock":true}`)
	stock(t, b, item, location.ID, [4]int64{5, 0, 0, 0})
}
