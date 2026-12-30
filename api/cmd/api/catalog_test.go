package main

import (
	"bytes"
	"fmt"
	"image"
	"image/png"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
	"uuid"

	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/catalog"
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
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewGray(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	front, back, unused := b.upload(picture.String()), b.upload(picture.String()), b.upload(picture.String())
	b.want(415, "POST", "/v1/images", "<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>", "Content-Type", "image/png")
	b.want(413, "POST", "/v1/images", picture.String()+strings.Repeat("x", 5<<20), "Content-Type", "image/png")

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
	if got.body != picture.String() || got.header.Get("Content-Type") != "image/png" || !strings.Contains(got.header.Get("Cache-Control"), "immutable") {
		t.Errorf("image: %v", got.header)
	}
	visitor.want(404, "GET", "/images/nope", "")

	// The cleanup leaves images in use, and new ones, alone.
	clean := func() {
		if err := catalog.NewImageCleanupWorker(b.app.pool).Work(t.Context(), &river.Job[catalog.ImageCleanupArgs]{}); err != nil {
			t.Fatal(err)
		}
	}
	clean()
	visitor.want(200, "GET", "/images/"+unused, "")
	b.app.exec(t, `UPDATE image SET created_at = now() - interval '2 days'`)
	clean()
	visitor.want(404, "GET", "/images/"+unused, "")
	visitor.want(200, "GET", "/images/"+front, "")
	b.want(204, "DELETE", path, "")
}

func TestImageThumbs(t *testing.T) {
	b, _, _ := openShop(t)
	count := func(sql string) int { return get[int](t, b.app, sql) }
	var photo bytes.Buffer
	img := image.NewGray(image.Rect(0, 0, 600, 400))
	for i := range img.Pix {
		img.Pix[i] = uint8(i * i / 7)
	}
	if err := png.Encode(&photo, img); err != nil {
		t.Fatal(err)
	}
	good, broken := b.upload(photo.String()), b.upload(photo.String()[:photo.Len()/2])

	// Until the job has run, the image itself stands in. Asking for the small one
	// makes nothing: anyone can do that.
	visitor := b.app.browser(t)
	small := "/images/" + good + "?size=thumb"
	if full := visitor.want(200, "GET", small, ""); full.body != photo.String() || full.header.Get("Cache-Control") != "public, max-age=60" {
		t.Errorf("before the job: %d bytes, %v", len(full.body), full.header)
	}
	if left := count(`SELECT count(*) FROM image WHERE thumb IS NULL`); left != 2 {
		t.Errorf("%d images without a thumbnail, want 2", left)
	}
	if queued := count(`SELECT count(*) FROM river_job WHERE kind = 'image_thumbs' AND queue = 'thumbs'`); queued != 2 {
		t.Errorf("%d jobs, want one for each upload", queued)
	}

	// Jobs of two servers don't get in each other's way.
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			if err := catalog.NewThumbsWorker(b.app.pool).Work(t.Context(), &river.Job[catalog.ThumbsArgs]{}); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	got := visitor.want(200, "GET", small, "")
	size, format, err := image.DecodeConfig(strings.NewReader(got.body))
	if err != nil || format != "jpeg" || size.Width != 120 || size.Height != 120 {
		t.Errorf("thumbnail: %v %s %v", size, format, err)
	}
	if got.header.Get("Content-Type") != "image/jpeg" || !strings.Contains(got.header.Get("Cache-Control"), "immutable") {
		t.Errorf("thumbnail: %v", got.header)
	}

	// The image itself stays as it is, and stands in for what can't be read.
	if full := visitor.want(200, "GET", "/images/"+good, ""); full.body != photo.String() {
		t.Error("the image changed")
	}
	if full := visitor.want(200, "GET", "/images/"+broken+"?size=thumb", ""); full.body != photo.String()[:photo.Len()/2] || full.header.Get("Content-Type") != "image/png" {
		t.Errorf("broken image: %d bytes, %v", len(full.body), full.header)
	}
	if left := count(`SELECT count(*) FROM image WHERE thumb IS NULL`); left != 0 {
		t.Errorf("%d images are tried again", left)
	}
	visitor.want(404, "GET", "/images/6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11?size=thumb", "")
	visitor.want(404, "GET", "/images/nope?size=thumb", "")

	// The real queue does it too, shortly after the upload.
	b.app.startJobs(t)
	b.upload(photo.String())
	for start := time.Now(); count(`SELECT count(*) FROM image WHERE length(thumb) > 0`) != 2; time.Sleep(50 * time.Millisecond) {
		if time.Since(start) > 20*time.Second {
			t.Fatal("the queue made no thumbnail")
		}
	}
}

func TestVariantImages(t *testing.T) {
	b, p, _ := openShop(t)
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewGray(image.Rect(0, 0, 2, 2))); err != nil {
		t.Fatal(err)
	}
	front, large, back, other := b.upload(picture.String()), b.upload(picture.String()), b.upload(picture.String()), b.upload(picture.String())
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
	b.want(201, "POST", "/v1/channels", `{"name":"Website"}`).decode(t, &website)
	b.want(201, "POST", "/v1/channels", `{"name":"Market"}`).decode(t, &market)
	b.want(409, "PATCH", fmt.Sprintf("/v1/channels/%d", market.ID), `{"name":"Website"}`)
	b.want(200, "POST", fmt.Sprintf("/v1/channels/%d/publish-all", website.ID), "").decode(t, &website)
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
	b.app.exec(t, `UPDATE orders SET channel_id = $1 WHERE id = $2`, website.ID, o.ID)
	b.want(409, "DELETE", fmt.Sprintf("/v1/channels/%d", website.ID), "")
	b.want(204, "DELETE", fmt.Sprintf("/v1/channels/%d", market.ID), "")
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
