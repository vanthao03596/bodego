package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/vanthao03596/bodego/api/internal/config"
	"github.com/vanthao03596/bodego/api/internal/media"
	"github.com/vanthao03596/bodego/api/internal/media/s3test"
)

type mediaImage struct {
	ID, Name, ContentType, CreatedBy string
	FolderID                         *int64
	Size, Width, Height, Uses        int
	Existing                         bool
	UsedBy                           []struct{ Kind, Title string }
}

// addImage uploads one with a name.
func (b *browser) addImage(name string, folder int64, picture string) (out mediaImage) {
	b.t.Helper()
	b.want(201, "POST", fmt.Sprintf("/v1/images?name=%s&folderId=%d", url.QueryEscape(name), folder), picture, "Content-Type", "image/png").decode(b.t, &out)
	return out
}

func (b *browser) image(id string) (out mediaImage) {
	b.t.Helper()
	b.want(200, "GET", "/v1/images/"+id, "").decode(b.t, &out)
	return out
}

// imageNames are those of a list, in its order.
func (b *browser) imageNames(query string) string {
	b.t.Helper()
	var page struct {
		Total int
		Items []mediaImage
	}
	b.want(200, "GET", "/v1/images?"+query, "").decode(b.t, &page)
	names := []string{}
	for _, one := range page.Items {
		names = append(names, one.Name)
	}
	if page.Total != len(names) {
		b.t.Errorf("%s: %d in all, but %d on the page", query, page.Total, len(names))
	}
	return strings.Join(names, ", ")
}

func (b *browser) addFolder(name, parent string) int64 {
	b.t.Helper()
	var out struct{ ID int64 }
	b.want(201, "POST", "/v1/image-folders", fmt.Sprintf(`{"name":%q,"parentId":%s}`, name, parent)).decode(b.t, &out)
	return out.ID
}

func idList(ids ...string) string {
	list, _ := json.Marshal(ids)
	return string(list)
}

func TestMediaLibrary(t *testing.T) {
	b, p, _ := openShop(t)
	shirts := b.addFolder(" Áo ", "null")
	summer := b.addFolder("Hè  2026", fmt.Sprint(shirts))
	shirt, dress, bag := b.addImage(" Áo thun\nđỏ ", summer, pictureOf(t, 30, 20)), b.addImage("Đầm", 0, pictureOf(t, 40, 40)), b.addImage("Túi", shirts, pictureOf(t, 1, 1))
	if shirt.Name != "Áo thun đỏ" || shirt.Width != 30 || shirt.Height != 20 || shirt.Size != len(pictureOf(t, 30, 20)) || shirt.ContentType != "image/png" || *shirt.FolderID != summer || dress.FolderID != nil {
		t.Errorf("uploaded: %+v", shirt)
	}
	b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"images":[{"id":%q}]}`, bag.ID))

	in := func(folder int64) string { return fmt.Sprintf("folderId=%d", folder) }
	for query, want := range map[string]string{
		"":                           "Áo thun đỏ, Đầm, Túi",
		"sort=createdAt&dir=desc":    "Túi, Đầm, Áo thun đỏ",
		"sort=createdAt&dir=asc":     "Áo thun đỏ, Đầm, Túi",
		"sort=name":                  "Áo thun đỏ, Đầm, Túi",
		"sort=size&dir=desc":         "Đầm, Áo thun đỏ, Túi",
		"sort=name&place=loose":      "Đầm",
		"sort=name&place=unused":     "Áo thun đỏ, Đầm",
		"place=unused&q=dam":         "Đầm",
		in(shirts):                   "Túi",
		in(shirts) + "&q=ao+thun":    "Áo thun đỏ", // Also in the folders below it.
		in(summer) + "&q=tui":        "",
		"q=ĐỎ":                       "Áo thun đỏ",
		in(shirts) + "&place=unused": "",
	} {
		if got := b.imageNames(query); got != want {
			t.Errorf("%q: %s, want %s", query, got, want)
		}
	}
	b.want(422, "GET", "/v1/images?sort=hash", "")
	var all []struct {
		ID         string
		Size, Uses int
	}
	b.want(200, "GET", "/v1/images/all?sort=name", "").decode(t, &all)
	if len(all) != 3 || all[2].ID != bag.ID || all[2].Uses != 1 || all[0].Uses != 0 || all[0].Size != shirt.Size {
		t.Errorf("all: %+v", all)
	}

	// The same file again is the one that is there.
	if again := b.addImage("Other", 0, pictureOf(t, 30, 20)); !again.Existing || again.ID != shirt.ID || again.Name != "Áo thun đỏ" || shirt.Existing {
		t.Errorf("again: %+v", again)
	}

	// Another browser makes another file from the same photo.
	source := "/v1/images?name=X&source=" + strings.Repeat("ab", 32)
	var chrome, safari mediaImage
	b.want(201, "POST", source, pictureOf(t, 8, 8), "Content-Type", "image/png").decode(t, &chrome)
	b.want(201, "POST", source, pictureOf(t, 9, 9), "Content-Type", "image/png").decode(t, &safari)
	if safari.ID != chrome.ID || !safari.Existing || chrome.Existing {
		t.Errorf("from the same photo: %+v, %+v", chrome, safari)
	}
	b.want(422, "POST", "/v1/images?source=x", pictureOf(t, 9, 9), "Content-Type", "image/png")
	b.want(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(chrome.ID)))

	if one := b.image(bag.ID); one.CreatedBy == "" || one.Uses != 1 || len(one.UsedBy) != 1 || one.UsedBy[0].Kind != "product" || one.UsedBy[0].Title != "Tee" {
		t.Errorf("detail: %+v", one)
	}
	b.want(200, "PATCH", "/v1/images/"+dress.ID, `{"name":" Đầm  hoa "}`)
	b.want(422, "PATCH", "/v1/images/"+dress.ID, `{"name":"  "}`)
	b.want(404, "PATCH", "/v1/images/6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11", `{"name":"A"}`)
	b.want(200, "POST", "/v1/images/move", fmt.Sprintf(`{"ids":%s,"folderId":%d}`, idList(dress.ID, bag.ID), summer))
	if got := b.imageNames(in(summer) + "&sort=name"); got != "Áo thun đỏ, Đầm hoa, Túi" {
		t.Errorf("moved: %s", got)
	}
	b.says(409, "POST", "/v1/images/move", fmt.Sprintf(`{"ids":%s,"folderId":999}`, idList(dress.ID)), "Thư mục này không còn nữa")
	b.want(409, "POST", "/v1/images?folderId=999", pictureOf(t, 3, 3), "Content-Type", "image/png")

	// What is shown somewhere stays.
	b.says(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(shirt.ID, bag.ID, dress.ID)), `"count":2`)
	b.want(404, "GET", "/v1/images/"+shirt.ID, "")
	b.want(404, "GET", "/images/"+shirt.ID, "")
	b.want(200, "GET", "/images/"+bag.ID, "")
	b.says(200, "GET", "/v1/activity?subject=images", "", `"title":"Áo thun đỏ, Đầm hoa"`)
}

func TestImageFolders(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	top := b.addFolder("A", "null")
	middle := b.addFolder("B", fmt.Sprint(top))
	low := b.addFolder("C", fmt.Sprint(middle))
	path := func(id int64) string { return fmt.Sprintf("/v1/image-folders/%d", id) }
	b.says(409, "POST", "/v1/image-folders", `{"name":"a"}`, "Ở đây đã có thư mục tên này")
	b.want(422, "POST", "/v1/image-folders", `{"name":" "}`)
	b.says(409, "POST", "/v1/image-folders", `{"name":"X","parentId":999}`, "không còn nữa")
	b.says(422, "PATCH", path(top), fmt.Sprintf(`{"parentId":%d}`, low), "vào chính nó")
	b.want(422, "PATCH", path(top), fmt.Sprintf(`{"parentId":%d}`, top))
	b.want(200, "PATCH", path(low), `{"name":"A"}`) // Two may have the same name in different places.

	// Deleting one moves what is in it up, where another may have its name, or it did itself.
	picture := b.addImage("P", middle, pictureOf(t, 2, 2))
	twin := b.addFolder("B", fmt.Sprint(middle))
	b.want(204, "DELETE", path(middle), "")
	var list struct {
		Folders []struct {
			ID, Count int64
			ParentID  *int64
			Name      string
		}
		Count, Loose, Unused int
	}
	b.want(200, "GET", "/v1/image-folders", "").decode(t, &list)
	got := map[int64]string{}
	for _, one := range list.Folders {
		if one.ParentID != nil {
			got[one.ID] = one.Name
		}
	}
	if len(list.Folders) != 3 || got[low] != "A" || got[twin] != "B" || *b.image(picture.ID).FolderID != top || list.Count != 1 || list.Loose != 0 || list.Unused != 1 {
		t.Errorf("after deleting: %+v", list)
	}
	b.want(204, "DELETE", path(top), "")
	b.want(200, "GET", "/v1/image-folders", "").decode(t, &list)
	names := []string{}
	for _, one := range list.Folders {
		names = append(names, one.Name)
	}
	if !slices.Equal(names, []string{"A", "B"}) || b.image(picture.ID).FolderID != nil || list.Loose != 1 {
		t.Errorf("after deleting all above: %q %+v", names, list)
	}
	b.want(404, "DELETE", path(top), "")

	parent := "null"
	for i := range 10 {
		parent = fmt.Sprint(b.addFolder(fmt.Sprint(i), parent))
	}
	b.says(422, "POST", "/v1/image-folders", `{"name":"11","parentId":`+parent+`}`, "tối đa 10 cấp")
}

func TestReplaceImage(t *testing.T) {
	b, visitor, p := openWebsite(t)
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	folder := b.addFolder("Áo", "null")
	old, other := b.addImage("Mặt trước", folder, pictureOf(t, 2, 2)), b.addImage("Mặt sau", 0, pictureOf(t, 3, 3))
	b.want(200, "PATCH", path, fmt.Sprintf(`{"images":[{"id":%q},{"id":%q,"alt":"Front"}],"options":[{"name":"Size","values":["M","L"]}],"variants":[
		{"id":%d,"optionValues":["M"],"price":1,"sku":"M","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false,"imageIds":[%q,%q]},
		{"id":%d,"optionValues":["L"],"price":1,"sku":"L","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false}]}`,
		other.ID, old.ID, p.Variants[0].ID, old.ID, other.ID, p.Variants[1].ID))
	banner := fmt.Sprintf(`"banners":[{"visible":true,"layout":"split","imageId":%q,"phoneImageId":%q,"title":"Hè","body":"","button":"","link":"none","linkId":null}]`, old.ID, old.ID)
	beside := fmt.Sprintf(`"imageId":%q,"title":"Xưởng may"`, old.ID)
	b.saveLook(fmt.Sprintf(`{"logoImageId":%q,"blocks":[%s,%s]}`, old.ID, block(0, "banner", banner), block(0, "picture", beside)))
	if one := b.image(old.ID); one.Uses != 4 || len(one.UsedBy) != 4 {
		t.Errorf("shown at: %+v", one)
	}
	b.says(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(old.ID)), `"count":0`)

	replace := func(id, picture string) (out mediaImage) {
		t.Helper()
		b.want(200, "POST", "/v1/images/"+id+"/replace", picture, "Content-Type", "image/png").decode(t, &out)
		return out
	}
	now := replace(old.ID, pictureOf(t, 5, 4))
	if now.ID == old.ID || now.Name != "Mặt trước" || *now.FolderID != folder || now.Width != 5 || now.Uses != 4 {
		t.Errorf("replaced: %+v", now)
	}
	var product struct {
		Images   []struct{ ID, Alt string }
		Variants []struct{ ImageIDs []string }
	}
	b.want(200, "GET", path, "").decode(t, &product)
	if product.Images[1].ID != now.ID || product.Images[1].Alt != "Front" || !slices.Equal(product.Variants[0].ImageIDs, []string{now.ID, other.ID}) {
		t.Errorf("the product: %+v", product)
	}
	if got := visitor.look(); got.Logo.ID != now.ID || got.Logo.Width != 5 {
		t.Errorf("the website: %+v", got)
	}
	if got := visitor.home()[1].Image; got.ID != now.ID || got.Width != 5 {
		t.Errorf("beside texts: %+v", got)
	}

	// Addresses that went out still lead there, also after the next one.
	last := replace(now.ID, pictureOf(t, 6, 4))
	for _, id := range []string{old.ID, now.ID} {
		if got := visitor.want(200, "GET", "/images/"+id, ""); got.body != pictureOf(t, 6, 4) {
			t.Errorf("%s leads to another image", id)
		}
	}
	visitor.c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	for _, small := range []string{"?size=thumb", "?width=480"} {
		if got := visitor.want(302, "GET", "/images/"+old.ID+small, ""); got.header.Get("Location") != "/images/"+last.ID+small || strings.Contains(got.header.Get("Cache-Control"), "immutable") {
			t.Errorf("leads to %v", got.header)
		}
	}
	b.want(404, "POST", "/v1/images/"+old.ID+"/replace", pictureOf(t, 7, 7), "Content-Type", "image/png")
	b.want(415, "POST", "/v1/images/"+last.ID+"/replace", "<svg/>", "Content-Type", "image/png")
	b.says(200, "GET", "/v1/activity?subject=images", "", `"title":"Mặt trước"`)
}

func TestImagesInDescriptions(t *testing.T) {
	b, visitor, p := openTranslated(t)
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	english := path + "/translations/en"
	front, label, spare := b.addImage("Front", 0, pictureOf(t, 30, 20)), b.addImage("Label", 0, pictureOf(t, 40, 40)), b.addImage("Spare", 0, pictureOf(t, 2, 2))
	tag := func(id string) string { return `<img src="/images/` + id + `" alt="A &lt;b&gt;">` }
	// describe saves a description, and returns what is left of it.
	describe := func(path, field, html string) string {
		t.Helper()
		body, _ := json.Marshal(map[string]string{field: html})
		var out map[string]any
		b.want(200, "PATCH", path, string(body)).decode(t, &out)
		return out[field].(string)
	}

	odd := `<img src="https://example.com/a.png" alt="x"><img src="/v1/me"><img src="/images/` + front.ID + `/../x"><img alt="y"><img src="data:image/png;base64,AA=="><a href="//example.com/x">z</a>`
	want := "<p>Soft</p>" + tag(front.ID) + "z"
	if got := describe(path, "description", strings.Replace("<p>Soft</p>"+tag(front.ID)+odd, "<img ", `<img onerror="x()" style="width:1px" `, 1)); got != want {
		t.Errorf("saved %s\nwant  %s", got, want)
	}
	odd = `<figure data-align="left" data-width="50" data-x="1" onclick="x()">` + tag(label.ID) + `<figcaption style="top:0">Etikett</figcaption></figure><figure data-align="top" data-width="5000"></figure>`
	want = `<figure data-align="left" data-width="50">` + tag(label.ID) + `<figcaption>Etikett</figcaption></figure><figure></figure>`
	if got := describe(english, "translatedDescription", odd); got != want {
		t.Errorf("saved %s\nwant  %s", got, want)
	}
	if one := b.image(front.ID); one.Uses != 1 || len(one.UsedBy) != 1 || one.UsedBy[0].Kind != "description" || one.UsedBy[0].Title != "Áo lụa" {
		t.Errorf("shown at: %+v", one)
	}
	b.says(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(front.ID, label.ID, spare.ID)), `"count":1`)
	b.says(409, "PATCH", path, fmt.Sprintf(`{"description":%q}`, `<img src="/images/`+spare.ID+`">`), "không còn nữa")

	reads := func(language, want string) {
		t.Helper()
		var got struct{ Description string }
		visitor.want(200, "GET", "/v1/store/products/tee", "", "Accept-Language", language).decode(t, &got)
		if got.Description != want {
			t.Errorf("in %s: %s\nwant %s", language, got.Description, want)
		}
	}
	reads("vi", `<p>Soft</p><img loading="lazy" width="30" height="20" src="/images/`+front.ID+`" alt="A &lt;b&gt;">z`)
	reads("en", strings.Replace(want, "<img", `<img loading="lazy" width="40" height="40"`, 1))

	// Another one takes its place, which is no reason to look at the translation again.
	var now mediaImage
	b.want(200, "POST", "/v1/images/"+front.ID+"/replace", pictureOf(t, 50, 10), "Content-Type", "image/png").decode(t, &now)
	reads("vi", `<p>Soft</p><img loading="lazy" width="50" height="10" src="/images/`+now.ID+`" alt="A &lt;b&gt;">z`)
	b.says(200, "GET", english, "", `"descriptionOutdated":false`)
	if now.Uses != 1 {
		t.Errorf("after replacing: %+v", now)
	}

	// The same one in both stays until neither shows it.
	describe(english, "translatedDescription", tag(now.ID)+tag(now.ID))
	describe(path, "description", "<p>Soft</p>")
	if one, other := b.image(now.ID), b.image(label.ID); one.Uses != 1 || other.Uses != 0 {
		t.Errorf("only in English: %+v, %+v", one, other)
	}
	b.want(200, "PATCH", path, `{"title":"Áo"}`)
	if one := b.image(now.ID); one.Uses != 1 {
		t.Errorf("after another title: %+v", one)
	}
	describe(english, "translatedDescription", "")
	b.says(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(now.ID, label.ID)), `"count":2`)
}

func TestImagePermissions(t *testing.T) {
	app := newTestApp(t)
	image := app.login(t, "alice").addImage("A", 0, pictureOf(t, 2, 2))
	for name, c := range map[string]struct {
		permissions []string
		view, edit  int
	}{
		"viewer":   {[]string{"products.view"}, 200, 403},
		"editor":   {[]string{"products.view", "products.edit"}, 200, 200},
		"designer": {[]string{"settings.edit"}, 200, 200},
		"seller":   {[]string{"orders.view"}, 403, 403},
	} {
		b := app.staff(t, name, c.permissions...)
		b.want(c.view, "GET", "/v1/images", "")
		b.want(c.view, "GET", "/v1/images/"+image.ID, "")
		b.want(c.view, "GET", "/v1/image-folders", "")
		b.want(c.edit, "PATCH", "/v1/images/"+image.ID, `{"name":"B"}`)
		b.want(c.edit, "POST", "/v1/images/move", fmt.Sprintf(`{"ids":%s,"folderId":null}`, idList(image.ID)))
		b.want(c.edit, "GET", "/v1/image-storage", "")
	}
	app.browser(t).want(401, "GET", "/v1/images", "")
}

// photo has more detail than a small copy can hold.
func photo(t *testing.T, width, height int, seed uint32) string {
	t.Helper()
	img := image.NewGray(image.Rect(0, 0, width, height))
	for i := range img.Pix {
		seed = seed*1664525 + 1013904223
		img.Pix[i] = uint8(seed >> 24)
	}
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		t.Fatal(err)
	}
	return out.String()
}

// until waits for the queue.
func until(t *testing.T, what string, done func() bool) {
	t.Helper()
	for start := time.Now(); !done(); time.Sleep(50 * time.Millisecond) {
		if time.Since(start) > 20*time.Second {
			t.Fatalf("%s took too long", what)
		}
	}
}

func TestSmallCopies(t *testing.T) {
	b, _, _ := openShop(t)
	count := func(sql string) int { return get[int](t, b.app, sql) }
	picture := photo(t, 600, 300, 1)
	good, broken := b.upload(picture), b.upload(picture[:len(picture)/2])

	// Until the job has run, the image itself stands in. Asking for a small one
	// makes nothing: anyone can do that.
	visitor := b.app.browser(t)
	for _, size := range []string{"size=thumb", "width=480"} {
		if full := visitor.want(200, "GET", "/images/"+good+"?"+size, ""); full.body != picture || full.header.Get("Cache-Control") != "public, max-age=60" {
			t.Errorf("%s before the job: %d bytes, %v", size, len(full.body), full.header)
		}
	}
	if left := count(`SELECT count(*) FROM image WHERE thumb IS NULL AND widths IS NULL`); left != 2 {
		t.Errorf("%d images without small copies, want 2", left)
	}

	// Jobs of two servers don't get in each other's way.
	files, err := media.Open(b.app.pool, media.Config{Store: "database"})
	if err != nil {
		t.Fatal(err)
	}
	// As if it was from before there were copies.
	b.app.exec(t, `UPDATE image SET hash = NULL, size = 0, width = NULL, height = NULL`)
	var wg sync.WaitGroup
	for range 2 {
		wg.Go(func() {
			if err := media.NewPreviewsWorker(files).Work(t.Context(), &river.Job[media.PreviewsArgs]{}); err != nil {
				t.Error(err)
			}
		})
	}
	wg.Wait()
	for _, c := range []struct {
		size, format  string
		width, height int
	}{
		{"size=thumb", "jpeg", 120, 120},
		{"width=1", "webp", 160, 80},
		{"width=160", "webp", 160, 80},
		{"width=161", "webp", 480, 240}, // The next larger one.
		{"width=800", "png", 600, 300},  // There is no larger one than the image itself.
		{"width=-1", "png", 600, 300},
		{"width=wide", "png", 600, 300},
	} {
		got := visitor.want(200, "GET", "/images/"+good+"?"+c.size, "")
		is, format, err := image.DecodeConfig(strings.NewReader(got.body))
		if err != nil || format != c.format || is.Width != c.width || is.Height != c.height {
			t.Errorf("%s: %v %s %v", c.size, is, format, err)
		}
		if got.header.Get("Content-Type") != "image/"+c.format || !strings.Contains(got.header.Get("Cache-Control"), "immutable") {
			t.Errorf("%s: %v", c.size, got.header)
		}
	}
	// The image itself stands in for what can't be read.
	for _, size := range []string{"size=thumb", "width=480"} {
		if full := visitor.want(200, "GET", "/images/"+broken+"?"+size, ""); full.body != picture[:len(picture)/2] || full.header.Get("Content-Type") != "image/png" || full.header.Get("Cache-Control") != "public, max-age=86400" {
			t.Errorf("%s of a broken image: %d bytes, %v", size, len(full.body), full.header)
		}
	}
	if full := visitor.want(200, "GET", "/images/"+good, ""); full.body != picture {
		t.Error("the image changed")
	}
	if left := count(`SELECT count(*) FROM image WHERE widths IS NULL`); left != 0 {
		t.Errorf("%d images are tried again", left)
	}
	if again := b.addImage("", 0, picture); !again.Existing || again.Size != len(picture) || again.Width != 600 {
		t.Errorf("what the job found out: %+v", again)
	}
	visitor.want(404, "GET", "/images/6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11?size=thumb", "")
	visitor.want(404, "GET", "/images/nope?width=480", "")

	// The real queue does it too, shortly after the upload.
	b.app.startJobs(t)
	b.upload(photo(t, 600, 300, 2))
	until(t, "the small copies", func() bool { return count(`SELECT count(*) FROM image_copy`) == 4 })
	b.want(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(good)))
	if left := count(`SELECT count(*) FROM image_copy`); left != 2 {
		t.Errorf("%d copies are left, want those of the other image", left)
	}
}

func TestImagesMoveBetweenPlaces(t *testing.T) {
	bucket := s3test.New(t)
	dir := t.TempDir()
	places := func(store string) func(*config.Config) {
		return func(cfg *config.Config) {
			cfg.Images = config.Images{Store: store, Dir: dir, S3: config.S3{Endpoint: bucket.URL, Region: "us-east-1", Bucket: s3test.Bucket, AccessKeyID: s3test.KeyID, SecretAccessKey: s3test.Secret}}
		}
	}
	first := newTestApp(t)
	pictures := map[string]string{}
	b := first.login(t, "alice")
	for i := range 3 {
		picture := photo(t, 500, 300, uint32(i))
		pictures[b.addImage(fmt.Sprint(i), 0, picture).ID] = picture
	}
	onDisk := func() int {
		found, err := filepath.Glob(filepath.Join(dir, "*", "*"))
		if err != nil {
			t.Fatal(err)
		}
		return len(found)
	}

	// Each server starts with the images where the one before it left them, adds one, and deletes one.
	for i, store := range []string{"local", "s3", "database", "s3", "local"} {
		app := first.restarted(t, places(store))
		if err := app.jobs.Start(t.Context()); err != nil {
			t.Fatal(err)
		}
		staff := app.login(t, "alice")
		picture := photo(t, 500, 300, uint32(10+i))
		added := staff.addImage("new", 0, picture)
		pictures[added.ID] = picture
		for id := range pictures {
			staff.want(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(id)))
			delete(pictures, id)
			break
		}
		until(t, "moving to "+store, func() bool {
			done := get[bool](t, app, `SELECT count(*) = 3 AND bool_and(store = $1 AND widths = '{160,480}') FROM image`, store) &&
				get[int](t, app, `SELECT count(*) FROM image_copy`) == map[bool]int{true: 6}[store == "database"]
			files, objects := 0, 0
			if store == "local" {
				files = 9
			}
			if store == "s3" {
				objects = 9
			}
			return done && onDisk() == files && len(bucket.Files()) == objects
		})
		visitor := app.browser(t)
		for id, picture := range pictures {
			if got := visitor.want(200, "GET", "/images/"+id, ""); got.body != picture || got.header.Get("Content-Type") != "image/png" {
				t.Errorf("%s: %d bytes of %d, %v", store, len(got.body), len(picture), got.header)
			}
			got := visitor.want(200, "GET", "/images/"+id+"?width=480", "")
			if is, format, _ := image.DecodeConfig(strings.NewReader(got.body)); got.header.Get("Content-Type") != "image/webp" || format != "webp" || is.Width != 480 {
				t.Errorf("%s: a copy of %d pixels, %v", store, is.Width, got.header)
			}
			if store == "s3" && (bucket.Kind(id) != "image/png" || bucket.Kind(id+"-480") != "image/webp") {
				t.Errorf("the bucket has %s, %s", bucket.Kind(id), bucket.Kind(id+"-480"))
			}
		}
		staff.says(200, "GET", "/v1/image-storage", "", fmt.Sprintf(`"store":%q`, store))
		if err := app.jobs.Stop(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
}

func TestDeletedWhileItsSmallCopyIsMade(t *testing.T) {
	bucket := s3test.New(t)
	arrives, letIn, stored := make(chan struct{}), make(chan struct{}), make(chan struct{})
	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPut && strings.HasSuffix(r.URL.Path, "-480") {
			close(arrives)
			<-letIn
			defer close(stored)
		}
		bucket.ServeHTTP(w, r)
	}))
	t.Cleanup(slow.Close)
	app := newTestApp(t, func(cfg *config.Config) {
		cfg.Images = config.Images{Store: "s3", S3: config.S3{Endpoint: slow.URL, Region: "us-east-1", Bucket: s3test.Bucket, AccessKeyID: s3test.KeyID, SecretAccessKey: s3test.Secret}}
	})
	app.startJobs(t)
	b := app.login(t, "alice")
	image := b.addImage("A", 0, photo(t, 500, 300, 1))
	<-arrives
	b.want(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(image.ID)))
	until(t, "deleting the image", func() bool { return len(bucket.Files()) == 0 })
	close(letIn)
	<-stored
	until(t, "deleting the copy that came later", func() bool { return len(bucket.Files()) == 0 })
}

// Both jobs run when the API starts. An image whose small copies are made while it's being moved doesn't wait for the
// next round, ten minutes later.
func TestMovedWhileItsSmallCopiesAreMade(t *testing.T) {
	bucket := s3test.New(t)
	first := newTestApp(t)
	first.login(t, "alice").addImage("A", 0, photo(t, 500, 300, 1))
	var once sync.Once
	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPut {
			once.Do(func() {
				files, err := media.Open(first.pool, media.Config{Store: "database"})
				if err == nil {
					err = media.NewPreviewsWorker(files).Work(t.Context(), &river.Job[media.PreviewsArgs]{})
				}
				if err != nil {
					t.Error(err)
				}
			})
		}
		bucket.ServeHTTP(w, r)
	}))
	t.Cleanup(slow.Close)
	files, err := media.Open(first.pool, media.Config{Store: "s3", S3: media.S3{Endpoint: slow.URL, Region: "us-east-1", Bucket: s3test.Bucket, AccessKeyID: s3test.KeyID, SecretAccessKey: s3test.Secret}})
	if err != nil {
		t.Fatal(err)
	}
	workers := river.NewWorkers()
	river.AddWorker(workers, media.NewMoveWorker(files))
	river.AddWorker(workers, media.NewDeleteFilesWorker(files))
	jobs, err := river.NewClient(riverpgxv5.New(first.pool), &river.Config{Workers: workers, Queues: map[string]river.QueueConfig{media.FilesQueue: {MaxWorkers: 1}}})
	if err != nil {
		t.Fatal(err)
	}
	if err := jobs.Start(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := jobs.Insert(t.Context(), media.MoveArgs{}, nil); err != nil {
		t.Fatal(err)
	}
	until(t, "moving the image with its copies", func() bool {
		return get[bool](t, first, `SELECT store = 's3' AND widths = '{160,480}' FROM image`) && len(bucket.Files()) == 3
	})
	if err := jobs.Stop(t.Context()); err != nil {
		t.Fatal(err)
	}
}

func TestPlaceForImagesIsDown(t *testing.T) {
	bucket := s3test.New(t)
	s3 := func(cfg *config.Config) {
		cfg.Images = config.Images{Store: "s3", S3: config.S3{Endpoint: bucket.URL, Region: "us-east-1", Bucket: s3test.Bucket, AccessKeyID: s3test.KeyID, SecretAccessKey: s3test.Secret}}
	}
	app := newTestApp(t, s3)
	b := app.login(t, "alice")
	image := b.addImage("A", 0, pictureOf(t, 2, 2))
	b.says(200, "GET", "/v1/image-storage", "", `"works":true`)
	bucket.SetDown(true)
	b.says(200, "GET", "/v1/image-storage", "", `"works":false`)
	if got := b.want(502, "POST", "/v1/images", pictureOf(t, 3, 3), "Content-Type", "image/png"); !strings.Contains(got.body, "Chưa lưu được ảnh") {
		t.Errorf("says %s", got.body)
	}
	b.want(500, "GET", "/images/"+image.ID, "")
	if n := get[int](t, app, `SELECT count(*) FROM image`); n != 1 {
		t.Errorf("%d images", n)
	}
	// The shop still opens.
	app.restarted(t, s3)

	// Without the settings for the bucket, the images that are still there count as stuck.
	bucket.SetDown(false)
	b = app.restarted(t).login(t, "alice")
	b.says(200, "GET", "/v1/image-storage", "", `"waiting":1,"stuck":1`)
	b.want(500, "GET", "/images/"+image.ID, "")
	b.want(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(image.ID)))

	// A file that someone took away is no reason for an error page.
	dir := t.TempDir()
	b = app.restarted(t, func(cfg *config.Config) { cfg.Images = config.Images{Store: "local", Dir: dir} }).login(t, "alice")
	gone := b.addImage("B", 0, pictureOf(t, 4, 4))
	if err := os.RemoveAll(filepath.Join(dir, gone.ID[:2])); err != nil {
		t.Fatal(err)
	}
	b.want(404, "GET", "/images/"+gone.ID, "")
}
