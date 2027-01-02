package main

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
	"uuid"

	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/email/smtptest"
	"github.com/vanthao03596/bodego/api/internal/order"
	"github.com/vanthao03596/bodego/api/internal/store"
)

// A parcel that staff called shipped by mistake is gone from everything that people read, and the order waits as before.
func TestCancelShipment(t *testing.T) {
	server := smtptest.New(t)
	staff, visitor, p := openWebsite(t, withEmails(server))
	const to = "an@example.com"
	other := placeOrder(t, staff, p.Variants[0].ID, 1)
	page, seen := buy(t, visitor, p.Variants[0].ID, 2, to, "bank_transfer")
	path := fmt.Sprintf("/v1/orders/%d", get[int64](t, staff.app, `SELECT id FROM orders WHERE number = $1`, seen.Number))
	var o orderDetail
	read := func() {
		t.Helper()
		o = orderDetail{}
		staff.want(200, "GET", path, "").decode(t, &o)
	}
	// What the website, the lists and the reports say about it.
	state := func() string {
		t.Helper()
		var shown storeOrder
		visitor.want(200, "GET", page, "").decode(t, &shown)
		var todo struct {
			Orders struct{ Unfulfilled, InTransit, Unpaid, UnpaidAmount int64 }
		}
		staff.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
		var list struct {
			Items []struct{ FulfillmentStatus, DeliveryStatus string }
		}
		staff.want(200, "GET", "/v1/orders", "").decode(t, &list)
		tax := staff.want(200, "GET", "/v1/reports/tax/entries?range=30d", "").body
		read()
		return fmt.Sprintf("%v parcels %v, left %v, todo %+v, %+v, %s, %d %s", shown.Shipped, shown.Parcels, shown.ToSend, todo, list.Items, tax, len(o.Fulfillments), o.DeliveryStatus)
	}
	before := state()
	staff.ship(&o, 2)
	parcel := o.Fulfillments[0]
	cancel := fmt.Sprintf("%s/fulfillments/%d/cancel", path, parcel.ID)
	if !parcel.Cancellable || state() == before {
		t.Fatalf("after shipping: %+v", o)
	}

	staff.app.staff(t, "seller", "orders.view", "orders.edit", "orders.cancel").want(403, "POST", cancel, "")
	staff.want(404, "POST", fmt.Sprintf("/v1/orders/%d/fulfillments/%d/cancel", other.ID, parcel.ID), "")
	packer := staff.app.staff(t, "packer", "orders.view", "orders.ship")
	o = orderDetail{}
	packer.want(200, "POST", cancel, "").decode(t, &o)
	if o.FulfillmentStatus != "unfulfilled" || o.FulfillmentOrders[0].Lines[0].Remaining != 2 || o.Events[0].Type != "order_fulfillment_cancelled" || *o.Events[0].Actor != "packer" {
		t.Errorf("after cancelling: %+v", o)
	}
	packer.want(200, "POST", cancel, "") // A double click.
	packer.says(409, "POST", strings.TrimSuffix(cancel, "cancel")+"delivery", `{"status":"delivered"}`, "đã hủy giao")
	packer.want(404, "PATCH", strings.TrimSuffix(cancel, "/cancel"), `{"carrier":"GHTK","trackingNumber":"S1"}`)
	stock(t, staff, p.Variants[0].InventoryItemID, 1, [4]int64{7, 3, 0, 0})
	if after := state(); after != before {
		t.Errorf("now\n%s, before\n%s", after, before)
	}

	// Only what left the shop is in an email. The job can be late.
	staff.ship(&o, 1)
	gone := o.Fulfillments[0].ID
	staff.act(&o, fmt.Sprintf("/fulfillments/%d/cancel", gone), "")
	staff.ship(&o, 2)
	staff.app.startJobs(t)
	subjects := []string{server.Next(t).Subject, server.Next(t).Subject, server.Next(t).Subject}
	slices.Sort(subjects)
	if want := []string{"Đã nhận đơn " + other.Number, "Đơn " + o.Number + " đang chờ chuyển khoản", "Đơn " + o.Number + " đang trên đường tới bạn"}; !slices.Equal(subjects, want) {
		t.Errorf("emails: %q, want %q", subjects, want)
	}
	for start := time.Now(); get[int](t, staff.app, `SELECT count(*) FROM river_job WHERE kind = 'order_email' AND state <> 'completed'`) > 0; time.Sleep(20 * time.Millisecond) {
		if time.Since(start) > 10*time.Second {
			t.Fatal("the emails about the cancelled parcels are still waiting")
		}
	}
	server.None(t)

	// Staff sent it without the money, so it isn't cancelled for that when it comes back.
	staff.act(&o, fmt.Sprintf("/fulfillments/%d/cancel", o.Fulfillments[0].ID), "")
	staff.app.exec(t, `UPDATE orders SET created_at = now() - interval '3 days'`)
	if err := order.NewCleanupWorker(&store.Store{DB: staff.app.pool}, 24*time.Hour, noCatchUp).Work(t.Context(), &river.Job[order.CleanupArgs]{}); err != nil {
		t.Fatal(err)
	}
	if read(); o.CancelledAt != nil {
		t.Error("the order was cancelled for not being paid")
	}
	staff.act(&o, "/cancel", `{"reason":"customer","restock":true}`)
	if o.CancelledAt == nil || o.Balance != 0 {
		t.Errorf("after cancelling the order: %+v", o)
	}
}

// The courier has to know first, and has the last word.
func TestCancelShipmentWithAWaybill(t *testing.T) {
	s := openShippingShop(t)
	o := s.order("Phường Ba Đình", "Hà Nội")
	cancel := func() string { return o.path(fmt.Sprintf("/fulfillments/%d/cancel", o.Fulfillments[0].ID)) }
	s.book(&o)
	path, code := cancel(), o.Fulfillments[0].TrackingNumber
	s.want(200, "POST", path, "").now(t, &o)
	if len(o.Fulfillments) != 0 || o.FulfillmentStatus != "unfulfilled" || s.ghn.Waybills()[0].Status != "cancel" || !o.has("order_waybill_cancelled") || !o.has("order_fulfillment_cancelled") {
		t.Errorf("after cancelling: %+v", o)
	}
	s.want(200, "POST", path, "")
	s.follow(&o) // GHN has nothing more to say about it.
	if len(o.Fulfillments) != 0 {
		t.Errorf("it's back: %+v", o.Fulfillments)
	}

	s.book(&o)
	s.ghn.Move(o.Fulfillments[0].TrackingNumber, "storing")
	s.says(409, "POST", cancel(), "", "không cho hủy")
	s.ghn.Down(true)
	s.says(409, "POST", cancel(), "", "GHN chưa trả lời")
	s.ghn.Down(false)
	s.want(200, "GET", o.path(""), "").now(t, &o)
	if f := o.Fulfillments; len(f) != 1 || f[0].Waybill == nil || f[0].TrackingNumber == code || o.FulfillmentStatus != "fulfilled" {
		t.Errorf("after GHN refused: %+v", o)
	}

	// Someone cancels the shipment while GHN makes another waybill for its parcel.
	o = s.order("Phường Ba Đình", "Hà Nội")
	detail := o.orderDetail
	s.ship(&detail, 2)
	s.want(200, "GET", o.path(""), "").now(t, &o)
	path = cancel()
	s.ghn.During(func() { s.want(200, "POST", path, "") })
	s.says(409, "POST", o.path("/waybills"), fmt.Sprintf(`{"key":"%s","carrier":"ghn","fulfillmentId":%d,`+aParcel+`}`, uuid.New(), o.Fulfillments[0].ID, ""), "đã hủy giao")
	if made := s.ghn.Waybills(); made[len(made)-1].Status != "cancel" {
		t.Errorf("GHN still picks up: %+v", made[len(made)-1])
	}
}
