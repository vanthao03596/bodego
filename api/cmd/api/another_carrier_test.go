package main

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/carrier"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// pigeons is a carrier that only these tests know. They all run with it, because a new one is a package and its line in
// main.go: if anything else needs a list of carriers, something here breaks.
var pigeons = carrier.Company{
	About: carrier.About{
		ID: "pigeons", Name: "Pigeons", AccountPage: "https://pigeons.test",
		Inspections: []string{"KHONGCHOXEMHANG"}, LabelSizes: []string{"a7"},
	},
	FullName: msg.GhnName(), WhatItNeeds: msg.GhnWhatItNeeds(), WhereToFindToken: msg.GhnWhereToFindToken(),
	Live: "https://pigeons.test",
	Open: func(carrier.Login) carrier.Account { return loft{} },
	Wards: func(context.Context, carrier.Account, int64) ([]carrier.Ward, error) {
		return []carrier.Ward{{ID: 1, Name: "Phường Ba Đình", Province: "Hà Nội"}}, nil
	},
}

func init() { carriers = append(carriers, pigeons) }

// loft is the shop's account there.
type loft struct{}

func (loft) Places(context.Context) ([]carrier.Place, error) {
	return []carrier.Place{{ID: 7, Name: "Loft"}}, nil
}

func (loft) Quote(context.Context, carrier.Shipment) (carrier.Quote, error) {
	return carrier.Quote{Fee: 5000}, nil
}

func (loft) Create(_ context.Context, s carrier.Shipment) (carrier.Made, error) {
	return carrier.Made{Code: "COO-" + s.Ref, Quote: carrier.Quote{Fee: 5000}}, nil
}

func (loft) Cancel(context.Context, int64, string) error { return nil }

func (loft) Follow(context.Context, int64, string) (carrier.State, error) {
	return carrier.State{Status: "delivered"}, nil
}

func (loft) Label(_ context.Context, _ int64, _, size string) (carrier.Label, error) {
	return carrier.Label{URL: "https://pigeons.test/" + size}, nil
}

func TestAnotherCarrier(t *testing.T) {
	s := openShippingShop(t)
	// They don't report, so there is no address to give them.
	s.says(200, "PUT", "/v1/carriers/pigeons", strings.Replace(s.connection("coo", 7), "CHOTHUHANG", "KHONGCHOXEMHANG", 1), `"name":"Pigeons","available":true,"reportTo":"","connected":true`)
	if n := get[int](t, s.app, `SELECT count(*) FROM carrier_ward WHERE carrier = 'ghn'`); n != 9 {
		t.Errorf("GHN has %d wards after another carrier's were saved, want 9", n)
	}
	s.says(200, "GET", "/v1/activity", "", `"subject":"carriers","subjectId":1,"title":"Pigeons"`)

	o := s.order("Phường Ba Đình", "Hà Nội")
	offers := s.options(o).Offers
	if len(offers) != 2 || offers[1].Carrier != "pigeons" || offers[1].Ward == nil || offers[1].Ward.ID != 1 || offers[0].Ward == nil {
		t.Fatalf("offers: %+v", offers)
	}
	s.want(200, "POST", o.path("/waybills"), strings.Replace(o.booking(uuid.New(), 2, ""), `"ghn"`, `"pigeons"`, 1)).now(t, &o)
	parcel := o.Fulfillments[0]
	if parcel.Carrier != "Pigeons" || parcel.Waybill == nil || parcel.Waybill.Carrier != "pigeons" {
		t.Fatalf("parcel: %+v", parcel)
	}
	label := o.path("/waybills/" + parcel.TrackingNumber + "/label")
	s.says(200, "POST", label, `{"size":"a7"}`, "https://pigeons.test/a7")
	s.want(404, "POST", label, `{"size":"a5"}`)
	if s.follow(&o); o.Fulfillments[0].DeliveryStatus != "delivered" {
		t.Errorf("the parcel is %s", o.Fulfillments[0].DeliveryStatus)
	}
	// It has no page to follow parcels on, and customers don't get another carrier's.
	s.app.browser(t).says(200, "POST", "/v1/store/orders/lookup", fmt.Sprintf(`{"number":%q,"phone":"0901234567"}`, o.Number), `"carrier":"Pigeons","trackingNumber":"`+parcel.TrackingNumber+`","trackingUrl":""`)
}

func TestCarriersSayWhoTheyAre(t *testing.T) {
	s := openShippingShop(t)
	packer := s.app.staff(t, "packer", "orders.view", "orders.ship")
	packer.says(200, "GET", "/v1/carriers/companies", "", `{"id":"ghn","name":"GHN",`)
	packer.says(200, "GET", "/v1/carriers/companies", "", `"fullName":"Giao Hàng Nhanh (GHN)","whatItNeeds":"Bạn cần token API của tài khoản GHN.`)
	packer.want(200, "PATCH", "/v1/me", `{"language":"en"}`)
	packer.says(200, "GET", "/v1/carriers/companies", "", "You need the API token of a GHN account")

	// None is called that.
	s.want(404, "POST", "/v1/carriers/doves/places", `{"token":"x"}`)
	s.want(404, "PUT", "/v1/carriers/doves", s.connection("x", 7))
	s.want(404, "POST", "/v1/carriers/doves/check", "")
	s.want(404, "DELETE", "/v1/carriers/doves", "")
	o := s.order("Phường Ba Đình", "Hà Nội")
	s.want(404, "POST", o.path("/waybills"), strings.Replace(o.booking(uuid.New(), 2, ""), `"ghn"`, `"doves"`, 1))
}
