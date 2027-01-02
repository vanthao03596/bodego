package main

import (
	"fmt"
	"strings"
	"testing"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/email/smtptest"
)

// What the website says can be ordered can be, also when no location has it all. Then everyone who deals with a parcel
// hears what is in it, and what the customer pays for it.
func TestOrderInTwoParcels(t *testing.T) {
	server := smtptest.New(t)
	staff, visitor, p := openWebsite(t, withEmails(server))
	staff.app.startJobs(t)
	var second ref
	staff.want(201, "POST", "/v1/locations", `{"name":"Second","priority":2,"pickup":true}`).decode(t, &second)
	staff.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", p.Variants[1].InventoryItemID),
		fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":1,"reason":"received"}`, uuid.New(), second.ID))
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":2}`, p.Variants[0].ID)).decode(t, &c)
	page := "/v1/store/carts/" + c.ID
	visitor.want(200, "POST", page+"/lines", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, p.Variants[1].ID)).decode(t, &c)
	if !c.InStock {
		t.Fatalf("cart: %+v", c)
	}
	page += "/order"
	const to = "an@example.com"
	visitor.want(200, "POST", page, fmt.Sprintf(`{"details":%s,"paymentMethod":"cod","total":%d}`, strings.Replace(receiver, "{", `{"email":"`+to+`",`, 1), c.Total))
	var list struct{ Items []ref }
	staff.want(200, "GET", "/v1/orders", "").decode(t, &list)
	var o orderDetail
	read := func() { staff.want(200, "GET", fmt.Sprintf("/v1/orders/%d", list.Items[0].ID), "").decode(t, &o) }
	read()
	if f := o.FulfillmentOrders; len(f) != 2 || f[0].Location == "Second" || f[0].Lines[0].Remaining != 2 || f[1].Location != "Second" || f[1].Lines[0].Remaining != 1 {
		t.Fatalf("shipped from %+v", f)
	}
	says(t, server.Next(t), to, "Đã nhận đơn "+o.Number, "Bạn trả 382.000 ₫ cho người giao")

	// state is everything that says something about the money of a parcel.
	state := func(want string) {
		t.Helper()
		read()
		var got []string
		for _, f := range o.FulfillmentOrders {
			if f.Parcel != nil {
				got = append(got, fmt.Sprintf("waiting %d: %d for %d", *f.Parcel, f.Due, f.Lines[0].Worth))
			}
		}
		for _, f := range o.Fulfillments {
			got = append(got, fmt.Sprintf("%s %d: %d", f.DeliveryStatus, *f.Parcel, f.Due))
		}
		var seen storeOrder
		visitor.want(200, "GET", page, "").decode(t, &seen)
		for _, parcel := range seen.Parcels {
			got = append(got, fmt.Sprintf("customer %s %d %v: %d", parcel.Status, parcel.Number, parcel.Items, parcel.Due))
		}
		if seen.ToSend != nil {
			got = append(got, fmt.Sprintf("customer waits for %v: %d", seen.ToSend.Items, seen.ToSend.Due))
		}
		var todo struct {
			Orders struct{ UnpaidAmount, DeliveredUnpaid, DeliveredUnpaidAmount int64 }
		}
		staff.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
		got = append(got, fmt.Sprintf("arrived and unpaid %d of %d", todo.Orders.DeliveredUnpaidAmount, todo.Orders.UnpaidAmount))
		if s := "\n" + strings.Join(got, "\n"); s != strings.ReplaceAll(want, "\t", "") {
			t.Errorf("got%s\nwant%s", s, want)
		}

		var due struct {
			Total int64
			Items []struct{ ArrivedDue int64 }
		}
		staff.want(200, "GET", "/v1/orders?needs=payment&delivery=delivered", "").decode(t, &due)
		type owed struct{ Orders, Amount int64 }
		var report struct {
			Groups struct{ Delivered owed }
			Items  []struct{ ArrivedOwed int64 }
		}
		staff.want(200, "GET", "/v1/reports/unpaid?group=delivered", "").decode(t, &report)
		n := todo.Orders
		if due.Total != n.DeliveredUnpaid || report.Groups.Delivered != (owed{n.DeliveredUnpaid, n.DeliveredUnpaidAmount}) || int64(len(report.Items)) != n.DeliveredUnpaid || o.ArrivedDue != n.DeliveredUnpaidAmount {
			t.Errorf("the overview says %+v, the order %d, the list %+v, the report %+v", n, o.ArrivedDue, due, report)
		}
		if n.DeliveredUnpaid > 0 && (due.Items[0].ArrivedDue != n.DeliveredUnpaidAmount || report.Items[0].ArrivedOwed != n.DeliveredUnpaidAmount) {
			t.Errorf("the overview says %+v, the list %+v, the report %+v", n, due, report)
		}
	}
	ship := func(i int) {
		t.Helper()
		lot := o.FulfillmentOrders[i]
		staff.act(&o, "/fulfillments", `{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":%d}]}`, uuid.New(), lot.ID, lot.Lines[0].ID, lot.Lines[0].Remaining)
	}
	arrives := func(i int) {
		t.Helper()
		staff.act(&o, fmt.Sprintf("/fulfillments/%d/delivery", o.Fulfillments[i].ID), `{"status":"delivered"}`)
	}
	pay := func(amount int64) {
		t.Helper()
		staff.act(&o, "/payments", `{"key":"%s","amount":%d,"gateway":"cod"}`, uuid.New(), amount)
	}

	state(`
		waiting 1: 250000 for 220000
		waiting 2: 132000 for 132000
		arrived and unpaid 0 of 382000`)
	ship(1)
	says(t, server.Next(t), to, "Một phần đơn "+o.Number+" đang trên đường tới bạn", "Những món còn lại", "Khi nhận kiện này, bạn trả 132.000 ₫ cho người giao.")
	state(`
		waiting 1: 250000 for 220000
		in_transit 2: 132000
		customer in_transit 2 [{1 1}]: 132000
		customer waits for [{0 2}]: 250000
		arrived and unpaid 0 of 382000`)
	arrives(0)
	state(`
		waiting 1: 250000 for 220000
		delivered 2: 132000
		customer delivered 2 [{1 1}]: 132000
		customer waits for [{0 2}]: 250000
		arrived and unpaid 132000 of 382000`)
	pay(132_000)
	state(`
		waiting 1: 250000 for 220000
		delivered 2: 0
		customer delivered 2 [{1 1}]: 0
		customer waits for [{0 2}]: 250000
		arrived and unpaid 0 of 250000`)
	ship(0)
	says(t, server.Next(t), to, "Một phần đơn "+o.Number+" đang trên đường tới bạn", "!Những món còn lại", "Khi nhận kiện này, bạn trả 250.000 ₫ cho người giao.")
	arrives(1)
	state(`
		delivered 2: 0
		delivered 1: 250000
		customer delivered 2 [{1 1}]: 0
		customer delivered 1 [{0 2}]: 250000
		arrived and unpaid 250000 of 250000`)
	pay(250_000)
	state(`
		delivered 2: 0
		delivered 1: 0
		customer delivered 2 [{1 1}]: 0
		customer delivered 1 [{0 2}]: 0
		arrived and unpaid 0 of 0`)
	server.None(t)
}
