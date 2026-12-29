package main

import (
	"bytes"
	"fmt"
	"slices"
	"strings"
	"testing"
	"uuid"

	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/config"
	"github.com/vanthao03596/bodego/api/internal/ghn"
	"github.com/vanthao03596/bodego/api/internal/ghn/ghntest"
	"github.com/vanthao03596/bodego/api/internal/secret"
	"github.com/vanthao03596/bodego/api/internal/store"
)

type ghnOrder struct {
	orderDetail
	Fulfillments []struct {
		ID                                      int64
		Carrier, TrackingNumber, DeliveryStatus string
		Waybill                                 *struct {
			Code, Status string
			Test         bool
			COD, Fee     int64
			ExpectedAt   string
		}
	}
}

type ghnOptions struct {
	Usable, Test, ByName bool
	Ward                 *struct {
		ID             int64
		Name, Province string
	}
	Wards []struct {
		ID   int64
		Name string
	}
	Locations []int64
	Weights   []struct{ LineID, Weight int64 }
}

// ghnShop is a shop that is connected to a GHN that only pretends.
type ghnShop struct {
	*browser
	ghn      *ghntest.Server
	service  *ghn.Service
	product  productDetail
	location int64
}

func openGHNShop(t *testing.T) ghnShop {
	t.Helper()
	server, key := ghntest.New(t), bytes.Repeat([]byte("k"), 32)
	app := newTestApp(t, func(c *config.Config) { c.SecretsKey, c.GHNURL = key, server.URL })
	b, p, location := openShopIn(t, app)
	secrets, err := secret.NewBox(key)
	if err != nil {
		t.Fatal(err)
	}
	s := ghnShop{b, server, ghn.New(app.pool, &store.Store{DB: app.pool}, app.url, secrets, server.URL), p, location.ID}
	b.want(200, "PUT", "/v1/ghn-settings", s.connection(ghntest.Key, ghntest.Shop))
	return s
}

func (s ghnShop) connection(token string, shop int64) string {
	return fmt.Sprintf(`{"token":%q,"inspection":"CHOTHUHANG","length":20,"width":15,"height":10,"pickups":[{"locationId":%d,"shopId":%d}]}`, token, s.location, shop)
}

// order places one for an address, with two of the product.
func (s ghnShop) order(ward, city string) (o ghnOrder) {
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
func (r response) now(t *testing.T, o *ghnOrder) {
	t.Helper()
	*o = ghnOrder{}
	r.decode(t, o)
}

func (o ghnOrder) path(action string) string { return fmt.Sprintf("/v1/orders/%d%s", o.ID, action) }

const ghnParcel = `"parcel":{"weight":450,"length":20,"width":15,"height":10,"inspection":"CHOTHUHANG","cod":250000,"insurance":0,"note":"Gọi trước"%s}`

// booking ships some of what the order has left.
func (o ghnOrder) booking(key uuid.UUID, quantity int, more string) string {
	lot := o.FulfillmentOrders[0]
	return fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":%d}],`+ghnParcel+`}`, key, lot.ID, lot.Lines[0].ID, quantity, more)
}

func (s ghnShop) book(o *ghnOrder) {
	s.t.Helper()
	s.want(200, "POST", o.path("/ghn"), o.booking(uuid.New(), 2, "")).now(s.t, o)
}

// follow has the shop ask GHN about every parcel now.
func (s ghnShop) follow(o *ghnOrder) {
	s.t.Helper()
	s.app.exec(s.t, `UPDATE ghn_waybill SET check_at = now() WHERE check_at IS NOT NULL`)
	if err := ghn.NewFollowWorker(s.service).Work(s.t.Context(), &river.Job[ghn.FollowArgs]{}); err != nil {
		s.t.Fatal(err)
	}
	s.want(200, "GET", o.path(""), "").now(s.t, o)
}

func (o ghnOrder) has(event string) bool {
	return slices.ContainsFunc(o.Events, func(e struct {
		Type  string
		Actor *string
	}) bool {
		return e.Type == event
	})
}

func TestConnectGHN(t *testing.T) {
	s := openGHNShop(t)
	var c struct {
		Connected, Test, Available       bool
		Token, Problem, ReportTo, Length string
		Pickups                          []struct {
			LocationID, ShopID int64
			Name, Address      string
		}
	}
	got := s.want(200, "GET", "/v1/ghn-settings", "")
	if strings.Contains(got.body, ghntest.Key) {
		t.Error("the token left the server again")
	}
	got.body = strings.ReplaceAll(got.body, `"length":20`, `"length":"20"`)
	got.decode(t, &c)
	if !c.Connected || !c.Test || !c.Available || c.Token != "••••shop" || c.ReportTo != s.app.url+"/carriers/ghn" || len(c.Pickups) != 1 || c.Pickups[0].Name != "Kho Cầu Giấy" {
		t.Errorf("connected: %+v", c)
	}
	if sealed := get[[]byte](t, s.app, `SELECT token FROM ghn_connection`); bytes.Contains(sealed, []byte(ghntest.Key)) {
		t.Error("the token is in the database as it is")
	}
	if n := get[int](t, s.app, `SELECT count(*) FROM ghn_ward`); n != 9 {
		t.Errorf("%d wards, want those in use", n)
	}

	s.says(200, "POST", "/v1/ghn-settings/shops", `{"token":""}`, "Kho Cầu Giấy")
	if got := s.do("POST", "/v1/ghn-settings/shops", `{"token":""}`); strings.Contains(got.body, "Kho cũ") {
		t.Error("a place that GHN has closed can be chosen")
	}
	s.says(422, "POST", "/v1/ghn-settings/shops", `{"token":"other"}`, "GHN không nhận token này")
	s.says(422, "PUT", "/v1/ghn-settings", s.connection("", ghntest.Shop+1), "Chọn nơi GHN lấy hàng")
	s.want(200, "PUT", "/v1/ghn-settings", strings.Replace(s.connection("", ghntest.Shop), "CHOTHUHANG", "KHONGCHOXEMHANG", 1))

	// What staff chose for a ward stays when GHN's list is read again, and a problem shows.
	s.ghn.Rename("Hà Nội", "Phường Ba Đình", "Phường Ba Đình Mới")
	s.says(200, "POST", "/v1/ghn-settings/check", "", `"problem":""`)
	if n := get[int](t, s.app, `SELECT count(*) FROM ghn_ward WHERE name LIKE 'Phường Ba Đình%'`); n != 1 {
		t.Errorf("%d wards with the name", n)
	}
	s.ghn.Down(true)
	s.says(200, "POST", "/v1/ghn-settings/check", "", `"problem":"failed"`)
	s.says(409, "POST", "/v1/ghn-settings/shops", `{"token":""}`, "GHN chưa trả lời")
	s.ghn.Down(false)

	s.app.staff(t, "packer", "orders.ship").want(403, "GET", "/v1/ghn-settings", "")
	s.want(204, "DELETE", "/v1/ghn-settings", "")
	s.says(200, "GET", "/v1/ghn-settings", "", `"connected":false`)
	o := s.order("Phường Hoàn Kiếm", "Hà Nội")
	s.says(200, "GET", o.path("/ghn"), "", `"usable":false`)
	s.says(409, "POST", o.path("/ghn"), o.booking(uuid.New(), 2, ""), "chưa có nơi lấy hàng")
}

func TestGHNNeedsAKeyForItsToken(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	b.says(200, "GET", "/v1/ghn-settings", "", `"available":false`)
	b.says(409, "POST", "/v1/ghn-settings/shops", `{"token":"x"}`, "SECRETS_KEY")
}

func TestShipWithGHN(t *testing.T) {
	s := openGHNShop(t)
	o := s.order("P. Ba Đình", "TP. Hà Nội")
	packer := s.app.staff(t, "packer", "orders.view", "orders.ship")

	var options ghnOptions
	packer.want(200, "GET", o.path("/ghn"), "").decode(t, &options)
	if !options.Usable || !options.Test || !options.ByName || options.Ward == nil || options.Ward.Name != "Phường Ba Đình" || len(options.Wards) != 0 ||
		len(options.Locations) != 1 || options.Locations[0] != s.location || len(options.Weights) != 1 || options.Weights[0].Weight != 200 {
		t.Errorf("options: %+v", options)
	}

	key := uuid.New()
	packer.says(200, "POST", o.path("/ghn/preview"), strings.Replace(o.booking(key, 1, ""), fmt.Sprintf(`"key":"%s",`, key), "", 1), `"fee":22000`)
	if s.ghn.Previews() != 1 || len(s.ghn.Waybills()) != 0 {
		t.Error("a preview made a waybill")
	}
	packer.want(200, "POST", o.path("/ghn"), o.booking(key, 1, ""))
	packer.want(200, "POST", o.path("/ghn"), o.booking(key, 1, "")).now(t, &o) // A double click.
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
	code := "/ghn/" + made[0].Code

	packer.says(200, "POST", o.path(code+"/label"), `{"size":"a5"}`, s.ghn.URL+"/a5/public-api/printA5?token=print-"+made[0].Code)
	tracking := fmt.Sprintf("/fulfillments/%d", parcel.ID)
	packer.says(409, "PATCH", o.path(tracking), `{"carrier":"GHTK","trackingNumber":"S1"}`, "do GHN cấp")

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
		return fmt.Sprintf(`{"key":"%s","fulfillmentId":%d,`+ghnParcel+`}`, uuid.New(), parcel.ID, "")
	}
	packer.want(404, "POST", other.path("/ghn"), again())
	packer.want(200, "POST", o.path("/ghn"), again()).now(t, &o)
	if w := o.Fulfillments[0].Waybill; w == nil || w.Code != "LTEST2" || o.Fulfillments[0].TrackingNumber != "LTEST2" || o.Fulfillments[0].Carrier != "GHN" || !o.has("order_waybill_created") {
		t.Errorf("after another waybill: %+v", o.Fulfillments[0])
	}
	packer.says(409, "POST", o.path("/ghn"), again(), "đã gửi đi rồi")

	// Once GHN has picked it up, it stays.
	s.ghn.Move("LTEST2", "storing")
	packer.says(409, "POST", o.path("/ghn/LTEST2/cancel"), "", "không cho hủy")
}

func TestGHNRefuses(t *testing.T) {
	s := openGHNShop(t)
	o := s.order("Phường Ba Đình", "Hà Nội")

	// Nothing ships when GHN doesn't take the parcel, or doesn't answer.
	s.want(200, "PATCH", o.path(""), `{"email":"","phone":"0901234567","shippingAddress":{"first_name":"Lan","last_name":"Nguyễn","phone":"+842412345678","address1":"5 Kim Mã","ward":"Phường Ba Đình","city":"Hà Nội","country":"VN"},"billingAddress":null,"note":""}`)
	s.says(409, "POST", o.path("/ghn"), o.booking(uuid.New(), 2, ""), "GHN không nhận: Số điện thoại người nhận không hợp lệ")
	s.app.exec(t, `UPDATE orders SET shipping_address = shipping_address || '{"phone": ""}' WHERE id = $1`, o.ID)
	s.ghn.Down(true)
	s.says(409, "POST", o.path("/ghn"), o.booking(uuid.New(), 2, ""), "GHN chưa trả lời")
	s.ghn.Down(false)
	s.says(409, "POST", o.path("/ghn"), o.booking(uuid.New(), 3, ""), "đã gửi đi rồi")
	s.want(422, "POST", o.path("/ghn"), strings.Replace(o.booking(uuid.New(), 2, ""), `"weight":450`, `"weight":50001`, 1))
	if n := get[int](t, s.app, `SELECT count(*) FROM fulfillment`); n != 0 || len(s.ghn.Waybills()) != 0 {
		t.Fatalf("%d parcels and %d waybills after errors", n, len(s.ghn.Waybills()))
	}

	// Someone else ships the products while GHN makes the waybill.
	s.ghn.During(func() {
		shipped := o.orderDetail
		s.ship(&shipped, 2)
	})
	s.want(409, "POST", o.path("/ghn"), o.booking(uuid.New(), 2, ""))
	if made := s.ghn.Waybills(); len(made) != 1 || made[0].Status != "cancel" {
		t.Errorf("GHN still picks up: %+v", made)
	}

	// Heavy parcels go with another service, which wants to know each item.
	heavy := s.order("Phường Ba Đình", "Hà Nội")
	s.want(200, "POST", heavy.path("/ghn"), strings.Replace(heavy.booking(uuid.New(), 2, ""), `"weight":450`, `"weight":20000`, 1))

	collected := s.order("Phường Ba Đình", "Hà Nội")
	s.app.exec(t, `UPDATE fulfillment_order SET delivery_method = 'pickup' WHERE order_id = $1`, collected.ID)
	s.want(409, "POST", collected.path("/ghn"), collected.booking(uuid.New(), 2, ""))
	abroad := s.order("Phường Ba Đình", "Hà Nội")
	s.app.exec(t, `UPDATE orders SET shipping_address = shipping_address || '{"country": "SG"}' WHERE id = $1`, abroad.ID)
	s.says(409, "POST", abroad.path("/ghn"), abroad.booking(uuid.New(), 2, ""), "trong Việt Nam")
}

func TestStaffChooseAWardOnce(t *testing.T) {
	s := openGHNShop(t)
	o := s.order("Xã Tân Thanh", "Tây Ninh") // Tân Thành or Tân Thạnh.
	var options ghnOptions
	s.want(200, "GET", o.path("/ghn"), "").decode(t, &options)
	if options.Ward != nil || options.ByName || len(options.Wards) != 3 {
		t.Fatalf("options: %+v", options)
	}
	s.says(422, "POST", o.path("/ghn"), o.booking(uuid.New(), 2, ""), "parcel.wardId")
	hanoi := get[int64](t, s.app, `SELECT id FROM ghn_ward WHERE name = 'Phường Ba Đình'`)
	s.want(422, "POST", o.path("/ghn"), o.booking(uuid.New(), 2, fmt.Sprintf(`,"wardId":%d`, hanoi)))
	thanh := options.Wards[slices.IndexFunc(options.Wards, func(w struct {
		ID   int64
		Name string
	}) bool {
		return w.Name == "Xã Tân Thành"
	})].ID
	s.want(200, "POST", o.path("/ghn"), o.booking(uuid.New(), 2, fmt.Sprintf(`,"wardId":%d`, thanh)))

	next := s.order("xã tân thanh", "Tỉnh Tây Ninh")
	s.want(200, "GET", next.path("/ghn"), "").decode(t, &options)
	if options.Ward == nil || options.Ward.ID != thanh || options.ByName || len(options.Wards) != 3 {
		t.Errorf("the next address there: %+v", options)
	}
	s.want(200, "POST", next.path("/ghn"), next.booking(uuid.New(), 2, ""))
	for _, w := range s.ghn.Waybills() {
		if w.Body["to_ward_name"] != "Xã Tân Thành" || w.Body["to_province_name"] != "Tỉnh Tây Ninh" {
			t.Errorf("it goes to %v, %v", w.Body["to_ward_name"], w.Body["to_province_name"])
		}
	}
}

func TestFollowGHN(t *testing.T) {
	s := openGHNShop(t)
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
	if open := get[bool](t, s.app, `SELECT check_at IS NOT NULL FROM ghn_waybill`); open {
		t.Error("the shop keeps asking about a parcel that has arrived")
	}

	// Customers can follow it on GHN's page, which doesn't have those of a test account.
	lookup := fmt.Sprintf(`{"number":%q,"phone":"0901234567"}`, o.Number)
	visitor := s.app.browser(t)
	visitor.says(200, "POST", "/v1/store/orders/lookup", lookup, `"trackingUrl":""`)
	s.app.exec(t, `UPDATE ghn_waybill SET test = false`)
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
	s.app.exec(t, `UPDATE ghn_waybill SET code = 'OTHER', check_at = now() WHERE code = 'LTEST2'`)
	s.follow(&o)
	if rests := get[bool](t, s.app, `SELECT check_at > now() + interval '20 hours' FROM ghn_waybill WHERE code = 'OTHER'`); !rests {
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
	s := openGHNShop(t)
	o := s.order("Phường Ba Đình", "Hà Nội")
	s.book(&o)
	due := func() bool { return get[bool](t, s.app, `SELECT check_at <= now() FROM ghn_waybill`) }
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
