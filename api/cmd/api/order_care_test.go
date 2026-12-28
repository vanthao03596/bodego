package main

import (
	"fmt"
	"strings"
	"testing"
	"uuid"
)

// A parcel needs a street and a city, however the order is entered or changed.
func TestDeliveryNeedsAFullAddress(t *testing.T) {
	b, p, _ := openShop(t)
	var q quoteBody
	path := "/v1/draft-orders/" + uuid.New().String()
	full := draft(p.Variants[0].ID, 1, 1, "")
	for _, missing := range []string{`"address1":"1 X",`, `"city":"HN",`} {
		b.want(200, "PUT", path, strings.Replace(full, missing, "", 1)).decode(t, &q)
		res := b.want(422, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total))
		if !strings.Contains(res.body, "Nhập đủ địa chỉ") {
			t.Error(res.body)
		}
	}
	b.want(422, "PUT", path, strings.Replace(full, `"city":"HN"`, `"city":"HN","phone":"abcxyz"`, 1))

	o := placeOrder(t, b, p.Variants[0].ID, 1)
	order := fmt.Sprintf("/v1/orders/%d", o.ID)
	for _, address := range []string{`{"address1":"2 Y"}`, `{"city":"HN"}`, `{"address1":" ","city":"HN"}`, `{"address1":"2 Y","city":"HN","phone":"abcxyz"}`} {
		b.want(422, "PATCH", order, `{"shippingAddress":`+address+`}`)
	}
	b.want(200, "PATCH", order, `{"shippingAddress":{"address1":"2 Y","city":"HN","phone":"0901 234 567"}}`)
}

// Archived, an order is on no list of things to do.
func TestArchivingWaitsForShipping(t *testing.T) {
	b, p, _ := openShop(t)
	archive := func(status int, id int64, archived bool) {
		t.Helper()
		b.want(status, "POST", fmt.Sprintf("/v1/orders/%d/archive", id), fmt.Sprintf(`{"archived":%t}`, archived))
	}
	o := placeOrder(t, b, p.Variants[0].ID, 2)
	archive(409, o.ID, true)
	archive(200, o.ID, false)
	archive(404, 999, true)
	var out batchBody
	b.want(200, "POST", "/v1/orders/batch/archive", fmt.Sprintf(`{"orderIds":[%d]}`, o.ID)).decode(t, &out)
	if out.Results[0].Error == nil || !strings.Contains(*out.Results[0].Error, "chưa giao") {
		t.Errorf("archived in a batch: %+v", out)
	}

	path, lot := fmt.Sprintf("/v1/orders/%d", o.ID), o.FulfillmentOrders[0]
	ship := func(quantity int) string {
		return fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":%d}]}`, uuid.New(), lot.ID, lot.Lines[0].ID, quantity)
	}
	b.want(200, "POST", path+"/fulfillments", ship(1))
	archive(409, o.ID, true)
	b.want(200, "POST", path+"/fulfillments", ship(1))
	archive(200, o.ID, true)
	archive(200, o.ID, true)
	archive(200, o.ID, false)

	cancelled := placeOrder(t, b, p.Variants[0].ID, 1)
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/cancel", cancelled.ID), `{"reason":"customer","restock":true}`)
	archive(200, cancelled.ID, true)

	emptied := placeOrder(t, b, p.Variants[0].ID, 1)
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/removals", emptied.ID), fmt.Sprintf(`{"key":"%s","items":[{"fulfillmentOrderLineId":%d,"quantity":1}],"restock":true,"reason":"customer"}`,
		uuid.New(), emptied.FulfillmentOrders[0].Lines[0].ID))
	archive(200, emptied.ID, true)
}

// The page can't show such a total, so a draft with one would break the whole list.
func TestDraftWithATotalThatIsTooLarge(t *testing.T) {
	b, p, _ := openShop(t)
	id := uuid.New().String()
	path, product := "/v1/draft-orders/"+id, fmt.Sprintf("/v1/products/%d", p.ID)
	price := func(price int64) {
		b.want(200, "PATCH", product, fmt.Sprintf(`{"options":[{"name":"Size","values":["M","L"]}],"variants":[
			{"id":%d,"optionValues":["M"],"price":%d,"tracked":false,"oversell":false,"requiresShipping":true,"taxable":true},{"id":%d,"optionValues":["L"],"price":1,"tracked":true,"oversell":false,"requiresShipping":true,"taxable":true}]}`, p.Variants[0].ID, price, p.Variants[1].ID))
	}
	price(200_000_000_000)
	b.want(200, "PUT", path, draft(p.Variants[0].ID, 5000, 1, ""))
	res := b.want(422, "PUT", path, draft(p.Variants[0].ID, 100_000, 1, ""))
	if !strings.Contains(res.body, `"location":"body.lines"`) {
		t.Error(res.body)
	}
	// What was saved before is still there.
	var saved struct{ Lines []struct{ Quantity int64 } }
	b.want(200, "GET", path, "").decode(t, &saved)
	if len(saved.Lines) != 1 || saved.Lines[0].Quantity != 5000 {
		t.Errorf("saved: %+v", saved)
	}

	price(900_000_000_000_000)
	b.want(422, "PUT", path, draft(p.Variants[0].ID, 100_000, 1, ""))
	var list struct {
		Items []struct{ Subtotal int64 }
	}
	b.want(200, "GET", "/v1/draft-orders", "").decode(t, &list)
	if len(list.Items) != 1 || list.Items[0].Subtotal != 1_000_000_000_000_000 {
		t.Errorf("listed: %+v", list)
	}
}

// The panel refuses a response without this exact name, and tests that decode into a struct don't
// notice: Go matches field names in any case.
func TestNamesOfFieldsThePanelReads(t *testing.T) {
	b, p, _ := openShop(t)
	path := "/v1/draft-orders/" + uuid.New().String()
	b.want(200, "PUT", path, draft(p.Variants[0].ID, 1, 1, ""))
	o := placeOrder(t, b, p.Variants[0].ID, 1)
	for _, path := range []string{path, fmt.Sprintf("/v1/orders/%d", o.ID)} {
		if res := b.want(200, "GET", path, ""); !strings.Contains(res.body, `"customerName":`) {
			t.Errorf("%s has no customerName: %s", path, res.body)
		}
	}
}
