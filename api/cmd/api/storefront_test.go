package main

import (
	"fmt"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/config"
)

type storeCart struct {
	ID                                                             string
	Count, Subtotal, DiscountTotal, ShippingTotal, TaxTotal, Total int64
	ShippingID                                                     int64
	FreeFrom                                                       *int64
	Codes                                                          []string
	Lines                                                          []struct {
		ID, Quantity, UnitPrice, Discount int64
		Available                         int64
	}
	Details                struct{ Name, Phone, City, State, Postcode string }
	Problems               []struct{ Field, Message string }
	Notice                 string
	InStock, NeedsShipping bool
}

type storeOrder struct {
	Number, PaymentMethod string
	Paid                  bool
	PlacedAt              time.Time
	PayBy                 *time.Time
	Due, Total            int64
	Address               struct {
		Name, Phone, Country string
		Lines                []string
	}
	Lines   []struct{ Quantity int64 }
	Parcels []struct {
		Number int64
		Status string
		storePart
	}
	ToSend  *storePart
	Shipped bool
}

type storePart struct {
	Due   int64
	Items []struct {
		Line     int
		Quantity int64
	}
}

// openWebsite puts the product of openShop on sale on the website, and returns
// staff, a customer and the product.
func openWebsite(t *testing.T, change ...func(*config.Config)) (staff, visitor *browser, p productDetail) {
	t.Helper()
	app := newTestApp(t, change...)
	staff, p, _ = openShopIn(t, app)
	visitor = app.browser(t)
	visitor.want(404, "GET", "/v1/store/products/tee", "")
	staff.want(200, "POST", "/v1/channels/1/publish-all", "") // The website's, which every shop starts with.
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
	staff.app.exec(t, `UPDATE product_option SET name = 'Size: 100%'`)
	if got := list("values=" + url.QueryEscape("Size%3A 100%25:M")); got.Total != 1 {
		t.Errorf("an option with a colon in its name: %+v", got)
	}

	var one struct {
		Variants []struct {
			OptionValues []string
			Available    int64
		}
	}
	visitor.want(200, "GET", "/v1/store/products/"+all.Items[0].Handle, "").decode(t, &one)
	if len(one.Variants) != 2 || one.Variants[0].Available != 10 || one.Variants[1].Available != 0 {
		t.Errorf("product: %+v", one)
	}
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"draft"}`)
	visitor.want(404, "GET", "/v1/store/products/"+all.Items[0].Handle, "")
	if got := list(""); got.Total != 0 {
		t.Errorf("a draft is on sale: %+v", got)
	}
}

// Customers see one size, and not two, when products write it in upper and in lower case.
func TestStorefrontSpellings(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	for _, title := range []string{"Hat", "Cap"} {
		staff.want(201, "POST", "/v1/products", strings.NewReplacer(`"Tee"`, `"`+title+`"`, `"tee"`, `"`+strings.ToLower(title)+`"`, "TEE-", title+"-", `"Size"`, `"size"`, `"M"`, `"m"`, `"tracked":true`, `"tracked":false`).Replace(product))
	}
	staff.want(200, "POST", "/v1/channels/1/publish-all", "")
	var facets []struct {
		Name   string
		Useful bool
		Values []struct{ Name string }
	}
	visitor.want(200, "GET", "/v1/store/facets", "").decode(t, &facets)
	// As most of them write it.
	if got := fmt.Sprint(facets); got != "[{size true [{m} {L}]}]" {
		t.Errorf("to filter by: %s", got)
	}
	// Tee has no L left.
	for query, want := range map[string]int{
		"Size:M": 3, "Size:m": 3, "size:M": 3, "SIZE:%20m": 3, "size:l": 2, "Size:M&values=size:m": 3, "size:m&values=Size:L": 3, "size:xl": 0, "size:m&values=Color:m": 0,
	} {
		var list struct{ Total int }
		visitor.want(200, "GET", "/v1/store/products?values="+query, "").decode(t, &list)
		if list.Total != want {
			t.Errorf("%s: %d products, want %d", query, list.Total, want)
		}
	}
}

// The website asks for a list and for what it can be filtered by separately.
func TestStorefrontListsInParts(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	staff.want(201, "POST", "/v1/products", strings.NewReplacer(`"Tee"`, `"Hat"`, `"tee"`, `"hat"`, "TEE-", "HAT-").Replace(product))
	staff.want(200, "POST", "/v1/channels/1/publish-all", "")
	type facet struct {
		Name   string
		Values []struct{ Name string }
	}
	type listing struct {
		Items            []struct{ Handle string }
		Total, PageCount int
		Facets           []facet
	}
	var whole, without, after listing
	visitor.want(200, "GET", "/v1/store/products?values=Size:M", "").decode(t, &whole)
	visitor.want(200, "GET", "/v1/store/products?noFacets=true", "").decode(t, &without)
	var facets []facet
	visitor.want(200, "GET", "/v1/store/facets", "").decode(t, &facets)
	if len(facets) != 1 || facets[0].Name != "Size" || !reflect.DeepEqual(facets, whole.Facets) {
		t.Errorf("the facets alone: %+v, in the list: %+v", facets, whole.Facets)
	}
	if without.Total != 2 || len(without.Items) != 2 || len(without.Facets) != 0 {
		t.Errorf("without facets: %+v", without)
	}
	visitor.want(200, "GET", "/v1/store/facets?q=khongco", "").decode(t, &facets)
	if len(facets) != 0 {
		t.Errorf("of a search that finds nothing: %+v", facets)
	}
	visitor.want(404, "GET", "/v1/store/facets?collection=khongco", "")
	visitor.want(200, "GET", "/v1/store/products?pageSize=1&page=3", "").decode(t, &after)
	if after.Total != 2 || after.PageCount != 2 || len(after.Items) != 0 {
		t.Errorf("after the last page: %+v", after)
	}
	var handles []string
	visitor.want(200, "GET", "/v1/store/handles", "").decode(t, &handles)
	if slices.Sort(handles); !slices.Equal(handles, []string{"hat", "tee"}) {
		t.Errorf("handles: %q", handles)
	}
}

// Bò and Bơ are the same without accents, and 日本 has no letters for an address at all.
func TestCategoriesHaveTheirOwnAddresses(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	staff.want(201, "POST", "/v1/categories", `{"name":"Bò"}`)
	for name, slug := range map[string]string{"Bơ": "bo-%d", "日本": "%d"} {
		var category ref
		staff.want(201, "POST", "/v1/categories", fmt.Sprintf(`{"name":%q}`, name)).decode(t, &category)
		staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"categoryId":%d}`, category.ID))
		slug = fmt.Sprintf(slug, category.ID)
		var product struct{ CategorySlug string }
		visitor.want(200, "GET", "/v1/store/products/tee", "").decode(t, &product)
		var list struct {
			Title string
			Total int
		}
		visitor.want(200, "GET", "/v1/store/products?category="+slug, "").decode(t, &list)
		if product.CategorySlug != slug || list.Title != name || list.Total != 1 {
			t.Errorf("%s has the address %q, which lists %+v", name, product.CategorySlug, list)
		}
	}
}

// The list works out stock and sales itself, and gets prices in another way, so it has to agree with variant_price() and
// with the page of the product.
func TestStorefrontPrices(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	m, l := p.Variants[0].ID, p.Variants[1].ID
	// addList adds a price list with one assignment. Channel and group can be NULL.
	addList := func(currency string, adjustment int, channel, group string, priority int) int64 {
		t.Helper()
		return get[int64](t, staff.app, `WITH l AS (INSERT INTO price_list (name, currency, adjustment_bps) VALUES ('List', $1, $2) RETURNING id)
			INSERT INTO price_list_assignment (price_list_id, channel_id, customer_group_id, priority)
			SELECT id, (SELECT id FROM channel WHERE name = $3), (SELECT id FROM customer_group WHERE name = $4), $5 FROM l RETURNING price_list_id`,
			currency, adjustment, channel, group, priority)
	}
	check := func(what string, price int64, ranges bool) {
		t.Helper()
		var list struct {
			Items []struct {
				Price  int64
				Ranges bool
			}
		}
		visitor.want(200, "GET", "/v1/store/products", "").decode(t, &list)
		if len(list.Items) != 1 || list.Items[0].Price != price || list.Items[0].Ranges != ranges {
			t.Errorf("%s: %+v, want %d and %t", what, list.Items, price, ranges)
		}
		var least, most int64
		if err := staff.app.pool.QueryRow(t.Context(), `SELECT min(x), max(x) FROM (
			SELECT variant_price(v.id, 1, 'VND', (SELECT id FROM channel WHERE name = 'Website'), NULL) AS x FROM product_variant v) v`).Scan(&least, &most); err != nil {
			t.Fatal(err)
		}
		if least != price || (most > least) != ranges {
			t.Errorf("%s: variant_price says %d to %d, want %d and %t", what, least, most, price, ranges)
		}
	}

	staff.app.exec(t, `INSERT INTO channel (name) VALUES ('Shopee')`)
	staff.app.exec(t, `INSERT INTO customer_group (name, min_orders) VALUES ('Friends', NULL), ('Returning', 1)`)
	staff.app.exec(t, `UPDATE product_variant SET price = 100005 WHERE id = $1`, m)
	check("no list", 100_005, true)
	addList("VND", -5000, "", "Friends", 1)
	addList("VND", -5000, "", "Returning", 1)
	addList("VND", -5000, "Website", "Friends", 1)
	check("lists for groups", 100_005, true)
	addList("USD", -5000, "", "", 1)
	check("another currency", 100_005, true)
	addList("VND", -5000, "Shopee", "", 1)
	check("another channel", 100_005, true)
	everyone := addList("VND", -1000, "", "", 50)
	check("a list for everyone, rounded up", 90_005, true) // 90,004.5
	addList("VND", -2000, "", "", 50)
	check("a tie goes to the older one", 90_005, true)
	staff.app.exec(t, `INSERT INTO price_list_price (price_list_id, variant_id, min_qty, price) VALUES ($1, $2, 2, 10)`, everyone, m)
	check("a price for two or more", 90_005, true)
	staff.app.exec(t, `INSERT INTO price_list_price (price_list_id, variant_id, min_qty, price) VALUES ($1, $2, 1, 130000)`, everyone, m)
	check("a price of its own, above the other variant", 108_000, true)
	staff.app.exec(t, `INSERT INTO price_list_price (price_list_id, variant_id, min_qty, price) VALUES ($1, $2, 1, 130000)`, everyone, l)
	check("both the same", 130_000, false)
	website := addList("VND", 500, "Website", "", 10)
	check("a list that comes first", 105_005, true) // 105,005.25
	staff.app.exec(t, `INSERT INTO price_list_price (price_list_id, variant_id, min_qty, price) VALUES ($1, $2, 1, 0)`, website, l)
	check("free", 0, true)
}

func TestStorefrontStockAndSales(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	m := p.Variants[0]
	var hat productDetail
	staff.want(201, "POST", "/v1/products", strings.NewReplacer(`"Tee"`, `"Hat"`, `"tee"`, `"hat"`, "TEE-", "HAT-").Replace(product)).decode(t, &hat)
	staff.want(200, "POST", "/v1/channels/1/publish-all", "")
	// check reads the list with the best seller first, "-" before what is sold out.
	check := func(what, want string) {
		t.Helper()
		var list struct {
			Items []struct {
				Handle  string
				SoldOut bool
			}
		}
		visitor.want(200, "GET", "/v1/store/products", "").decode(t, &list)
		var got []string
		for _, item := range list.Items {
			if item.SoldOut {
				item.Handle = "-" + item.Handle
			}
			got = append(got, item.Handle)
		}
		if strings.Join(got, " ") != want {
			t.Errorf("%s: %q, want %q", what, got, want)
		}
	}
	check("a product that never had stock", "tee -hat")
	staff.app.exec(t, `INSERT INTO location (name) VALUES ('Second')`)
	staff.app.exec(t, `INSERT INTO stock_level (location_id, inventory_item_id, available) SELECT id, $1, -3 FROM location WHERE name = 'Second'`, m.InventoryItemID)
	check("one location is short", "tee -hat")
	staff.app.exec(t, `UPDATE stock_level SET available = -1`)
	check("both are", "-tee -hat")
	staff.app.exec(t, `UPDATE inventory_item SET tracked = false WHERE id = $1`, hat.Variants[0].InventoryItemID)
	check("not tracked", "hat -tee")
	staff.app.exec(t, `UPDATE product_variant SET oversell = true WHERE id = $1`, m.ID)
	check("sold without stock", "tee hat")

	first := placeOrder(t, staff, hat.Variants[0].ID, 2)
	placeOrder(t, staff, m.ID, 1)
	check("the best seller first", "hat tee")
	staff.app.exec(t, `UPDATE orders SET created_at = now() - interval '61 days' WHERE id = $1`, first.ID)
	check("sold too long ago", "tee hat")
	staff.app.exec(t, `UPDATE orders SET created_at = now(), cancelled_at = now() WHERE id = $1`, first.ID)
	check("cancelled", "tee hat")
}

func TestStorefrontColors(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	front, black, back, label := staff.upload(pictureOf(t, 1, 1)), staff.upload(pictureOf(t, 1, 2)), staff.upload(pictureOf(t, 1, 3)), staff.upload(pictureOf(t, 1, 4))
	variant := func(size, color, rest string) string {
		return fmt.Sprintf(`{"optionValues":[%q,%q,"Đỏ"],"price":1,"oversell":false,"requiresShipping":true,"taxable":true,%s}`, size, color, rest)
	}
	staff.want(201, "POST", "/v1/products", fmt.Sprintf(`{"title":"Cap","handle":"cap","status":"active","images":[{"id":"%s"},{"id":"%s"},{"id":"%s"}],"variants":[%s],"options":[
		{"name":"Size","values":["M","L"]},{"name":"Màu","display":"color","values":["Đen","Trắng","Của tôi"]},{"name":"Viền","display":"color","values":["Đỏ"]}]}`, front, back, black,
		strings.Join([]string{
			variant("M", "Đen", `"tracked":true`), variant("L", "Đen", `"tracked":false,"imageIds":["`+black+`","`+back+`"]`),
			variant("M", "Trắng", `"tracked":true`), variant("M", "Của tôi", `"tracked":false`),
		}, ",")))
	staff.want(200, "POST", "/v1/channels/1/publish-all", "")
	// Not the second option, but also a color that the shop has no swatch for.
	// The product's own second photo can be of any color.
	want := `"nextImageId":null,"imageAlt":"","colorOption":{"label":"Màu","display":"color"},"colors":[{"name":"Đen","label":"Đen","hex":"#1a1a1a","hex2":null,"imageId":"` + black + `","nextImageId":"` + back + `","soldOut":false},` +
		`{"name":"Trắng","label":"Trắng","hex":"#ffffff","hex2":null,"imageId":null,"nextImageId":null,"soldOut":true},` +
		`{"name":"Của tôi","label":"Của tôi","hex":null,"hex2":null,"imageId":null,"nextImageId":null,"soldOut":false}]`
	if got := visitor.want(200, "GET", "/v1/store/products?q=cap", "").body; !strings.Contains(got, want) {
		t.Errorf("in a list: %s", got)
	}
	want = `"imageIds":["` + black + `","` + back + `"]`
	if got := visitor.want(200, "GET", "/v1/store/products/cap", "").body; strings.Count(got, want) != 1 || strings.Count(got, `"imageIds":[]`) != 3 {
		t.Errorf("on its page: %s", got)
	}

	// Without colors it's the next one that isn't of some variants only.
	staff.want(201, "POST", "/v1/products", fmt.Sprintf(`{"title":"Scarf","handle":"scarf","status":"active","images":[{"id":"%s"},{"id":"%s"},{"id":"%s"},{"id":"%s"}],"options":[{"name":"Size","values":["S","L"]}],"variants":[
		{"optionValues":["S"],"price":1,"tracked":false,"oversell":false,"requiresShipping":true,"taxable":true},
		{"optionValues":["L"],"price":1,"tracked":false,"oversell":false,"requiresShipping":true,"taxable":true,"imageIds":["%s"]}]}`, front, black, label, back, black))
	staff.want(200, "POST", "/v1/channels/1/publish-all", "")
	want = `"imageId":"` + front + `","nextImageId":"` + label + `","imageAlt":"","colorOption":null,"colors":[],"soldOut":false,"photos":4,"options":1`
	if got := visitor.want(200, "GET", "/v1/store/products?q=scarf", "").body; !strings.Contains(got, want) {
		t.Errorf("without colors: %s", got)
	}

	// What is shown as photos does as well, unless there is a color. The same option can have both kinds in a list.
	staff.want(201, "POST", "/v1/products", fmt.Sprintf(`{"title":"Glove","handle":"glove","status":"active","images":[{"id":"%s"},{"id":"%s"}],"options":[{"name":"Màu","display":"image","values":["Tím"]}],"variants":[
		{"optionValues":["Tím"],"price":1,"tracked":false,"oversell":false,"requiresShipping":true,"taxable":true,"imageIds":["%s"]}]}`, front, black, black))
	staff.want(201, "POST", "/v1/products", `{"title":"Sock","handle":"sock","status":"active","options":[{"name":"Kiểu","display":"image","values":["Sọc"]},{"name":"Viền","display":"color","values":["Đỏ"]}],"variants":[
		{"optionValues":["Sọc","Đỏ"],"price":1,"tracked":false,"oversell":false,"requiresShipping":true,"taxable":true}]}`)
	staff.want(200, "POST", "/v1/channels/1/publish-all", "")
	want = `"nextImageId":null,"imageAlt":"","colorOption":{"label":"Màu","display":"image"},"colors":[{"name":"Tím","label":"Tím","hex":"#7d3fa8","hex2":null,"imageId":"` + black + `"`
	if got := visitor.want(200, "GET", "/v1/store/products?q=glove", "").body; !strings.Contains(got, want) || !strings.Contains(got, `"spec":false,"display":"image"`) {
		t.Errorf("in photos: %s", got)
	}
	if got := visitor.want(200, "GET", "/v1/store/products?q=sock", "").body; !strings.Contains(got, `"colorOption":{"label":"Viền","display":"color"},"colors":[{"name":"Đỏ"`) {
		t.Errorf("photos and a color: %s", got)
	}
	got := visitor.want(200, "GET", "/v1/store/products", "").body
	if !strings.Contains(got, `"label":"Màu","spec":false,"display":"color"`) || strings.Count(got, `{"name":"Tím","label":"Tím","hex":"#7d3fa8"`) != 2 {
		t.Errorf("both kinds: %s", got)
	}
}

func TestStorefrontOrder(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	m, l := p.Variants[0].ID, p.Variants[1].ID
	staff.want(201, "POST", "/v1/discounts", `{"title":"Ten","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,"startsAt":"2020-01-01T00:00:00Z","codes":["TEN"]}`)
	staff.want(201, "POST", "/v1/discounts", `{"title":"Old","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,"startsAt":"2020-01-01T00:00:00Z","endsAt":"2020-02-01T00:00:00Z","codes":["OLD"]}`)

	visitor.says(409, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, l), "hết hàng")
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":2}`, m)).decode(t, &c)
	// The cheapest delivery is chosen before there is an address. Tax is 10%.
	if c.Count != 2 || c.Subtotal != 200_000 || c.ShippingTotal != 30_000 || c.TaxTotal != 20_000 || c.Total != 250_000 || c.ShippingID == 0 || !c.InStock {
		t.Fatalf("cart: %+v", c)
	}
	path := "/v1/store/carts/" + c.ID
	visitor.says(409, "POST", path+"/lines", fmt.Sprintf(`{"variantId":%d,"quantity":9}`, m), "Chỉ còn 10 chiếc")
	visitor.want(422, "PATCH", fmt.Sprintf("%s/lines/%d", path, c.Lines[0].ID), `{"quantity":11}`)
	visitor.want(200, "PATCH", fmt.Sprintf("%s/lines/%d", path, c.Lines[0].ID), `{"quantity":3}`).decode(t, &c)
	if c.Count != 3 {
		t.Errorf("after three: %+v", c)
	}
	visitor.says(422, "POST", path+"/codes", `{"code":"nope"}`, "Không có mã này")
	visitor.says(422, "POST", path+"/codes", `{"code":"old"}`, "hết hạn")
	visitor.want(200, "POST", path+"/codes", `{"code":"ten"}`).decode(t, &c)
	if len(c.Codes) != 1 || c.DiscountTotal != 30_000 {
		t.Errorf("with a code: %+v", c)
	}
	visitor.want(200, "DELETE", path+"/codes/TEN", "").decode(t, &c)
	if len(c.Codes) != 0 || c.DiscountTotal != 0 {
		t.Errorf("without the code: %+v", c)
	}
	// How much makes delivery free goes by the way that's chosen, not by the best one.
	staff.want(200, "PATCH", "/v1/shipping-zones/1", `{"methods":[
		{"id":1,"name":"Standard","active":true,"rateBasis":"flat","freeFrom":500000,"minDays":1,"maxDays":3,"rates":[{"fromValue":0,"price":30000}]},
		{"name":"Fast","active":true,"rateBasis":"flat","freeFrom":null,"minDays":1,"maxDays":1,"rates":[{"fromValue":0,"price":50000}]}]}`)
	visitor.want(200, "GET", path, "").decode(t, &c)
	if c.ShippingTotal != 30_000 || c.FreeFrom == nil || *c.FreeFrom != 500_000 {
		t.Errorf("standard delivery: %+v", c)
	}
	choose := func(id int) {
		visitor.want(200, "PUT", path+"/details", fmt.Sprintf(`{"name":"","phone":"","address1":"","city":"Hà Nội","note":"","shippingId":%d}`, id)).decode(t, &c)
	}
	if choose(2); c.ShippingTotal != 50_000 || c.FreeFrom != nil {
		t.Errorf("fast delivery: %+v", c)
	}
	choose(1)
	visitor.want(200, "PUT", path+"/details", `{"name":"Nguyễn Thị An","phone":"09","address1":"","ward":"","city":"Hà Nội","note":""}`).decode(t, &c)
	if c.Details.Name != "Nguyễn Thị An" || c.Details.City != "Hà Nội" {
		t.Errorf("details: %+v", c.Details)
	}

	order := func(details string, total int64) string {
		return fmt.Sprintf(`{"details":%s,"paymentMethod":"bank_transfer","total":%d}`, details, total)
	}
	visitor.says(422, "POST", path+"/order", order(strings.Replace(receiver, "Phường Ba Đình", " ", 1), c.Total), "Chọn phường")
	visitor.says(422, "POST", path+"/order", order(strings.Replace(receiver, "0901 234 567", "12", 1), c.Total), "số điện thoại")
	visitor.says(422, "POST", path+"/order", order(strings.Replace(receiver, "0901 234 567", "0901 234 5678", 1), c.Total), "thừa số")
	visitor.says(409, "POST", path+"/order", order(receiver, c.Total-1), "Tổng tiền vừa thay đổi")
	visitor.says(409, "POST", path+"/order", order(strings.Replace(receiver, "{", `{"shippingId":999,`, 1), c.Total), "Cách giao bạn chọn")
	visitor.want(200, "PUT", path+"/details", `{"name":"A\u0000n","phone":"","address1":"","ward":"","city":"","note":""}`)
	visitor.want(404, "GET", path+"/order", "")
	var o, again storeOrder
	visitor.want(200, "POST", path+"/order", order(receiver, c.Total)).decode(t, &o)
	visitor.want(200, "POST", path+"/order", order(receiver, c.Total)).decode(t, &again)
	if o.Number == "" || o.Number != again.Number || o.Paid || o.Due != c.Total || o.PaymentMethod != "bank_transfer" || o.Lines[0].Quantity != 3 ||
		o.Address.Name != "Nguyễn Thị An" || o.Address.Phone != "0901 234 567" || strings.Join(o.Address.Lines, "|") != "12 Trần Phú|Phường Ba Đình, Hà Nội" || o.Address.Country != "" {
		t.Errorf("order: %+v, again: %+v", o, again)
	}
	visitor.want(200, "GET", path+"/order", "")
	visitor.want(404, "GET", path, "")
	visitor.want(404, "POST", path+"/lines", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, m))

	// Looking it up takes the number and the phone, and doesn't show the street.
	number := strings.TrimPrefix(o.Number, "#")
	again = storeOrder{}
	visitor.want(200, "POST", "/v1/store/orders/lookup", fmt.Sprintf(`{"number":%q,"phone":"0901.234.567"}`, number)).decode(t, &again)
	if again.Number != o.Number || strings.Join(again.Address.Lines, "|") != "Phường Ba Đình, Hà Nội" || again.Address.Phone != "" {
		t.Errorf("lookup: %+v", again)
	}
	for range 10 {
		visitor.says(404, "POST", "/v1/store/orders/lookup", fmt.Sprintf(`{"number":%q,"phone":"0901234568"}`, number), "Không tìm thấy đơn")
	}
	mine := fmt.Sprintf(`{"number":%q,"phone":"0901234567"}`, number)
	visitor.want(429, "POST", "/v1/store/orders/lookup", mine)

	// Someone else's tries don't count, and saying that one is someone else doesn't help.
	visitor.want(200, "POST", "/v1/store/orders/lookup", mine, "X-Forwarded-For", "203.0.113.7")
	wrong := strings.Replace(mine, "4567", "4568", 1)
	for i := range 10 {
		visitor.want(404, "POST", "/v1/store/orders/lookup", wrong, "X-Forwarded-For", fmt.Sprintf("198.51.100.%d, 203.0.113.8", i))
	}
	visitor.want(429, "POST", "/v1/store/orders/lookup", mine, "X-Forwarded-For", "203.0.113.8")
	visitor.want(200, "POST", "/v1/store/orders/lookup", mine, "X-Forwarded-For", "203.0.113.7")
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
	staff.app.exec(t, `UPDATE inventory_item SET requires_shipping = false`)
	c = storeCart{}
	visitor.want(200, "GET", path, "").decode(t, &c)
	if c.NeedsShipping || c.ShippingTotal != 0 {
		t.Errorf("nothing to deliver: %+v", c)
	}
	staff.app.exec(t, `UPDATE inventory_item SET requires_shipping = true`)
	staff.app.exec(t, `UPDATE stock_level SET available = 1`)
	visitor.want(200, "GET", path, "").decode(t, &c)
	if c.InStock || c.Lines[0].Available != 1 {
		t.Errorf("sold in the meantime: %+v", c)
	}
	visitor.says(409, "POST", path+"/order", fmt.Sprintf(`{"details":%s,"paymentMethod":"cod","total":%d}`, receiver, c.Total), "hết hàng")
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"archived"}`)
	c = storeCart{}
	visitor.want(200, "GET", path, "").decode(t, &c)
	if len(c.Lines) != 0 || !strings.Contains(c.Notice, "ngừng bán") {
		t.Errorf("off sale: %+v", c)
	}
	// A draft that staff are writing isn't a customer's cart.
	staff.app.exec(t, `UPDATE cart SET draft = true`)
	visitor.want(404, "GET", path, "")
}

// Someone mistypes their phone number: it's the one of a customer who is blocked.
func TestStorefrontCartOfABlockedCustomer(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	var known ref
	staff.want(201, "POST", "/v1/customers", `{"firstName":"X","phone":"0901234567"}`).decode(t, &known)
	staff.want(200, "PATCH", fmt.Sprintf("/v1/customers/%d", known.ID), `{"state":"disabled"}`)
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, p.Variants[0].ID)).decode(t, &c)
	path := "/v1/store/carts/" + c.ID
	order := fmt.Sprintf(`{"details":%s,"paymentMethod":"cod","total":%d}`, receiver, c.Total)
	visitor.want(200, "PUT", path+"/details", receiver)
	visitor.want(200, "GET", path, "")
	visitor.says(409, "POST", path+"/order", order, "nhắn shop")
	visitor.want(200, "POST", path+"/order", strings.Replace(order, "0901 234 567", "0901 234 568", 1))
}

// Someone shares the phone number of a customer, or mistypes theirs. Staff know who it is.
func TestCheckoutLeavesAKnownCustomerAlone(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	var known ref
	staff.want(201, "POST", "/v1/customers", `{"firstName":"Mai","phone":"0901234567"}`).decode(t, &known)
	saved := func() (c struct {
		Email     *string
		Addresses []struct{ ID int64 }
	}) {
		t.Helper()
		staff.want(200, "GET", fmt.Sprintf("/v1/customers/%d", known.ID), "").decode(t, &c)
		return c
	}
	buyFor(t, visitor, p.Variants[0].ID, 1, strings.Replace(receiver, "{", `{"email":"stranger@example.com",`, 1), "cod")
	if c := saved(); c.Email != nil || len(c.Addresses) != 0 {
		t.Errorf("after the order of a stranger: %+v", c)
	}
	place(t, staff, draft(p.Variants[0].ID, 1, 1, ""))
	if c := saved(); len(c.Addresses) != 1 {
		t.Errorf("after an order that staff entered: %+v", c)
	}
}

// Customers see when an unpaid transfer gets their order cancelled, and only then.
func TestStorefrontPayBy(t *testing.T) {
	for _, within := range []time.Duration{0, 90 * time.Minute} {
		t.Run(within.String(), func(t *testing.T) {
			staff, visitor, p := openWebsite(t, func(c *config.Config) { c.Shop.CancelUnpaidAfter = within })
			var shop struct{ PayWithin int64 }
			if visitor.want(200, "GET", "/v1/store/shop", "").decode(t, &shop); shop.PayWithin != int64(within/time.Minute) {
				t.Errorf("shop: %+v", shop)
			}
			if _, cod := buyFor(t, visitor, p.Variants[0].ID, 1, receiver, "cod"); cod.PayBy != nil {
				t.Errorf("cash on delivery: %+v", cod)
			}
			path, o := buyFor(t, visitor, p.Variants[0].ID, 1, receiver, "bank_transfer")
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
