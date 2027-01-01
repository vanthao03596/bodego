package main

import (
	"cmp"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"uuid"
)

func TestSearchIgnoresAccents(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	b.want(201, "POST", "/v1/products", strings.NewReplacer(`"Tee"`, `"Áo thun Đen"`).Replace(product))
	// The third one has its accents as separate characters, as some keyboards send them.
	for _, q := range []string{"ao thun den", "ÁO THUN", "a\u0301o thun", "tee-m"} {
		for _, list := range []string{"products", "variants"} {
			var found struct{ Total int }
			b.want(200, "GET", "/v1/"+list+"?q="+url.QueryEscape(q), "").decode(t, &found)
			if found.Total == 0 {
				t.Errorf("%s: %q finds nothing", list, q)
			}
		}
	}
	var found struct{ Total int }
	b.want(200, "GET", "/v1/products?q=ao+len", "").decode(t, &found)
	if found.Total != 0 {
		t.Errorf("ao len finds %d", found.Total)
	}
}

func TestNamesSortAsInVietnamese(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	want := []string{"Áo khoác", "Áo len", "Bóp da", "Dép", "Đầm linen", "Quần jean", "Tất", "Túi", "Váy"}
	// In reverse, so the order they were added in can't pass for the right one.
	for i := range want {
		b.want(201, "POST", "/v1/collections", fmt.Sprintf(`{"title":%q,"handle":"c%d"}`, want[len(want)-1-i], i))
	}
	var list struct{ Items []struct{ Title string } }
	b.want(200, "GET", "/v1/collections?sort=title", "").decode(t, &list)
	got := make([]string, len(list.Items))
	for i, c := range list.Items {
		got[i] = c.Title
	}
	if !slices.Equal(got, want) {
		t.Errorf("order = %q", got)
	}

}

// upload adds a picture. The server looks at the file itself, not at what the client calls it.
func (b *browser) upload(picture string) string {
	b.t.Helper()
	var out struct{ ID string }
	b.want(201, "POST", "/v1/images", picture, "Content-Type", "image/webp").decode(b.t, &out)
	return out.ID
}

func TestProductDescriptionAndImages(t *testing.T) {
	b, p, _ := openShop(t)
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	picture := pictureOf(t, 2, 1)
	front, back := b.upload(pictureOf(t, 1, 1)), b.upload(picture)
	b.want(415, "POST", "/v1/images", "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>", "Content-Type", "image/png")
	b.want(413, "POST", "/v1/images", picture+strings.Repeat("x", 5<<20), "Content-Type", "image/png")

	var saved struct {
		Description string
		Images      []struct{ ID, Alt string }
	}
	b.want(200, "PATCH", path, fmt.Sprintf(`{"description":"<h2 onclick=\"x()\">Soft</h2><script>x()</script><p><a href=\"javascript:x()\">a</a> <strong>b</strong></p>",
		"images":[{"id":"%s","alt":"Back"},{"id":"%s"}]}`, back, front)).decode(t, &saved)
	if saved.Description != "<h2>Soft</h2><p>a <strong>b</strong></p>" {
		t.Errorf("description = %q", saved.Description)
	}
	if len(saved.Images) != 2 || saved.Images[0].ID != back || saved.Images[0].Alt != "Back" || saved.Images[1].ID != front {
		t.Errorf("images = %+v", saved.Images)
	}
	var list struct{ Items []struct{ ImageID string } }
	b.want(200, "GET", "/v1/products", "").decode(t, &list)
	if list.Items[0].ImageID != back {
		t.Errorf("list = %+v", list)
	}
	b.want(409, "PATCH", path, fmt.Sprintf(`{"images":[{"id":"%s"},{"id":"%s"}]}`, back, back))
	b.want(409, "PATCH", path, `{"images":[{"id":"6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11"}]}`)
	b.want(422, "PATCH", path, `{"images":[{"id":"x"}]}`)

	// Customers see images without logging in.
	visitor := b.app.browser(t)
	got := visitor.want(200, "GET", "/images/"+back, "")
	if got.body != picture || got.header.Get("Content-Type") != "image/png" || !strings.Contains(got.header.Get("Cache-Control"), "immutable") {
		t.Errorf("image: %v", got.header)
	}
	visitor.want(404, "GET", "/images/nope", "")
	b.want(204, "DELETE", path, "")
}

func TestVariantImages(t *testing.T) {
	b, p, _ := openShop(t)
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	front, large, back, other := b.upload(pictureOf(t, 1, 1)), b.upload(pictureOf(t, 1, 2)), b.upload(pictureOf(t, 1, 3)), b.upload(pictureOf(t, 1, 4))
	type detail struct{ Variants []struct{ ImageIDs []string } }
	images := func(d detail) string {
		if len(d.Variants) != 2 || len(d.Variants[0].ImageIDs) != 0 {
			t.Errorf("variants: %+v", d)
		}
		return strings.Join(d.Variants[1].ImageIDs, " ")
	}
	variants := func(imageIDs ...string) string {
		return fmt.Sprintf(`"options":[{"name":"Size","values":["M","L"]}],"variants":[
			{"id":%d,"optionValues":["M"],"price":100000,"sku":"TEE-M","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false},
			{"id":%d,"imageIds":["%s"],"optionValues":["L"],"price":120000,"sku":"TEE-L","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false}]`,
			p.Variants[0].ID, p.Variants[1].ID, strings.Join(imageIDs, `","`))
	}
	var got detail
	b.want(200, "PATCH", path, fmt.Sprintf(`{"images":[{"id":%q},{"id":%q},{"id":%q}],%s}`, front, back, large, variants(large, back))).decode(t, &got)
	if images(got) != large+" "+back {
		t.Errorf("saved %s", images(got))
	}
	// Someone who chooses a variant sees its own first image, or else the product's.
	var list struct {
		Items []struct{ Title, ImageID string }
	}
	b.want(200, "GET", "/v1/variants", "").decode(t, &list)
	for _, v := range list.Items {
		if want := map[string]string{"M": front, "L": large}[v.Title]; v.ImageID != want {
			t.Errorf("%s has %s, want %s", v.Title, v.ImageID, want)
		}
	}
	b.says(409, "PATCH", path, "{"+variants(other)+"}", "một trong các ảnh của sản phẩm")
	b.says(409, "PATCH", path, "{"+variants(large, other)+"}", "một trong các ảnh của sản phẩm")
	b.want(422, "PATCH", path, "{"+variants(large, large)+"}")

	// Another order keeps them; one that is taken out of the product is gone here too.
	b.want(200, "PATCH", path, fmt.Sprintf(`{"images":[{"id":%q},{"id":%q},{"id":%q}]}`, back, large, front)).decode(t, &got)
	if images(got) != large+" "+back {
		t.Errorf("after the order: %s", images(got))
	}
	b.want(200, "PATCH", path, fmt.Sprintf(`{"images":[{"id":%q},{"id":%q}]}`, front, back)).decode(t, &got)
	if images(got) != back {
		t.Errorf("after removing the first: %s", images(got))
	}
	b.want(200, "PATCH", path, fmt.Sprintf(`{"images":[{"id":%q}]}`, front)).decode(t, &got)
	if images(got) != "" {
		t.Errorf("after removing both: %s", images(got))
	}
	b.want(200, "PATCH", path, fmt.Sprintf(`{"images":[{"id":%q}],%s}`, large, variants(large)))
	b.want(204, "DELETE", path, "")
}

func TestChannels(t *testing.T) {
	b, p, _ := openShop(t)
	var website, market struct {
		ID, ProductCount int64
		Name             string
	}
	website.ID = 1 // Every shop starts with it.
	b.want(201, "POST", "/v1/channels", `{"name":"Market"}`).decode(t, &market)
	b.want(409, "PATCH", fmt.Sprintf("/v1/channels/%d", market.ID), `{"name":"Website"}`)
	b.want(200, "POST", fmt.Sprintf("/v1/channels/%d/publish-all", website.ID), "").decode(t, &website)
	// Whatever staff call it, it's where the website sells, and it can't go.
	b.want(200, "PATCH", fmt.Sprintf("/v1/channels/%d", website.ID), `{"name":"Trang bán hàng"}`)
	b.app.browser(t).want(200, "GET", "/v1/store/products/tee", "")
	b.says(409, "DELETE", fmt.Sprintf("/v1/channels/%d", website.ID), "", "kênh của website")
	if website.ProductCount != 1 {
		t.Errorf("website = %+v", website)
	}
	b.want(404, "POST", "/v1/channels/99999/publish-all", "")
	for id, want := range map[int64]int{website.ID: 1, market.ID: 0} {
		var list struct{ Total int }
		b.want(200, "GET", fmt.Sprintf("/v1/products?channelId=%d", id), "").decode(t, &list)
		if list.Total != want {
			t.Errorf("channel %d has %d products, want %d", id, list.Total, want)
		}
	}
	// A new order offers what the channel sells now, not what it will sell later.
	picker := func(want map[int64]int) {
		t.Helper()
		for id, want := range want {
			var list struct{ Total int }
			b.want(200, "GET", fmt.Sprintf("/v1/variants?channelId=%d", id), "").decode(t, &list)
			if list.Total != want {
				t.Errorf("channel %d offers %d variants, want %d", id, list.Total, want)
			}
		}
	}
	all := len(p.Variants)
	picker(map[int64]int{0: all, website.ID: all, market.ID: 0, 1 << 40: 0})
	// An exchange offers the other variants of what comes back, on sale or not.
	b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"archived"}`)
	for query, want := range map[string]int{"": 0, fmt.Sprintf("?productIds=%d&productIds=99999", p.ID): all, "?productIds=99999": 0} {
		var list struct{ Total int }
		b.want(200, "GET", "/v1/variants"+query, "").decode(t, &list)
		if list.Total != want {
			t.Errorf("/v1/variants%s has %d variants, want %d", query, list.Total, want)
		}
	}
	b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"active"}`)
	b.app.exec(t, `INSERT INTO product_publication (channel_id, product_id, publish_at) VALUES ($1, $2, now() + interval '1 hour')`, market.ID, p.ID)
	picker(map[int64]int{0: all, website.ID: all, market.ID: 0})
	o := placeOrder(t, b, p.Variants[0].ID, 1)
	b.app.exec(t, `UPDATE orders SET channel_id = $1 WHERE id = $2`, market.ID, o.ID)
	b.want(409, "DELETE", fmt.Sprintf("/v1/channels/%d", market.ID), "")
	b.app.exec(t, `UPDATE orders SET channel_id = NULL WHERE id = $1`, o.ID)
	b.want(204, "DELETE", fmt.Sprintf("/v1/channels/%d", market.ID), "")
}

// Staff find a product by its name now, its variant and its SKU, or a part across them, with or without accents.
// They find it by its words too, in any order, but not by letters inside other words: the "m" of Đầm isn't a size.
func TestFindProducts(t *testing.T) {
	b, p, _ := openShop(t)
	b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"title":"Đầm Hè"}`)
	for q, want := range map[string]int{
		"đầm hè": 2, "DAM HE": 2, "a\u0302\u0300m h": 2, "am he l": 1, "he l tee-l": 1, "tee-m": 1, "áo": 0, "%": 0,
		"dam  he": 2, "hè đầm": 2, "Đầm Hè, L": 1, "m đầm": 1, "đầm hè đầm": 2, "l (tee) hè": 1, "đầ h": 2,
		"đầm áo": 0, "am l": 0, "đầm m l": 0, "% ,": 0, "  ": 0,
	} {
		for _, path := range []string{"/v1/variants?", "/v1/inventory?", "/v1/purchase-items?", "/v1/reports/stock-health?group=all&"} {
			var list struct{ Total int }
			b.want(200, "GET", path+"q="+url.QueryEscape(q), "").decode(t, &list)
			if list.Total != want {
				t.Errorf("%s finds %d for %q, want %d", path, list.Total, q, want)
			}
		}
		var targets []struct{ Type string }
		b.want(200, "GET", "/v1/discount-targets?q="+url.QueryEscape(q), "").decode(t, &targets)
		if n := len(slices.DeleteFunc(targets, func(x struct{ Type string }) bool { return x.Type != "variant" })); n != want {
			t.Errorf("discounts find %d for %q, want %d", n, q, want)
		}
		var products struct{ Total int }
		b.want(200, "GET", "/v1/products?q="+url.QueryEscape(q), "").decode(t, &products)
		if products.Total != min(want, 1) {
			t.Errorf("%d products for %q, want %d", products.Total, q, min(want, 1))
		}
	}
}

// What fits best comes first: the words in one piece, then the words, then longer ones. Someone who sorts a list gets that sort.
func TestFindBestFirst(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	for i, title := range []string{"Áo cotton thun", "Áo len", "Váy áo thun", "Áo thun", "Mũ denim", "Tất đen"} {
		b.want(201, "POST", "/v1/products", strings.NewReplacer(`"Tee"`, fmt.Sprintf("%q", title), `"tee"`, fmt.Sprintf(`"t%d"`, i), `TEE-`, fmt.Sprintf("T%d-", i)).Replace(product))
	}
	first, byName := []string{"Áo thun", "Váy áo thun", "Áo cotton thun"}, []string{"Áo cotton thun", "Áo thun", "Váy áo thun"}
	black := []string{"Tất đen", "Mũ denim"}
	for path, want := range map[string][]string{
		"products?q=ao+thun": first, "products?q=ao+thun&sort=title": byName, "products?q=thun+ao": byName,
		"variants?q=ao+thun": first, "purchase-items?q=ao+thun": first, "inventory?q=ao+thun&sort=product": byName,
		"products?q=den": black, "variants?q=den": black, "purchase-items?q=%C4%91en": black,
	} {
		for page := 1; page <= len(want); page++ { // The order is the same from one page to the next.
			var list struct {
				Total int
				Items []struct{ Title, ProductTitle string }
			}
			size := 1
			if !strings.HasPrefix(path, "products") {
				size = 2 // M and L.
			}
			b.want(200, "GET", fmt.Sprintf("/v1/%s&pageSize=%d&page=%d", path, size, page), "").decode(t, &list)
			if list.Total != len(want)*size || len(list.Items) != size {
				t.Fatalf("%s, page %d: %+v", path, page, list)
			}
			for _, item := range list.Items {
				if got := cmp.Or(item.ProductTitle, item.Title); got != want[page-1] {
					t.Errorf("%s, page %d: %s, want %s", path, page, got, want[page-1])
				}
			}
		}
	}
	var targets []struct{ Type, Label string }
	b.want(200, "GET", "/v1/discount-targets?q=ao+thun", "").decode(t, &targets)
	var products, variants []string
	for _, target := range targets {
		if target.Type == "product" {
			products = append(products, target.Label)
		} else if name, _, _ := strings.Cut(target.Label, " / "); !slices.Contains(variants, name) {
			variants = append(variants, name)
		}
	}
	if !slices.Equal(products, first) || !slices.Equal(variants, first) {
		t.Errorf("discounts: %q and %q", products, variants)
	}
}

func TestPriceListChangesWhatAGroupPays(t *testing.T) {
	b, p, _ := openShop(t)
	var group, buyer ref
	b.want(201, "POST", "/v1/customer-groups", `{"name":"Wholesale"}`).decode(t, &group)
	b.want(201, "POST", "/v1/customers", fmt.Sprintf(`{"email":"w@example.com","groupIds":[%d]}`, group.ID)).decode(t, &buyer)
	medium, large := p.Variants[0].ID, p.Variants[1].ID

	var list struct {
		ID     int64
		Prices []struct {
			ProductTitle, Title string
			BasePrice, Price    int64
		}
	}
	b.want(201, "POST", "/v1/price-lists", fmt.Sprintf(`{"name":"Wholesale","adjustmentBps":-1000,
		"assignments":[{"channelId":null,"groupId":%d,"priority":10}],
		"prices":[{"variantId":%d,"minQty":5,"price":70000}]}`, group.ID, medium)).decode(t, &list)
	if len(list.Prices) != 1 || list.Prices[0].ProductTitle != "Tee" || list.Prices[0].Title != "M" || list.Prices[0].BasePrice != 100_000 {
		t.Errorf("prices = %+v", list.Prices)
	}
	price := func(customer, variant, quantity int64) int64 {
		var q struct{ Lines []struct{ UnitPrice int64 } }
		id := "null"
		if customer != 0 {
			id = fmt.Sprint(customer)
		}
		b.want(200, "PUT", "/v1/draft-orders/"+uuid.New().String(), fmt.Sprintf(`{"customerId":%s,"lines":[{"variantId":%d,"quantity":%d}],"paymentMethod":"cod"}`,
			id, variant, quantity)).decode(t, &q)
		return q.Lines[0].UnitPrice
	}
	for _, tc := range []struct{ customer, variant, quantity, want int64 }{
		{0, medium, 5, 100_000}, {buyer.ID, medium, 4, 90_000}, {buyer.ID, medium, 5, 70_000}, {buyer.ID, large, 5, 108_000},
	} {
		if got := price(tc.customer, tc.variant, tc.quantity); got != tc.want {
			t.Errorf("%+v: got %d", tc, got)
		}
	}

	path := fmt.Sprintf("/v1/price-lists/%d", list.ID)
	b.want(409, "PATCH", path, fmt.Sprintf(`{"prices":[{"variantId":%d,"minQty":1,"price":1},{"variantId":%[1]d,"minQty":1,"price":2}]}`, medium))
	b.want(422, "PATCH", path, `{"adjustmentBps":-10001}`)
	b.want(409, "PATCH", path, `{"assignments":[{"channelId":99999,"groupId":null,"priority":1}]}`)
	b.want(200, "PATCH", path, `{"assignments":[]}`)
	if got := price(buyer.ID, medium, 5); got != 100_000 {
		t.Errorf("a list for nobody still sets the price: %d", got)
	}
	b.want(204, "DELETE", path, "")
	b.want(404, "GET", path, "")
}

func TestPayingOnline(t *testing.T) {
	b, p, _ := openShop(t)
	o := placeOrder(t, b, p.Variants[0].ID, 2)
	path := fmt.Sprintf("/v1/orders/%d", o.ID)
	var link, again struct{ URL string }
	b.want(200, "POST", path+"/payment-link", "").decode(t, &link)
	b.want(200, "POST", path+"/payment-link", "").decode(t, &again)
	page := strings.TrimPrefix(link.URL, b.app.url)
	if link != again || !strings.HasPrefix(page, "/pay/") {
		t.Fatalf("links: %q, %q", link.URL, again.URL)
	}

	customer := b.app.browser(t)
	customer.want(404, "GET", "/pay/6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11", "")
	customer.want(404, "GET", "/pay/nope", "")
	if got := customer.want(200, "GET", page, ""); !strings.Contains(got.body, "250.000\u00a0₫") || !strings.Contains(got.body, o.Number) {
		t.Errorf("page: %s", got.body)
	}
	const form = "application/x-www-form-urlencoded"
	pay := func(reference, outcome string, amount int64) response {
		return customer.do("POST", "/payments/fake", url.Values{
			"reference": {reference}, "amount": {fmt.Sprint(amount)}, "currency": {"VND"}, "outcome": {outcome},
		}.Encode(), "Content-Type", form)
	}
	start := func() string {
		customer.want(200, "POST", page, "", "Content-Type", form)
		return get[string](t, b.app, `SELECT reference FROM payment_attempt ORDER BY created_at DESC LIMIT 1`)
	}

	if got := pay(start(), "failure", 250_000); got.status != http.StatusOK || !strings.Contains(got.body, "chưa thành công") {
		t.Errorf("failed payment: %d %s", got.status, got.body)
	}
	reference := start()
	if got := pay(reference, "success", 1); got.status == http.StatusOK {
		t.Error("a payment of another amount was accepted")
	}
	if got := pay("made-up", "success", 250_000); got.status != http.StatusNotFound {
		t.Errorf("unknown reference: %d", got.status)
	}
	for range 2 { // Gateways repeat themselves.
		if got := pay(reference, "success", 250_000); got.status != http.StatusOK || !strings.Contains(got.body, "thanh toán đủ") {
			t.Errorf("payment: %d %s", got.status, got.body)
		}
	}
	b.want(200, "GET", path, "").decode(t, &o)
	if o.Paid != 250_000 || o.Balance != 0 || o.FinancialStatus != "paid" {
		t.Errorf("order: %+v", o)
	}
	b.want(409, "POST", path+"/payment-link", "")
}

// The panel asks for a hundred and has to choose from all of them.
func TestMoreThanAHundredCategories(t *testing.T) {
	app := newTestApp(t)
	b := app.login(t, "alice")
	app.exec(t, `INSERT INTO category (name) SELECT 'Danh mục ' || n FROM generate_series(1, 101) n`)
	var page struct{ Items []ref }
	b.want(200, "GET", "/v1/categories?pageSize=100", "").decode(t, &page)
	if len(page.Items) != 101 {
		t.Errorf("%d of 101 categories", len(page.Items))
	}
}
