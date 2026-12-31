package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"
	"uuid"

	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/carrier"
	"github.com/vanthao03596/bodego/api/internal/config"
	"github.com/vanthao03596/bodego/api/internal/ghn"
	"github.com/vanthao03596/bodego/api/internal/ghn/ghntest"
	"github.com/vanthao03596/bodego/api/internal/ghtk"
	"github.com/vanthao03596/bodego/api/internal/ghtk/ghtktest"
	"github.com/vanthao03596/bodego/api/internal/secret"
	"github.com/vanthao03596/bodego/api/internal/store"
)

type shippedOrder struct {
	orderDetail
	Fulfillments []struct {
		ID                                      int64
		Carrier, TrackingNumber, DeliveryStatus string
		Waybill                                 *struct {
			Carrier, Code, Status string
			Test, AddressChanged  bool
			COD, Fee              int64
			ExpectedAt            string
		}
	}
}

type offer struct {
	Carrier      string
	Test, ByName bool
	Ward         *struct {
		ID             int64
		Name, Province string
	}
	Wards []struct {
		ID   int64
		Name string
	}
	Locations []int64
}

type shipOptions struct {
	Offers  []offer
	Weights []struct{ LineID, Weight int64 }
}

// shippingShop is a shop that is connected to a GHN that only pretends. There is a GHTK to connect too.
type shippingShop struct {
	*browser
	ghn      *ghntest.Server
	ghtk     *ghtktest.Server
	service  *carrier.Service
	product  productDetail
	location int64
}

func openShippingShop(t *testing.T) shippingShop {
	t.Helper()
	fast, saving, key := ghntest.New(t), ghtktest.New(t), bytes.Repeat([]byte("k"), 32)
	app := newTestApp(t, func(c *config.Config) { c.SecretsKey, c.GHNURL, c.GHTKURL = key, fast.URL, saving.URL })
	b, p, location := openShopIn(t, app)
	secrets, err := secret.NewBox(key)
	if err != nil {
		t.Fatal(err)
	}
	service := carrier.New(app.pool, &store.Store{DB: app.pool}, app.url, secrets, ghn.Company(fast.URL), ghtk.Company(saving.URL))
	s := shippingShop{b, fast, saving, service, p, location.ID}
	b.want(200, "PUT", "/v1/carriers/ghn", s.connection(ghntest.Key, ghntest.Shop))
	return s
}

func (s shippingShop) connection(token string, place int64) string {
	return fmt.Sprintf(`{"token":%q,"inspection":"CHOTHUHANG","length":20,"width":15,"height":10,"pickups":[{"locationId":%d,"placeId":%d}]}`, token, s.location, place)
}

// toGHTK is a connection to the other one.
func (s shippingShop) toGHTK(token, shopCode string) string {
	return strings.Replace(s.connection(token, ghtktest.Place), "{", fmt.Sprintf(`{"shopCode":%q,`, shopCode), 1)
}

// order places one for an address, with two of the product.
func (s shippingShop) order(ward, city string) (o shippedOrder) {
	s.t.Helper()
	path := "/v1/draft-orders/" + uuid.New().String()
	body := fmt.Sprintf(`{"phone":"0901234567","address":{"first_name":"Lan","last_name":"Nguyễn","phone":"0912345678","address1":"5 Kim Mã","ward":%q,"city":%q,"country":"VN"},
		"lines":[{"variantId":%d,"quantity":2}],"codes":[],"shippingMethodId":null,"paymentMethod":"cod","note":""}`, ward, city, s.product.Variants[0].ID)
	var q quoteBody
	s.want(200, "PUT", path, body).decode(s.t, &q)
	s.want(200, "PUT", path, strings.Replace(body, `"shippingMethodId":null`, fmt.Sprintf(`"shippingMethodId":%d`, q.ShippingOptions[0].MethodID), 1)).decode(s.t, &q)
	s.want(201, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total)).decode(s.t, &o)
	return o
}

// now is what the API answered about an order. Without a new one, a number that was taken off would stay.
func (r response) now(t *testing.T, o *shippedOrder) {
	t.Helper()
	*o = shippedOrder{}
	r.decode(t, o)
}

func (o shippedOrder) path(action string) string { return fmt.Sprintf("/v1/orders/%d%s", o.ID, action) }

const aParcel = `"parcel":{"weight":450,"length":20,"width":15,"height":10,"inspection":"CHOTHUHANG","cod":250000,"insurance":0,"note":"Gọi trước"%s}`

// booking ships some of what the order has left.
func (o shippedOrder) booking(key uuid.UUID, quantity int, more string) string {
	lot := o.FulfillmentOrders[0]
	return fmt.Sprintf(`{"key":"%s","carrier":"ghn","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":%d}],`+aParcel+`}`, key, lot.ID, lot.Lines[0].ID, quantity, more)
}

func (s shippingShop) book(o *shippedOrder) {
	s.t.Helper()
	s.want(200, "POST", o.path("/waybills"), o.booking(uuid.New(), 2, "")).now(s.t, o)
}

// follow has the shop ask the carriers about every parcel now.
func (s shippingShop) follow(o *shippedOrder) {
	s.t.Helper()
	s.app.exec(s.t, `UPDATE waybill SET check_at = now() WHERE check_at IS NOT NULL`)
	for _, id := range []string{"ghn", "ghtk"} {
		if err := carrier.NewFollowWorker(s.service).Work(s.t.Context(), &river.Job[carrier.FollowArgs]{Args: carrier.FollowArgs{Carrier: id}}); err != nil {
			s.t.Fatal(err)
		}
	}
	s.want(200, "GET", o.path(""), "").now(s.t, o)
}

func (b *browser) options(o shippedOrder) (out shipOptions) {
	b.t.Helper()
	b.want(200, "GET", o.path("/carriers"), "").decode(b.t, &out)
	return out
}

func (o shippedOrder) has(event string) bool {
	return slices.ContainsFunc(o.Events, func(e struct {
		Type  string
		Actor *string
	}) bool {
		return e.Type == event
	})
}

func TestConnectGHN(t *testing.T) {
	s := openShippingShop(t)
	var all struct{ Items []json.RawMessage }
	var c struct {
		Carrier                          string
		Connected, Test, Available       bool
		Token, Problem, ReportTo, Length string
		Pickups                          []struct {
			LocationID, PlaceID int64
			Name, Address       string
		}
	}
	got := s.want(200, "GET", "/v1/carriers", "")
	if strings.Contains(got.body, ghntest.Key) {
		t.Error("the token left the server again")
	}
	got.body = strings.ReplaceAll(got.body, `"length":20`, `"length":"20"`)
	got.decode(t, &all)
	response{body: string(all.Items[0])}.decode(t, &c)
	if len(all.Items) != 2 || c.Carrier != "ghn" || !c.Connected || !c.Test || !c.Available || c.Token != "••••shop" || c.ReportTo != s.app.url+"/carriers/ghn" || len(c.Pickups) != 1 || c.Pickups[0].Name != "Kho Cầu Giấy" {
		t.Errorf("connected: %+v", c)
	}
	if sealed := get[[]byte](t, s.app, `SELECT token FROM carrier_connection`); bytes.Contains(sealed, []byte(ghntest.Key)) {
		t.Error("the token is in the database as it is")
	}
	if n := get[int](t, s.app, `SELECT count(*) FROM ghn_ward`); n != 9 {
		t.Errorf("%d wards, want those in use", n)
	}

	s.says(200, "POST", "/v1/carriers/ghn/places", `{"token":""}`, "Kho Cầu Giấy")
	if got := s.do("POST", "/v1/carriers/ghn/places", `{"token":""}`); strings.Contains(got.body, "Kho cũ") {
		t.Error("a place that GHN has closed can be chosen")
	}
	s.says(422, "POST", "/v1/carriers/ghn/places", `{"token":"other"}`, "GHN không nhận token này")
	s.says(422, "PUT", "/v1/carriers/ghn", s.connection("", ghntest.Shop+1), "Chọn nơi GHN lấy hàng")
	s.want(200, "PUT", "/v1/carriers/ghn", strings.Replace(s.connection("", ghntest.Shop), "CHOTHUHANG", "KHONGCHOXEMHANG", 1))

	// What staff chose for a ward stays when GHN's list is read again, and a problem shows.
	s.ghn.Rename("Hà Nội", "Phường Ba Đình", "Phường Ba Đình Mới")
	s.says(200, "POST", "/v1/carriers/ghn/check", "", `"problem":""`)
	if n := get[int](t, s.app, `SELECT count(*) FROM ghn_ward WHERE name LIKE 'Phường Ba Đình%'`); n != 1 {
		t.Errorf("%d wards with the name", n)
	}
	s.ghn.Down(true)
	s.says(200, "POST", "/v1/carriers/ghn/check", "", `"problem":"failed"`)
	s.says(409, "POST", "/v1/carriers/ghn/places", `{"token":""}`, "GHN chưa trả lời")
	s.ghn.Down(false)

	s.app.staff(t, "packer", "orders.ship").want(403, "GET", "/v1/carriers", "")
	s.want(204, "DELETE", "/v1/carriers/ghn", "")
	s.says(200, "GET", "/v1/carriers", "", `"connected":false`)
	o := s.order("Phường Hoàn Kiếm", "Hà Nội")
	s.says(200, "GET", o.path("/carriers"), "", `"offers":[]`)
	s.says(409, "POST", o.path("/waybills"), o.booking(uuid.New(), 2, ""), "chưa có nơi lấy hàng")
}

func TestGHNNeedsAKeyForItsToken(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	b.says(200, "GET", "/v1/carriers", "", `"available":false`)
	b.says(409, "POST", "/v1/carriers/ghn/places", `{"token":"x"}`, "SECRETS_KEY")
}

func TestShipWithGHN(t *testing.T) {
	s := openShippingShop(t)
	o := s.order("P. Ba Đình", "TP. Hà Nội")
	packer := s.app.staff(t, "packer", "orders.view", "orders.ship")

	options := packer.options(o)
	if len(options.Offers) != 1 || len(options.Weights) != 1 || options.Weights[0].Weight != 200 {
		t.Fatalf("options: %+v", options)
	}
	if by := options.Offers[0]; by.Carrier != "ghn" || !by.Test || !by.ByName || by.Ward == nil || by.Ward.Name != "Phường Ba Đình" || len(by.Wards) != 0 || !slices.Equal(by.Locations, []int64{s.location}) {
		t.Errorf("offer: %+v", by)
	}

	key := uuid.New()
	packer.says(200, "POST", o.path("/waybills/preview"), strings.Replace(o.booking(key, 1, ""), fmt.Sprintf(`"key":"%s",`, key), "", 1), `"fee":22000`)
	if s.ghn.Previews() != 1 || len(s.ghn.Waybills()) != 0 {
		t.Error("a preview made a waybill")
	}
	packer.want(200, "POST", o.path("/waybills"), o.booking(key, 1, ""))
	packer.want(200, "POST", o.path("/waybills"), o.booking(key, 1, "")).now(t, &o) // A double click.
	made := s.ghn.Waybills()
	if len(made) != 1 || len(o.Fulfillments) != 1 {
		t.Fatalf("%d waybills and %d parcels, want one", len(made), len(o.Fulfillments))
	}
	parcel := o.Fulfillments[0]
	if parcel.Carrier != "GHN" || parcel.TrackingNumber != made[0].Code || parcel.Waybill == nil || parcel.Waybill.Status != "ready_to_pick" || !parcel.Waybill.Test ||
		parcel.Waybill.COD != 250_000 || parcel.Waybill.Fee != 22_000 || parcel.Waybill.ExpectedAt == "" || o.FulfillmentStatus != "partially_fulfilled" {
		t.Errorf("parcel: %+v %+v, order %s", parcel, parcel.Waybill, o.FulfillmentStatus)
	}
	for field, want := range map[string]any{
		"to_name": "Nguyễn Lan", "to_phone": "0912345678", "to_address": "5 Kim Mã, Phường Ba Đình, Hà Nội", "to_ward_name": "Phường Ba Đình", "to_province_name": "Hà Nội",
		"content": "Tee M x1", "weight": 450.0, "cod_amount": 250_000.0, "required_note": "CHOTHUHANG", "note": "Gọi trước",
		"client_order_code": strings.TrimPrefix(o.Number, "#") + "-" + key.String()[:8],
	} {
		if got := made[0].Body[field]; got != want {
			t.Errorf("GHN got %s %v, want %v", field, got, want)
		}
	}
	code := "/waybills/" + made[0].Code

	packer.says(200, "POST", o.path(code+"/label"), `{"size":"a5"}`, s.ghn.URL+"/a5/public-api/printA5?token=print-"+made[0].Code)
	tracking := fmt.Sprintf("/fulfillments/%d", parcel.ID)
	packer.says(409, "PATCH", o.path(tracking), `{"carrier":"GHTK","trackingNumber":"S1"}`, "bên vận chuyển cấp")

	// Cancelled, the same parcel can get another one, or another carrier's.
	other := s.order("Phường Ba Đình", "Hà Nội")
	packer.want(404, "POST", other.path(code+"/cancel"), "")
	packer.want(200, "POST", o.path(code+"/cancel"), "").now(t, &o)
	if o.Fulfillments[0].Waybill != nil || o.Fulfillments[0].TrackingNumber != "" || s.ghn.Waybills()[0].Status != "cancel" || !o.has("order_waybill_cancelled") {
		t.Errorf("after cancelling: %+v", o.Fulfillments[0])
	}
	packer.want(404, "POST", o.path(code+"/cancel"), "")
	packer.want(200, "PATCH", o.path(tracking), `{"carrier":"GHTK","trackingNumber":"S1"}`)
	again := func() string {
		return fmt.Sprintf(`{"key":"%s","carrier":"ghn","fulfillmentId":%d,`+aParcel+`}`, uuid.New(), parcel.ID, "")
	}
	packer.want(404, "POST", other.path("/waybills"), again())
	packer.want(200, "POST", o.path("/waybills"), again()).now(t, &o)
	if w := o.Fulfillments[0].Waybill; w == nil || w.Code != "LTEST2" || o.Fulfillments[0].TrackingNumber != "LTEST2" || o.Fulfillments[0].Carrier != "GHN" || !o.has("order_waybill_created") {
		t.Errorf("after another waybill: %+v", o.Fulfillments[0])
	}
	packer.says(409, "POST", o.path("/waybills"), again(), "đã gửi đi rồi")

	// Once GHN has picked it up, it stays.
	s.ghn.Move("LTEST2", "storing")
	packer.says(409, "POST", o.path("/waybills/LTEST2/cancel"), "", "không cho hủy")
}

func TestGHNRefuses(t *testing.T) {
	s := openShippingShop(t)
	o := s.order("Phường Ba Đình", "Hà Nội")

	// Nothing ships when GHN doesn't take the parcel, or doesn't answer.
	s.want(200, "PATCH", o.path(""), `{"email":"","phone":"0901234567","shippingAddress":{"first_name":"Lan","last_name":"Nguyễn","phone":"+842412345678","address1":"5 Kim Mã","ward":"Phường Ba Đình","city":"Hà Nội","country":"VN"},"billingAddress":null,"note":""}`)
	s.says(409, "POST", o.path("/waybills"), o.booking(uuid.New(), 2, ""), "GHN không nhận: Số điện thoại người nhận không hợp lệ")
	s.app.exec(t, `UPDATE orders SET shipping_address = shipping_address || '{"phone": ""}' WHERE id = $1`, o.ID)
	s.ghn.Down(true)
	s.says(409, "POST", o.path("/waybills"), o.booking(uuid.New(), 2, ""), "GHN chưa trả lời")
	s.ghn.Down(false)
	s.says(409, "POST", o.path("/waybills"), o.booking(uuid.New(), 3, ""), "đã gửi đi rồi")
	s.want(422, "POST", o.path("/waybills"), strings.Replace(o.booking(uuid.New(), 2, ""), `"weight":450`, `"weight":50001`, 1))
	if n := get[int](t, s.app, `SELECT count(*) FROM fulfillment`); n != 0 || len(s.ghn.Waybills()) != 0 {
		t.Fatalf("%d parcels and %d waybills after errors", n, len(s.ghn.Waybills()))
	}

	// Someone else ships the products while GHN makes the waybill.
	s.ghn.During(func() {
		shipped := o.orderDetail
		s.ship(&shipped, 2)
	})
	s.want(409, "POST", o.path("/waybills"), o.booking(uuid.New(), 2, ""))
	if made := s.ghn.Waybills(); len(made) != 1 || made[0].Status != "cancel" {
		t.Errorf("GHN still picks up: %+v", made)
	}

	// Heavy parcels go with another service, which wants to know each item.
	heavy := s.order("Phường Ba Đình", "Hà Nội")
	s.want(200, "POST", heavy.path("/waybills"), strings.Replace(heavy.booking(uuid.New(), 2, ""), `"weight":450`, `"weight":20000`, 1))

	collected := s.order("Phường Ba Đình", "Hà Nội")
	s.app.exec(t, `UPDATE fulfillment_order SET delivery_method = 'pickup' WHERE order_id = $1`, collected.ID)
	s.want(409, "POST", collected.path("/waybills"), collected.booking(uuid.New(), 2, ""))
	abroad := s.order("Phường Ba Đình", "Hà Nội")
	s.app.exec(t, `UPDATE orders SET shipping_address = shipping_address || '{"country": "SG"}' WHERE id = $1`, abroad.ID)
	s.says(409, "POST", abroad.path("/waybills"), abroad.booking(uuid.New(), 2, ""), "trong Việt Nam")
}

func TestStaffChooseAWardOnce(t *testing.T) {
	s := openShippingShop(t)
	o := s.order("Xã Tân Thanh", "Tây Ninh") // Tân Thành or Tân Thạnh.
	options := s.options(o).Offers[0]
	if options.Ward != nil || options.ByName || len(options.Wards) != 3 {
		t.Fatalf("options: %+v", options)
	}
	s.says(422, "POST", o.path("/waybills"), o.booking(uuid.New(), 2, ""), "parcel.wardId")
	hanoi := get[int64](t, s.app, `SELECT id FROM ghn_ward WHERE name = 'Phường Ba Đình'`)
	s.want(422, "POST", o.path("/waybills"), o.booking(uuid.New(), 2, fmt.Sprintf(`,"wardId":%d`, hanoi)))
	thanh := options.Wards[slices.IndexFunc(options.Wards, func(w struct {
		ID   int64
		Name string
	}) bool {
		return w.Name == "Xã Tân Thành"
	})].ID
	s.want(200, "POST", o.path("/waybills"), o.booking(uuid.New(), 2, fmt.Sprintf(`,"wardId":%d`, thanh)))

	next := s.order("xã tân thanh", "Tỉnh Tây Ninh")
	options = s.options(next).Offers[0]
	if options.Ward == nil || options.Ward.ID != thanh || options.ByName || len(options.Wards) != 3 {
		t.Errorf("the next address there: %+v", options)
	}
	s.want(200, "POST", next.path("/waybills"), next.booking(uuid.New(), 2, ""))
	for _, w := range s.ghn.Waybills() {
		if w.Body["to_ward_name"] != "Xã Tân Thành" || w.Body["to_province_name"] != "Tỉnh Tây Ninh" {
			t.Errorf("it goes to %v, %v", w.Body["to_ward_name"], w.Body["to_province_name"])
		}
	}
}

func TestFollowGHN(t *testing.T) {
	s := openShippingShop(t)
	o := s.order("Phường Ba Đình", "Hà Nội")
	s.book(&o)
	status := func(ghnStatus, want string) {
		t.Helper()
		s.ghn.Move(o.Fulfillments[0].TrackingNumber, ghnStatus)
		s.follow(&o)
		if f := o.Fulfillments[0]; f.DeliveryStatus != want || f.Waybill == nil || f.Waybill.Status != ghnStatus {
			t.Errorf("%s at GHN is %s here, want %s: %+v", ghnStatus, f.DeliveryStatus, want, f.Waybill)
		}
	}
	status("delivering", "in_transit")
	status("exception", "in_transit")
	if !o.has("order_waybill_problem") {
		t.Error("nobody hears that GHN has a problem with the parcel")
	}
	status("delivering", "in_transit")
	status("delivered", "delivered")
	if open := get[bool](t, s.app, `SELECT check_at IS NOT NULL FROM waybill`); open {
		t.Error("the shop keeps asking about a parcel that has arrived")
	}

	// Customers can follow it on GHN's page, which doesn't have those of a test account.
	lookup := fmt.Sprintf(`{"number":%q,"phone":"0901234567"}`, o.Number)
	visitor := s.app.browser(t)
	visitor.says(200, "POST", "/v1/store/orders/lookup", lookup, `"trackingUrl":""`)
	s.app.exec(t, `UPDATE waybill SET test = false`)
	visitor.says(200, "POST", "/v1/store/orders/lookup", lookup, `"trackingUrl":"https://donhang.ghn.vn/?order_code=LTEST1"`)

	// Nobody took this one, so it comes back as a return. What staff decide in the meantime stays.
	o = s.order("Phường Ba Đình", "Hà Nội")
	s.book(&o)
	status("return", "refused")
	if len(o.Returns) != 1 {
		t.Errorf("%d returns, want one", len(o.Returns))
	}
	s.act(&o.orderDetail, fmt.Sprintf("/fulfillments/%d/delivery", o.Fulfillments[0].ID), `{"status":"delivered"}`)
	status("returning", "delivered")

	// Another account doesn't know it, so there's no use in asking every few minutes.
	s.app.exec(t, `UPDATE waybill SET code = 'OTHER', check_at = now() WHERE code = 'LTEST2'`)
	s.follow(&o)
	if rests := get[bool](t, s.app, `SELECT check_at > now() + interval '20 hours' FROM waybill WHERE code = 'OTHER'`); !rests {
		t.Error("the shop keeps asking about a parcel of another account")
	}

	// Cancelled on GHN's own page.
	o = s.order("Phường Ba Đình", "Hà Nội")
	s.book(&o)
	s.ghn.Move(o.Fulfillments[0].TrackingNumber, "cancel")
	s.follow(&o)
	if f := o.Fulfillments[0]; f.Waybill != nil || f.TrackingNumber != "" || !o.has("order_waybill_cancelled") {
		t.Errorf("after GHN cancelled it: %+v", f)
	}
}

func TestGHNReports(t *testing.T) {
	s := openShippingShop(t)
	o := s.order("Phường Ba Đình", "Hà Nội")
	s.book(&o)
	due := func() bool { return get[bool](t, s.app, `SELECT check_at <= now() FROM waybill`) }
	report := func(status int, body string) {
		t.Helper()
		s.app.browser(t).want(status, "POST", "/carriers/ghn", body)
	}
	report(400, `x`)
	report(200, `{"OrderCode":"OTHER","Status":"delivered"}`)
	if due() {
		t.Error("a report about another parcel counts")
	}
	report(200, `{"OrderCode":"LTEST1","Status":"delivered","Type":"switch_status"}`)
	if !due() {
		t.Error("the shop doesn't ask GHN after its report")
	}
	s.follow(&o) // It isn't true: anyone can send a report.
	if o.Fulfillments[0].DeliveryStatus != "in_transit" {
		t.Error("a report was believed")
	}
}

// Nobody tells the carrier what staff change on the order, so the order says what the courier still has.
func TestCourierHasWhatTheOrderSaidBefore(t *testing.T) {
	s := openShippingShop(t)
	s.want(200, "PUT", "/v1/carriers/ghtk", s.toGHTK(ghtktest.Key, ghtktest.ShopCode))
	for id, collect := range map[string]func(string, int64){"ghn": s.ghn.Collect, "ghtk": s.ghtk.Collect} {
		o := s.order("Phường Ba Đình", "Hà Nội")
		s.want(200, "POST", o.path("/waybills"), strings.Replace(o.booking(uuid.New(), 2, ""), `"ghn"`, `"`+id+`"`, 1)).now(t, &o)
		changed := func(what string, want bool) {
			t.Helper()
			s.follow(&o)
			if w := o.Fulfillments[0].Waybill; w.AddressChanged != want {
				t.Errorf("%s, %s: the address has changed is %t", id, what, w.AddressChanged)
			}
		}
		to := func(phone, street string) {
			t.Helper()
			s.want(200, "PATCH", o.path(""), fmt.Sprintf(`{"shippingAddress":{"first_name":"Lan","last_name":"Nguyễn","phone":%q,"address1":%q,"ward":"Phường Ba Đình","city":"Hà Nội","country":"VN"},"note":"Giao sớm"}`, phone, street))
		}
		changed("at first", false)
		to("0912345678", "5 Kim Mã")
		changed("with a note", false)
		to("0912345678", "7 Kim Mã")
		changed("with another street", true)
		to("", "5 Kim Mã")
		changed("with the number of the order", true)

		collect(o.Fulfillments[0].TrackingNumber, 0)
		if s.follow(&o); o.Fulfillments[0].Waybill.COD != 0 {
			t.Errorf("%s collects nothing, the order says %d", id, o.Fulfillments[0].Waybill.COD)
		}
	}
}

func TestShipWithGHTK(t *testing.T) {
	s := openShippingShop(t)
	s.says(422, "POST", "/v1/carriers/ghtk/places", `{"token":"token-at-ghtk","shopCode":" "}`, "Nhập mã shop của GHTK")
	s.says(422, "POST", "/v1/carriers/ghtk/places", `{"token":"token-at-ghtk","shopCode":"S1"}`, "GHTK không nhận token hoặc mã shop này")
	s.says(200, "POST", "/v1/carriers/ghtk/places", `{"token":"token-at-ghtk","shopCode":"S1234567"}`, "Kho Lĩnh Nam")
	s.want(200, "PUT", "/v1/carriers/ghtk", s.toGHTK(ghtktest.Key, " "+ghtktest.ShopCode))
	s.says(200, "PUT", "/v1/carriers/ghtk", s.toGHTK("", ghtktest.ShopCode), `"token":"••••ghtk"`)
	s.says(200, "POST", "/v1/carriers/ghtk/check", "", `"problem":""`)

	// GHTK has no list of wards, so it gets what the customer chose. GHN doesn't have this one.
	o := s.order("Xã Tân Thanh", "Tây Ninh")
	options := s.options(o)
	if len(options.Offers) != 2 || options.Offers[0].ByName || options.Offers[1].Carrier != "ghtk" || !options.Offers[1].ByName || options.Offers[1].Ward != nil || !slices.Equal(options.Offers[1].Locations, []int64{s.location}) {
		t.Errorf("offers: %+v", options.Offers)
	}
	with := func(body string) string {
		return strings.Replace(strings.Replace(body, `"carrier":"ghn"`, `"carrier":"ghtk"`, 1), `"weight":450`, `"transport":"fly","weight":450`, 1)
	}
	key := uuid.New()
	body := with(o.booking(key, 2, ""))
	quote := strings.Replace(body, fmt.Sprintf(`"key":"%s",`, key), "", 1)
	s.says(200, "POST", o.path("/waybills/preview"), quote, `{"fee":52000,"expectedAt":null}`)
	if asked := s.ghtk.Asked()[0]; asked.Get("province") != "Tây Ninh" || asked.Get("ward") != "Xã Tân Thanh" || asked.Get("weight") != "450" || asked.Get("pick_address_id") != "88256" || asked.Get("pick_province") != "Hà Nội" {
		t.Errorf("GHTK was asked for the price of %v", asked)
	}
	s.ghtk.Far(true)
	s.says(409, "POST", o.path("/waybills/preview"), quote, "GHTK không giao tới địa chỉ")
	s.ghtk.Far(false)
	s.says(409, "POST", o.path("/waybills"), strings.Replace(body, `"weight":450`, `"weight":20000`, 1), "GHTK không nhận: Khối lượng đơn hàng vượt quá giới hạn")
	s.ghtk.Down(true)
	s.says(409, "POST", o.path("/waybills"), body, "GHTK chưa trả lời")
	s.ghtk.Down(false)

	s.want(200, "POST", o.path("/waybills"), body).now(t, &o)
	made := s.ghtk.Waybills()
	if len(made) != 1 || len(o.Fulfillments) != 1 {
		t.Fatalf("%d waybills and %d parcels, want one", len(made), len(o.Fulfillments))
	}
	code := made[0].Code
	parcel := o.Fulfillments[0]
	if w := parcel.Waybill; parcel.Carrier != "GHTK" || parcel.TrackingNumber != code || w == nil || w.Carrier != "ghtk" || w.Status != "ready_to_pick" || !w.Test || w.Fee != 30_400 || w.COD != 250_000 || !strings.HasPrefix(w.ExpectedAt, "2027-01-05") {
		t.Errorf("parcel: %+v %+v", parcel, w)
	}
	for field, want := range map[string]any{
		"id": strings.TrimPrefix(o.Number, "#") + "-" + key.String()[:8], "pick_address_id": "88256", "pick_ward": "Phường Vĩnh Hưng", "pick_province": "Hà Nội", "pick_tel": "0987654321",
		"name": "Nguyễn Lan", "tel": "0912345678", "address": "5 Kim Mã", "ward": "Xã Tân Thanh", "province": "Tây Ninh", "hamlet": "Khác",
		"pick_money": 250_000.0, "is_freeship": 1.0, "value": 1.0, "transport": "fly", "note": "Gọi trước",
	} {
		if got := made[0].Order[field]; got != want {
			t.Errorf("GHTK got %s %v, want %v", field, got, want)
		}
	}
	if made[0].Product["weight"] != 0.45 || made[0].Product["name"] != "Tee M x2" || fmt.Sprint(made[0].Order["tags"]) != "[10]" {
		t.Errorf("GHTK got %v with the tags %v", made[0].Product, made[0].Order["tags"])
	}

	var label struct {
		URL string
		PDF []byte
	}
	s.want(200, "POST", o.path("/waybills/"+code+"/label"), `{"size":"a6"}`).decode(t, &label)
	if label.URL != "" || !bytes.Contains(label.PDF, []byte(code+" A6")) {
		t.Errorf("label: %q, %d bytes", label.URL, len(label.PDF))
	}
	s.says(409, "PATCH", o.path(fmt.Sprintf("/fulfillments/%d", parcel.ID)), `{"carrier":"X","trackingNumber":"1"}`, "bên vận chuyển cấp")

	// The answer to an earlier press got lost: GHTK says that it has the number already.
	s.app.exec(t, `DELETE FROM waybill`)
	s.app.exec(t, `UPDATE fulfillment SET idempotency_key = gen_random_uuid()`)
	again := fmt.Sprintf(`{"key":"%s","carrier":"ghtk","fulfillmentId":%d,`+aParcel+`}`, key, parcel.ID, "")
	s.want(200, "POST", o.path("/waybills"), again).now(t, &o)
	if w := o.Fulfillments[0].Waybill; len(s.ghtk.Waybills()) != 1 || w == nil || w.Code != code || w.Fee != 30_400 {
		t.Errorf("%d waybills, the parcel has %+v", len(s.ghtk.Waybills()), w)
	}

	s.want(200, "POST", o.path("/waybills/"+code+"/cancel"), "").now(t, &o)
	if s.ghtk.Waybills()[0].Status != -1 || o.Fulfillments[0].Waybill != nil {
		t.Errorf("after cancelling: %+v", o.Fulfillments[0])
	}

	noWard := s.order("", "Hà Nội")
	s.says(409, "POST", noWard.path("/waybills"), with(noWard.booking(uuid.New(), 2, "")), "chưa có phường, xã")
}

func TestFollowGHTK(t *testing.T) {
	s := openShippingShop(t)
	s.want(200, "PUT", "/v1/carriers/ghtk", s.toGHTK(ghtktest.Key, ghtktest.ShopCode))
	book := func() (o shippedOrder) {
		o = s.order("Phường Ba Đình", "Hà Nội")
		s.want(200, "POST", o.path("/waybills"), strings.Replace(o.booking(uuid.New(), 2, ""), `"carrier":"ghn"`, `"carrier":"ghtk"`, 1)).now(t, &o)
		return o
	}
	o := book()
	status := func(number int, word, want string) {
		t.Helper()
		s.ghtk.Move(o.Fulfillments[0].TrackingNumber, number)
		s.follow(&o)
		if f := o.Fulfillments[0]; f.DeliveryStatus != want || f.Waybill == nil || f.Waybill.Status != word {
			t.Errorf("%d at GHTK is %s here, want %s: %+v", number, f.DeliveryStatus, want, f.Waybill)
		}
	}
	due := func() bool { return get[bool](t, s.app, `SELECT coalesce(max(check_at) <= now(), false) FROM waybill`) }

	status(4, "delivering", "in_transit")
	status(77, "ghtk_77", "in_transit") // One that GHTK came up with later.
	for kind, report := range map[string]string{"application/json": `{"label_id":%q,"status_id":5}`, "application/x-www-form-urlencoded": `label_id=%s&status_id=5`} {
		s.app.exec(t, `UPDATE waybill SET check_at = now() + interval '1 hour'`)
		res, err := http.Post(s.app.url+"/carriers/ghtk?hash=x", kind, strings.NewReader(fmt.Sprintf(report, o.Fulfillments[0].TrackingNumber)))
		if err != nil {
			t.Fatal(err)
		}
		_ = res.Body.Close()
		if res.StatusCode != 200 || !due() {
			t.Errorf("a report as %s: %s", kind, res.Status)
		}
	}
	status(5, "delivered", "delivered")
	s.app.exec(t, `UPDATE waybill SET test = false`)
	s.app.browser(t).says(200, "POST", "/v1/store/orders/lookup", fmt.Sprintf(`{"number":%q,"phone":"0901234567"}`, o.Number), `"trackingUrl":"https://i.ghtk.vn/S1.A1.2001297581"`)

	o = book()
	status(20, "returning", "refused")
	if len(o.Returns) != 1 {
		t.Errorf("%d returns, want one", len(o.Returns))
	}
	o = book()
	status(13, "compensated", "in_transit")
	if !o.has("order_waybill_problem") {
		t.Error("nobody hears that GHTK lost the parcel")
	}
	o = book()
	s.ghtk.Move(o.Fulfillments[0].TrackingNumber, 7) // They couldn't pick it up, and gave up.
	s.follow(&o)
	if f := o.Fulfillments[0]; f.Waybill != nil || !o.has("order_waybill_cancelled") {
		t.Errorf("after GHTK gave up: %+v", f)
	}
}
