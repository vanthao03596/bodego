package main

import (
	"fmt"
	"strings"
	"testing"
	"uuid"
)

func TestDelivery(t *testing.T) {
	b, p, location := openShop(t)
	item := p.Variants[0].InventoryItemID
	o := placeOrder(t, b, p.Variants[0].ID, 2)
	path := fmt.Sprintf("/v1/orders/%d", o.ID)
	b.ship(&o, 2)
	if o.DeliveryStatus != "in_transit" {
		t.Errorf("after shipping: %+v", o)
	}
	parcel := fmt.Sprintf("%s/fulfillments/%d/delivery", path, o.Fulfillments[0].ID)
	say := func(status string) {
		t.Helper()
		o = orderDetail{}
		b.want(200, "POST", parcel, fmt.Sprintf(`{"status":"%s"}`, status)).decode(t, &o)
		if o.DeliveryStatus != status || o.Fulfillments[0].DeliveryStatus != status {
			t.Errorf("%s: %+v", status, o)
		}
	}
	found := func(delivery string) int {
		t.Helper()
		var list struct{ Total int }
		b.want(200, "GET", "/v1/orders?delivery="+delivery, "").decode(t, &list)
		return list.Total
	}
	if found("in_transit") != 1 || found("delivered") != 0 {
		t.Error("the filter doesn't find the parcel that is on its way")
	}
	reported := func(fulfillment, delivery string) {
		t.Helper()
		var report struct {
			Items []struct{ FulfillmentStatus, DeliveryStatus string }
		}
		b.want(200, "GET", "/v1/reports/unpaid", "").decode(t, &report)
		if len(report.Items) != 1 || report.Items[0].FulfillmentStatus != fulfillment || report.Items[0].DeliveryStatus != delivery {
			t.Errorf("the report of unpaid orders: %+v, not %s and %s", report, fulfillment, delivery)
		}
	}
	reported("fulfilled", "in_transit")

	say("delivered")
	say("refused")
	say("refused") // A double click opens one return.
	reported("fulfilled", "refused")
	if len(o.Returns) != 1 || o.Returns[0].Status != "open" || o.Returns[0].Lines[0].Quantity != 2 {
		t.Fatalf("after refusing: %+v", o.Returns)
	}
	say("in_transit") // It was a mistake.
	if o.Returns[0].Status != "cancelled" || o.ReturnStatus != "no_return" {
		t.Errorf("after taking it back: %+v", o)
	}

	say("refused")
	back := o.Returns[1]
	receive := func(quantity int) {
		t.Helper()
		b.want(200, "POST", fmt.Sprintf("%s/returns/%d/receipts", path, back.ID), fmt.Sprintf(`{"key":"%s","locationId":%d,"items":[{"returnLineId":%d,"quantity":%d,"restock":true}]}`,
			uuid.New(), location.ID, back.Lines[0].ID, quantity)).decode(t, &o)
	}
	receive(1)
	if o.Balance != -140_000 { // One is still missing: 100,000 + 10% + 30,000.
		t.Errorf("after the first is back: %+v", o)
	}
	b.want(409, "POST", parcel, `{"status":"delivered"}`)
	receive(1)
	if o.Balance != 0 || o.FinancialStatus != "voided" || o.ReturnStatus != "returned" {
		t.Errorf("the customer still owes the shipping: %+v", o)
	}
	stock(t, b, item, location.ID, [4]int64{10, 0, 0, 0})

	b.want(422, "POST", parcel, `{"status":"lost"}`)
	b.want(404, "POST", fmt.Sprintf("/v1/orders/%d/fulfillments/%d/delivery", o.ID+1, o.Fulfillments[0].ID), `{"status":"delivered"}`)
}

// Whoever paid gets the products' price back; the shop decides about the shipping.
func TestRefusingAPaidParcel(t *testing.T) {
	b, p, location := openShop(t)
	o := placeOrder(t, b, p.Variants[0].ID, 1)
	path := fmt.Sprintf("/v1/orders/%d", o.ID)
	b.want(200, "POST", path+"/payments", fmt.Sprintf(`{"key":"%s","amount":140000,"gateway":"cash"}`, uuid.New()))
	b.want(200, "POST", "/v1/orders/batch/shipments", fmt.Sprintf(`{"key":"%s","items":[{"orderId":%d}]}`, uuid.New(), o.ID))
	b.want(200, "GET", path, "").decode(t, &o)
	b.want(200, "POST", fmt.Sprintf("%s/fulfillments/%d/delivery", path, o.Fulfillments[0].ID), `{"status":"refused"}`).decode(t, &o)
	b.want(200, "POST", fmt.Sprintf("%s/returns/%d/receipts", path, o.Returns[0].ID), fmt.Sprintf(`{"key":"%s","locationId":%d,"items":[{"returnLineId":%d,"quantity":1,"restock":true}]}`,
		uuid.New(), location.ID, o.Returns[0].Lines[0].ID)).decode(t, &o)
	if o.Balance != 110_000 {
		t.Errorf("the shop owes %d", o.Balance)
	}
}

// The list says how the customer chose to pay, whatever they paid with.
func TestOrdersByWayToPay(t *testing.T) {
	b, p, location := openShop(t)
	transfer := place(t, b, strings.Replace(draft(p.Variants[0].ID, 1, location.ID, ""), `"cod"`, `"bank_transfer"`, 1))
	place(t, b, draft(p.Variants[0].ID, 1, location.ID, ""))
	found := func() {
		t.Helper()
		for gateway, want := range map[string]int{"": 2, "bank_transfer": 1, "cod": 1, "card": 0} {
			var list struct {
				Total int
				Items []struct {
					ID      int64
					Gateway string
				}
			}
			b.want(200, "GET", "/v1/orders?gateway="+gateway, "").decode(t, &list)
			if list.Total != want || gateway != "" && want > 0 && (list.Items[0].Gateway != gateway || (list.Items[0].ID == transfer.ID) != (gateway == "bank_transfer")) {
				t.Errorf("gateway=%s: %+v", gateway, list)
			}
		}
	}
	found()
	b.act(&transfer, "/payments", `{"key":"%s","amount":%d,"gateway":"cash"}`, uuid.New(), transfer.Total)
	found()
}
