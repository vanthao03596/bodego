package main

import (
	"fmt"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"testing"
	"uuid"
)

type batchBody struct {
	Results []struct {
		OrderID int64
		Error   *string
	}
}

func TestBatches(t *testing.T) {
	b, p, _ := openShop(t)
	first, second := placeOrder(t, b, p.Variants[0].ID, 2), placeOrder(t, b, p.Variants[0].ID, 1)
	cancelled := placeOrder(t, b, p.Variants[0].ID, 1)
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/cancel", cancelled.ID), `{"reason":"customer","restock":true}`)

	get := func(id int64) (o orderDetail) {
		b.want(200, "GET", fmt.Sprintf("/v1/orders/%d", id), "").decode(t, &o)
		return o
	}
	// send returns the messages of the orders that were refused.
	send := func(path, body string) map[int64]string {
		t.Helper()
		var out batchBody
		b.want(200, "POST", "/v1/orders/batch"+path, body).decode(t, &out)
		refused := map[int64]string{}
		for _, r := range out.Results {
			if r.Error != nil {
				refused[r.OrderID] = *r.Error
			}
		}
		return refused
	}

	var found struct{ Total int }
	for q, total := range map[string]int{"0901 234 567": 3, "0901234567": 3, "+84901234567": 3, "0901234568": 0, "0": 3} {
		b.want(200, "GET", "/v1/orders?q="+url.QueryEscape(q), "").decode(t, &found)
		if found.Total != total {
			t.Errorf("%q finds %d orders", q, found.Total)
		}
	}

	shipments := fmt.Sprintf(`{"key":"%s","carrier":"GHN","items":[{"orderId":%d,"trackingNumber":"G1"},{"orderId":%d},{"orderId":%d},{"orderId":999}]}`,
		uuid.New(), cancelled.ID, first.ID, second.ID)
	shipments = strings.Replace(shipments, fmt.Sprintf(`{"orderId":%d}`, first.ID), fmt.Sprintf(`{"orderId":%d,"trackingNumber":"G2"}`, first.ID), 1)
	for range 2 { // Sending it again changes nothing and says the same.
		refused := send("/shipments", shipments)
		if len(refused) != 2 || refused[cancelled.ID] == "" || refused[999] == "" {
			t.Errorf("refused = %v", refused)
		}
		o := get(first.ID)
		if o.FulfillmentStatus != "fulfilled" || len(o.Fulfillments) != 1 || o.Fulfillments[0].TrackingNumber != "G2" {
			t.Errorf("after shipping: %+v", o)
		}
	}
	again := send("/shipments", fmt.Sprintf(`{"key":"%s","items":[{"orderId":%d}]}`, uuid.New(), second.ID))
	if !strings.Contains(again[second.ID], "Không còn gì để giao") {
		t.Errorf("another batch: %v", again)
	}

	payments := fmt.Sprintf(`{"key":"%s","gateway":"cod","items":[{"orderId":%d,"amount":%d},{"orderId":%d,"amount":%d}]}`,
		uuid.New(), first.ID, first.Total, second.ID, second.Total+1)
	for range 2 {
		refused := send("/payments", payments)
		if len(refused) != 1 || !strings.Contains(refused[second.ID], "còn nợ") {
			t.Errorf("refused = %v", refused)
		}
	}
	if o := get(first.ID); o.Paid != first.Total || o.FinancialStatus != "paid" {
		t.Errorf("after paying: %+v", o)
	}

	if refused := send("/deliveries", fmt.Sprintf(`{"orderIds":[%d,%d]}`, first.ID, second.ID)); len(refused) != 0 {
		t.Errorf("refused = %v", refused)
	}
	if o := get(first.ID); o.DeliveryStatus != "delivered" || o.Fulfillments[0].DeliveryStatus != "delivered" {
		t.Errorf("after delivering: %+v", o)
	}
	if refused := send("/archive", fmt.Sprintf(`{"orderIds":[%d,%d]}`, first.ID, second.ID)); len(refused) != 0 {
		t.Errorf("refused = %v", refused)
	}
	var list struct{ Total int }
	b.want(200, "GET", "/v1/orders?state=archived", "").decode(t, &list)
	if list.Total != 2 {
		t.Errorf("%d orders are archived", list.Total)
	}
	b.want(422, "POST", "/v1/orders/batch/archive", `{"orderIds":[]}`)
}

// Reading several orders shows each person exactly what reading them one by one does.
func TestReadSeveralOrders(t *testing.T) {
	app := newTestApp(t)
	b, p, _ := openShopIn(t, app)
	first, second, last := placeOrder(t, b, p.Variants[0].ID, 2), placeOrder(t, b, p.Variants[0].ID, 1), placeOrder(t, b, p.Variants[0].ID, 1)
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/cancel", last.ID), `{"reason":"customer","restock":true}`)
	if _, err := app.pool.Exec(t.Context(), `UPDATE order_line SET unit_cost = 40, properties = '{"Gọi": "0901234567"}'`); err != nil {
		t.Fatal(err)
	}
	path, lot := fmt.Sprintf("/v1/orders/%d", first.ID), first.FulfillmentOrders[0]
	b.want(200, "POST", path+"/payments", fmt.Sprintf(`{"key":"%s","amount":1000,"gateway":"cash"}`, uuid.New()))
	b.want(200, "POST", path+"/fulfillments", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":2}],"carrier":"GHN","trackingNumber":"G1"}`,
		uuid.New(), lot.ID, lot.Lines[0].ID)).decode(t, &first)
	b.want(200, "POST", path+"/returns", fmt.Sprintf(`{"key":"%s","items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"too_small","note":"0901234567"}],"shippingFee":0}`,
		uuid.New(), first.Fulfillments[0].ID, lot.Lines[0].ID))

	several := func(ids ...int64) string {
		q := url.Values{}
		for _, id := range ids {
			q.Add("ids", fmt.Sprint(id))
		}
		return "/v1/orders/details?" + q.Encode()
	}
	asked := []int64{last.ID, first.ID, second.ID}
	for _, who := range []struct {
		name            string
		b               *browser
		contacts, costs bool
	}{
		{"admin", b, true, true},
		{"no costs", app.staff(t, "a", "orders.view", "contacts.view"), true, false},
		{"no contacts", app.staff(t, "b", "orders.view", "costs.view"), false, true},
		{"neither", app.staff(t, "c", "orders.view"), false, false},
	} {
		res := who.b.want(200, "GET", several(asked...), "")
		var got struct{ Items []map[string]any }
		res.decode(t, &got)
		if len(got.Items) != len(asked) {
			t.Fatalf("%s: %d orders", who.name, len(got.Items))
		}
		for i, id := range asked {
			var one map[string]any
			who.b.want(200, "GET", fmt.Sprintf("/v1/orders/%d", id), "").decode(t, &one)
			delete(one, "$schema")
			if !reflect.DeepEqual(got.Items[i], one) {
				t.Errorf("%s, order %d:\n%v\nalone:\n%v", who.name, id, got.Items[i], one)
			}
			if seen := one["profit"] != nil; seen != who.costs {
				t.Errorf("%s: sees the profit: %t", who.name, seen)
			}
		}
		if seen := strings.Contains(res.body, "901234567"); seen != who.contacts {
			t.Errorf("%s: sees the phone number: %t", who.name, seen)
		}
	}

	b.want(404, "GET", several(first.ID, 999), "")
	b.want(200, "GET", several(slices.Repeat(asked[:1], 25)...), "")
	b.want(422, "GET", several(slices.Repeat(asked[:1], 26)...), "")
	b.want(422, "GET", "/v1/orders/details", "")
	app.staff(t, "d", "products.view").want(403, "GET", several(first.ID), "")
}
