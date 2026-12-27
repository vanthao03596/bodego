package main

import (
	"fmt"
	"strings"
	"testing"
	"time"
	"uuid"

	"github.com/vanthao03596/tanstack-admin/api/internal/config"
)

type storeCart struct {
	ID                                                             string
	TaxIncluded                                                    bool
	Count, Subtotal, DiscountTotal, ShippingTotal, TaxTotal, Total int64
	ShippingID                                                     int64
	Codes                                                          []string
	Lines                                                          []struct {
		ID, Quantity, UnitPrice, Discount int64
		Available                         *int64
	}
	Details                struct{ Name, Phone, City string }
	Notice                 string
	InStock, NeedsShipping bool
}

type storeOrder struct {
	Number, PaymentMethod string
	Paid                  bool
	PlacedAt              time.Time
	PayBy                 *time.Time
	Due, Total            int64
	Address               map[string]string
	Lines                 []struct{ Quantity int64 }
	Parcels               []struct{ Carrier, Status string }
}

// openWebsite puts the product of openShop on sale on the website, and returns
// staff, a customer and the product.
func openWebsite(t *testing.T, change ...func(*config.Shop)) (staff, visitor *browser, p productDetail) {
	t.Helper()
	app := newTestApp(t, change...)
	staff, p, _ = openShopIn(t, app)
	visitor = app.browser(t)
	visitor.want(503, "GET", "/v1/store/products", "")
	var website ref
	staff.want(201, "POST", "/v1/channels", `{"name":"Website"}`).decode(t, &website)
	visitor.want(404, "GET", "/v1/store/products/tee", "")
	staff.want(200, "POST", fmt.Sprintf("/v1/channels/%d/publish-all", website.ID), "")
	return staff, visitor, p
}

const receiver = `{"name":"Nguyễn Thị An","phone":"0901 234 567","address1":"12 Trần Phú","ward":"Phường Ba Đình","city":"Hà Nội","note":"gọi trước"}`

func TestStorefrontProducts(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	type listing struct {
		Total int
		Items []struct {
			Handle  string
			Price   int64
			Ranges  bool
			SoldOut bool
		}
		Facets []struct{ Name string }
	}
	list := func(query string) (l listing) {
		t.Helper()
		visitor.want(200, "GET", "/v1/store/products?"+query, "").decode(t, &l)
		return l
	}
	all := list("")
	if all.Total != 1 || all.Items[0].Price != 100_000 || !all.Items[0].Ranges || all.Items[0].SoldOut || len(all.Facets) != 1 {
		t.Fatalf("all: %+v", all)
	}
	// L is sold out, so nobody who looks for L should find this product.
	for query, want := range map[string]int{
		"values=Size:M": 1, "values=Size:L": 0, "values=Size:L&values=Size:M": 1, "values=Size:M&values=Color:Red": 0,
		"q=TEE": 1, "q=nothing": 0, "sort=price": 1, "sort=price-desc": 1, "sort=newest": 1, "page=2": 1,
	} {
		if got := list(query); got.Total != want {
			t.Errorf("%s: %d products, want %d", query, got.Total, want)
		}
	}
	visitor.want(404, "GET", "/v1/store/products?category=no-such", "")
	visitor.want(200, "GET", "/v1/store/shop", "")

	var one struct {
		Variants []struct {
			OptionValues []string
			Available    *int64
		}
	}
	visitor.want(200, "GET", "/v1/store/products/"+all.Items[0].Handle, "").decode(t, &one)
	if len(one.Variants) != 2 || *one.Variants[0].Available != 10 || *one.Variants[1].Available != 0 {
		t.Errorf("product: %+v", one)
	}
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"draft"}`)
	visitor.want(404, "GET", "/v1/store/products/"+all.Items[0].Handle, "")
	if got := list(""); got.Total != 0 {
		t.Errorf("a draft is on sale: %+v", got)
	}
}

func TestStorefrontOrder(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	m, l := p.Variants[0].ID, p.Variants[1].ID
	staff.want(201, "POST", "/v1/discounts", `{"title":"Ten","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,"startsAt":"2020-01-01T00:00:00Z","codes":["TEN"]}`)
	staff.want(201, "POST", "/v1/discounts", `{"title":"Old","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,"startsAt":"2020-01-01T00:00:00Z","endsAt":"2020-02-01T00:00:00Z","codes":["OLD"]}`)

	refused := func(status int, method, path, body, says string) {
		t.Helper()
		if res := visitor.want(status, method, path, body); !strings.Contains(res.body, says) {
			t.Errorf("%s %s: %s, want it to say %q", method, path, res.body, says)
		}
	}
	refused(409, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, l), "hết hàng")
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":2}`, m)).decode(t, &c)
	// The cheapest delivery is chosen before there is an address. Tax is 10%.
	if c.Count != 2 || c.Subtotal != 200_000 || c.ShippingTotal != 30_000 || c.TaxTotal != 20_000 || c.Total != 250_000 || c.ShippingID == 0 || !c.InStock {
		t.Fatalf("cart: %+v", c)
	}
	path := "/v1/store/carts/" + c.ID
	refused(409, "POST", path+"/lines", fmt.Sprintf(`{"variantId":%d,"quantity":9}`, m), "Chỉ còn 10 chiếc")
	visitor.want(422, "PATCH", fmt.Sprintf("%s/lines/%d", path, c.Lines[0].ID), `{"quantity":11}`)
	visitor.want(200, "PATCH", fmt.Sprintf("%s/lines/%d", path, c.Lines[0].ID), `{"quantity":3}`).decode(t, &c)
	if c.Count != 3 {
		t.Errorf("after three: %+v", c)
	}
	refused(422, "POST", path+"/codes", `{"code":"nope"}`, "Không có mã này")
	refused(422, "POST", path+"/codes", `{"code":"old"}`, "hết hạn")
	visitor.want(200, "POST", path+"/codes", `{"code":"ten"}`).decode(t, &c)
	if len(c.Codes) != 1 || c.DiscountTotal != 30_000 {
		t.Errorf("with a code: %+v", c)
	}
	visitor.want(200, "DELETE", path+"/codes/TEN", "").decode(t, &c)
	if len(c.Codes) != 0 || c.DiscountTotal != 0 {
		t.Errorf("without the code: %+v", c)
	}
	visitor.want(200, "PUT", path+"/details", `{"name":"Nguyễn Thị An","phone":"09","address1":"","ward":"","city":"Hà Nội","note":""}`).decode(t, &c)
	if c.Details.Name != "Nguyễn Thị An" || c.Details.City != "Hà Nội" {
		t.Errorf("details: %+v", c.Details)
	}

	order := func(details string, total int64) string {
		return fmt.Sprintf(`{"details":%s,"paymentMethod":"bank_transfer","total":%d}`, details, total)
	}
	refused(422, "POST", path+"/order", order(strings.Replace(receiver, "Phường Ba Đình", " ", 1), c.Total), "Chọn phường")
	refused(422, "POST", path+"/order", order(strings.Replace(receiver, "0901 234 567", "12", 1), c.Total), "số điện thoại")
	refused(422, "POST", path+"/order", order(strings.Replace(receiver, "0901 234 567", "0901 234 5678", 1), c.Total), "thừa số")
	refused(409, "POST", path+"/order", order(receiver, c.Total-1), "Tổng tiền vừa thay đổi")
	refused(409, "POST", path+"/order", order(strings.Replace(receiver, "{", `{"shippingId":999,`, 1), c.Total), "Cách giao bạn chọn")
	visitor.want(200, "PUT", path+"/details", `{"name":"A\u0000n","phone":"","address1":"","ward":"","city":"","note":""}`)
	visitor.want(404, "GET", path+"/order", "")
	var o, again storeOrder
	visitor.want(200, "POST", path+"/order", order(receiver, c.Total)).decode(t, &o)
	visitor.want(200, "POST", path+"/order", order(receiver, c.Total)).decode(t, &again)
	if o.Number == "" || o.Number != again.Number || o.Paid || o.Due != c.Total || o.PaymentMethod != "bank_transfer" || o.Lines[0].Quantity != 3 ||
		o.Address["last_name"] != "Nguyễn Thị" || o.Address["first_name"] != "An" || o.Address["phone"] != "+84901234567" {
		t.Errorf("order: %+v, again: %+v", o, again)
	}
	visitor.want(200, "GET", path+"/order", "")
	visitor.want(404, "GET", path, "")
	visitor.want(404, "POST", path+"/lines", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, m))

	// Looking it up takes the number and the phone, and doesn't show the street.
	number := strings.TrimPrefix(o.Number, "#")
	again = storeOrder{}
	visitor.want(200, "POST", "/v1/store/orders/lookup", fmt.Sprintf(`{"number":%q,"phone":"0901.234.567"}`, number)).decode(t, &again)
	if again.Number != o.Number || again.Address["city"] != "Hà Nội" || again.Address["address1"] != "" || again.Address["phone"] != "" {
		t.Errorf("lookup: %+v", again)
	}
	for range 10 {
		refused(404, "POST", "/v1/store/orders/lookup", fmt.Sprintf(`{"number":%q,"phone":"0901234568"}`, number), "Không tìm thấy đơn")
	}
	visitor.want(429, "POST", "/v1/store/orders/lookup", fmt.Sprintf(`{"number":%q,"phone":"0901234567"}`, number))
}

func TestStorefrontCartKeepsUp(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":2}`, p.Variants[0].ID)).decode(t, &c)
	path := "/v1/store/carts/" + c.ID

	// A code that stops fitting leaves the cart, and says so.
	staff.want(201, "POST", "/v1/discounts", `{"title":"Two","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,"minSubtotal":200000,"startsAt":"2020-01-01T00:00:00Z","codes":["TWO"]}`)
	visitor.want(200, "POST", path+"/codes", `{"code":"TWO"}`)
	visitor.want(200, "PATCH", fmt.Sprintf("%s/lines/%d", path, c.Lines[0].ID), `{"quantity":1}`).decode(t, &c)
	if len(c.Codes) != 0 || !strings.Contains(c.Notice, "Đã bỏ mã TWO") {
		t.Errorf("below the minimum: %+v", c)
	}
	visitor.want(422, "POST", path+"/codes", `{"code":"TWO"}`)
	visitor.want(200, "PATCH", fmt.Sprintf("%s/lines/%d", path, c.Lines[0].ID), `{"quantity":2}`)

	// Something that isn't delivered can be ordered without a way to deliver it.
	if _, err := staff.app.pool.Exec(t.Context(), `UPDATE inventory_item SET requires_shipping = false`); err != nil {
		t.Fatal(err)
	}
	c = storeCart{}
	visitor.want(200, "GET", path, "").decode(t, &c)
	if c.NeedsShipping || c.ShippingTotal != 0 {
		t.Errorf("nothing to deliver: %+v", c)
	}
	if _, err := staff.app.pool.Exec(t.Context(), `UPDATE inventory_item SET requires_shipping = true`); err != nil {
		t.Fatal(err)
	}
	if _, err := staff.app.pool.Exec(t.Context(), `UPDATE stock_level SET available = 1`); err != nil {
		t.Fatal(err)
	}
	visitor.want(200, "GET", path, "").decode(t, &c)
	if c.InStock || *c.Lines[0].Available != 1 {
		t.Errorf("sold in the meantime: %+v", c)
	}
	if res := visitor.want(409, "POST", path+"/order", fmt.Sprintf(`{"details":%s,"paymentMethod":"cod","total":%d}`, receiver, c.Total)); !strings.Contains(res.body, "hết hàng") {
		t.Error(res.body)
	}
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"archived"}`)
	c = storeCart{}
	visitor.want(200, "GET", path, "").decode(t, &c)
	if len(c.Lines) != 0 || !strings.Contains(c.Notice, "ngừng bán") {
		t.Errorf("off sale: %+v", c)
	}
	// A draft that staff are writing isn't a customer's cart.
	if _, err := staff.app.pool.Exec(t.Context(), `UPDATE cart SET draft = true`); err != nil {
		t.Fatal(err)
	}
	visitor.want(404, "GET", path, "")
}

// Customers see when an unpaid transfer gets their order cancelled, and only then.
func TestStorefrontPayBy(t *testing.T) {
	for _, within := range []time.Duration{0, 90 * time.Minute} {
		t.Run(within.String(), func(t *testing.T) {
			staff, visitor, p := openWebsite(t, func(s *config.Shop) { s.CancelUnpaidAfter = within })
			var shop struct{ PayWithin int64 }
			if visitor.want(200, "GET", "/v1/store/shop", "").decode(t, &shop); shop.PayWithin != int64(within/time.Minute) {
				t.Errorf("shop: %+v", shop)
			}
			order := func(method string) (path string, o storeOrder) {
				var c storeCart
				visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, p.Variants[0].ID)).decode(t, &c)
				path = "/v1/store/carts/" + c.ID + "/order"
				visitor.want(200, "POST", path, fmt.Sprintf(`{"details":%s,"paymentMethod":%q,"total":%d}`, receiver, method, c.Total)).decode(t, &o)
				return path, o
			}
			if _, cod := order("cod"); cod.PayBy != nil {
				t.Errorf("cash on delivery: %+v", cod)
			}
			path, o := order("bank_transfer")
			if within == 0 {
				if o.PayBy != nil {
					t.Errorf("never cancelled, but pay by %v", o.PayBy)
				}
				return
			}
			if o.PayBy == nil || !o.PayBy.Equal(o.PlacedAt.Add(within)) {
				t.Fatalf("pay by %v, placed at %v", o.PayBy, o.PlacedAt)
			}
			var list struct{ Items []struct{ ID int64 } }
			staff.want(200, "GET", "/v1/orders?q="+strings.TrimPrefix(o.Number, "#"), "").decode(t, &list)
			staff.want(200, "POST", fmt.Sprintf("/v1/orders/%d/payments", list.Items[0].ID), fmt.Sprintf(`{"key":"%s","amount":%d,"gateway":"bank_transfer"}`, uuid.New(), o.Due))
			o = storeOrder{}
			if visitor.want(200, "GET", path, "").decode(t, &o); o.PayBy != nil || !o.Paid {
				t.Errorf("after paying: %+v", o)
			}
		})
	}
}
