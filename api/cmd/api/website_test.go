package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"
)

type websiteBanner struct {
	ID                           int64
	Visible                      bool
	Title, Link, LinkTitle, Slug string
	LinkID                       *int64
}

type websiteImage struct {
	ID            string
	Width, Height int
}

type websiteLook struct {
	Logo                           *websiteImage
	BrandColor, GroundColor, Fonts string
	Banners                        []websiteBanner
}

type websiteItem struct {
	ID                  int64
	Title, Body, Detail string
	Rating              int
	ImageID             *string
}

type websiteBlock struct {
	ID                        int64
	Type, Title, Source, Look string
	Visible                   bool
	Count                     int
	CollectionID              *int64
	CollectionTitle           string
	CategoryIDs               []int64
	Categories                []struct{ Label string }
	Banners                   []websiteBanner
	Image                     *websiteImage
	ImageID                   *string
	Side, Body, Button, HTML  string
	Images                    []websiteImage
	Items                     []websiteItem
	Video                     string
	EndsAt                    *time.Time
	SecondsLeft               int
	Link, LinkTitle, Slug     string
	LinkID                    *int64
	Shelf                     *struct {
		Place *struct{ Slug, Title string }
		Total int
		From  *int64
		Items []struct{ Handle, Title string }
	}
}

// look is what customers get.
func (b *browser) look() websiteLook {
	b.t.Helper()
	var shop struct{ Look websiteLook }
	b.want(200, "GET", "/v1/store/shop", "").decode(b.t, &shop)
	return shop.Look
}

// home is what customers get. The menu says the same without the products, to have something to show meanwhile.
func (b *browser) home(header ...string) []websiteBlock {
	b.t.Helper()
	var page struct{ Blocks []websiteBlock }
	b.want(200, "GET", "/v1/store/home", "", header...).decode(b.t, &page)
	var shop struct{ Home []websiteBlock }
	b.want(200, "GET", "/v1/store/shop", "", header...).decode(b.t, &shop)
	for i, block := range page.Blocks {
		block.Shelf, block.HTML, block.Images, block.Items = nil, "", []websiteImage{}, nil
		if i < len(shop.Home) {
			block.SecondsLeft = shop.Home[i].SecondsLeft // Asked a moment later.
		}
		if i >= len(shop.Home) || !reflect.DeepEqual(shop.Home[i], block) {
			b.t.Errorf("the menu has another home page: %+v, want %+v", shop.Home, page.Blocks)
		}
	}
	return page.Blocks
}

func (b *browser) saveLook(body string) (saved struct{ Blocks []websiteBlock }) {
	b.t.Helper()
	b.want(200, "PATCH", "/v1/website-settings", body).decode(b.t, &saved)
	return saved
}

// block is one as the panel sends it.
func block(id int64, kind, more string) string {
	fields := map[string]any{"id": id, "type": kind, "visible": true, "collectionId": nil, "title": "", "source": "popular", "look": "grid", "count": 8, "categoryIds": []int64{}, "banners": []any{},
		"imageId": nil, "side": "left", "body": "", "html": "", "button": "", "link": "none", "linkId": nil, "items": []any{}, "video": "", "endsAt": nil}
	if err := json.Unmarshal([]byte("{"+more+"}"), &fields); err != nil {
		panic(err)
	}
	out, _ := json.Marshal(fields)
	return string(out)
}

func titles(banners []websiteBanner) (all []string) {
	for _, b := range banners {
		all = append(all, b.Title)
	}
	return all
}

func pictureOf(t *testing.T, width, height int) string {
	t.Helper()
	var picture bytes.Buffer
	if err := png.Encode(&picture, image.NewGray(image.Rect(0, 0, width, height))); err != nil {
		t.Fatal(err)
	}
	return picture.String()
}

func TestWebsiteLook(t *testing.T) {
	admin, visitor, _ := openWebsite(t)
	if got := visitor.look(); got.Logo != nil || got.BrandColor != "#2b3a63" || got.GroundColor != "#f3f1ec" || got.Fonts != "modern" {
		t.Errorf("before anyone changed it: %+v", got)
	}

	// Whoever designs the website needs nothing else, not even to upload a logo.
	designer := admin.app.staff(t, "designer", "settings.edit")
	var logo struct{ ID string }
	designer.want(201, "POST", "/v1/images", pictureOf(t, 300, 80), "Content-Type", "image/png").decode(t, &logo)
	admin.app.staff(t, "writer", "products.edit").want(403, "PATCH", "/v1/website-settings", `{"fonts":"soft"}`)
	designer.saveLook(fmt.Sprintf(`{"logoImageId":%q,"brandColor":"#7a3b2e","groundColor":"#ffffff","fonts":"classic"}`, logo.ID))
	if got := visitor.look(); got.Logo == nil || got.Logo.ID != logo.ID || got.Logo.Width != 300 || got.Logo.Height != 80 || got.BrandColor != "#7a3b2e" || got.GroundColor != "#ffffff" || got.Fonts != "classic" {
		t.Errorf("after: %+v", got)
	}
	for _, body := range []string{`{"brandColor":"red"}`, `{"brandColor":null}`, `{"groundColor":"#2b3a63"}`, `{"groundColor":null}`, `{"fonts":"papyrus"}`, `{"brandColor":"#ffeeff"}`} {
		designer.want(422, "PATCH", "/v1/website-settings", body)
	}
	designer.want(409, "PATCH", "/v1/website-settings", `{"logoImageId":"6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11"}`)
	designer.want(409, "PATCH", "/v1/website-settings", `{"fonts":"soft","seen":{"fonts":"modern"}}`)
}

func TestWebsiteBanners(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	var category, collection ref
	staff.want(201, "POST", "/v1/categories", `{"name":"Áo"}`).decode(t, &category)
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"categoryId":%d}`, category.ID))
	staff.want(201, "POST", "/v1/collections", `{"title":"Trống","handle":"trong"}`).decode(t, &collection)
	picture, phone := staff.upload(pictureOf(t, 12, 5)), staff.upload(pictureOf(t, 4, 5))
	banner := func(id int64, title, more string) string {
		return fmt.Sprintf(`{"id":%d,"visible":true,"layout":"split","imageId":%q,"phoneImageId":%q,"title":%q,"body":"","button":"",%s}`, id, picture, phone, title, more)
	}

	save := func(id int64, banners ...string) []websiteBanner {
		t.Helper()
		return staff.saveLook(`{"blocks":[` + block(id, "banner", `"banners":[`+strings.Join(banners, ",")+`]`) + `]}`).Blocks[0].Banners
	}
	refuse := func(status int, banners string) {
		t.Helper()
		staff.want(status, "PATCH", "/v1/website-settings", `{"blocks":[`+block(0, "banner", `"banners":[`+banners+`]`)+`]}`)
	}

	saved := save(0,
		banner(0, "Hàng mới", `"link":"newest","linkId":null`), banner(0, "Áo hè", fmt.Sprintf(`"link":"category","linkId":%d`, category.ID)),
		banner(0, "Áo thun", fmt.Sprintf(`"link":"product","linkId":%d`, p.ID)), banner(0, "Bộ trống", fmt.Sprintf(`"link":"collection","linkId":%d`, collection.ID)),
	)
	if saved[1].LinkTitle != "Áo" || saved[1].LinkID == nil || *saved[1].LinkID != category.ID || saved[0].LinkID != nil {
		t.Errorf("saved: %+v", saved)
	}
	links := func(want string) {
		t.Helper()
		var got []string
		for _, b := range visitor.home()[0].Banners {
			got = append(got, strings.TrimSuffix(b.Link+":"+b.Slug, ":"))
		}
		if fmt.Sprint(got) != want {
			t.Errorf("banners lead to %v, want %s", got, want)
		}
	}
	links("[newest category:ao product:tee none]") // Nobody can buy anything in the collection.
	if old := visitor.look().Banners; !reflect.DeepEqual(old, visitor.home()[0].Banners) {
		t.Errorf("a website from before the blocks gets %+v", old)
	}
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"draft"}`)
	links("[newest none none none]")
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"active"}`)

	// In another order, with one hidden and one gone. The rest are still the same ones.
	hidden := strings.Replace(banner(saved[1].ID, "Áo hè", `"link":"all","linkId":null`), "true", "false", 1)
	id := visitor.home()[0].ID
	again := save(id, banner(saved[2].ID, " Áo thun ", fmt.Sprintf(`"link":"product","linkId":%d`, p.ID)), hidden, banner(saved[0].ID, "Hàng mới", `"link":"newest","linkId":null`))
	if got := titles(again); !slices.Equal(got, []string{"Áo thun", "Áo hè", "Hàng mới"}) || again[0].ID != saved[2].ID || again[2].ID != saved[0].ID {
		t.Errorf("again: %+v", again)
	}
	links("[product:tee newest]")
	log := staff.want(200, "GET", "/v1/activity", "").body
	for _, change := range []string{`{"field":"banners","item":"Bộ trống","kind":"removed"}`, `{"field":"visible","item":"Áo hè","kind":"changed","from":true,"to":false}`} {
		if !strings.Contains(log, change) {
			t.Errorf("the log lacks %s: %s", change, log)
		}
	}

	for _, wrong := range []string{banner(0, "", `"link":"all","linkId":null`), banner(0, " ", `"link":"all","linkId":null`), banner(0, "A", `"link":"category","linkId":null`), banner(0, "A", `"link":"home","linkId":null`)} {
		refuse(422, wrong)
	}
	refuse(422, strings.TrimSuffix(strings.Repeat(banner(0, "A", `"link":"all","linkId":null`)+",", 7), ","))

	// Its texts have translations like everything that customers read, by who may change them.
	word := `{"language":"en","words":[{"kind":"banner","name":"Hàng mới","text":"New in"}]}`
	staff.app.staff(t, "translator", "products.view", "products.edit").says(403, "PUT", "/v1/translations/words", word, "giao diện trang bán hàng")
	staff.want(204, "PUT", "/v1/translations/words", word)
	if got := titles(visitor.home("Accept-Language", "en")[0].Banners); !slices.Equal(got, []string{"Áo thun", "New in"}) {
		t.Errorf("in English: %q", got)
	}

	// What a banner leads to can be deleted.
	staff.want(204, "DELETE", fmt.Sprintf("/v1/products/%d", p.ID), "")
	links("[none newest]")
}

func TestWebsiteWords(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	var category, collection ref
	staff.want(201, "POST", "/v1/categories", `{"name":"Áo"}`).decode(t, &category)
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"categoryId":%d}`, category.ID))
	staff.want(201, "POST", "/v1/collections", fmt.Sprintf(`{"title":"Hè","handle":"he","includedIds":[%d]}`, p.ID)).decode(t, &collection)
	image := fmt.Sprintf(`"imageId":%q,`, staff.upload(pictureOf(t, 12, 9)))
	save := func(blocks ...string) []websiteBlock {
		t.Helper()
		return staff.saveLook(`{"blocks":[` + strings.Join(blocks, ",") + `]}`).Blocks
	}
	to := func(kind string, id int64) string { return fmt.Sprintf(`,"link":%q,"linkId":%d`, kind, id) }
	links := func(want string) {
		t.Helper()
		var got []string
		for _, b := range visitor.home() {
			got = append(got, strings.TrimSuffix(b.Link+":"+b.Slug, ":"))
		}
		if fmt.Sprint(got) != want {
			t.Errorf("the buttons lead to %v, want %s", got, want)
		}
	}

	saved := save(
		block(0, "picture", image+`"side":"right","title":" Xưởng may ","body":" Từ 1998.\n\nỞ Nam Định. ","button":"Đọc tiếp"`+to("product", p.ID)),
		block(0, "text", `"body":"Nghỉ lễ đến mùng 5."`), block(0, "text", `"title":"Hè"`+to("collection", collection.ID)), block(0, "text", `"title":"Áo"`+to("category", category.ID)),
	)
	if got := saved[0]; got.Title != "Xưởng may" || got.Body != "Từ 1998.\n\nỞ Nam Định." || got.LinkTitle != "Tee" || *got.LinkID != p.ID || saved[2].LinkTitle != "Hè" || saved[3].LinkTitle != "Áo" || saved[1].LinkID != nil {
		t.Errorf("saved: %+v", saved)
	}
	page := visitor.home()
	if got := page[0]; got.Side != "right" || got.Image == nil || got.Image.Width != 12 || got.Image.Height != 9 || got.Button != "Đọc tiếp" || page[1].Image != nil {
		t.Errorf("the page: %+v", page)
	}
	links("[product:tee none collection:he category:ao]")
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"draft"}`)
	links("[none none none none]") // Nobody can buy anything there.
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"active"}`)

	staff.want(204, "PUT", "/v1/translations/words", `{"language":"en","words":[{"kind":"banner","name":"Xưởng may","text":"Our workshop"},{"kind":"banner","name":"Từ 1998.\n\nỞ Nam Định.","text":"Since 1998."},{"kind":"banner","name":"Đọc tiếp","text":"Read on"}]}`)
	if got := visitor.home("Accept-Language", "en")[0]; got.Title != "Our workshop" || got.Body != "Since 1998." || got.Button != "Read on" {
		t.Errorf("in English: %+v", got)
	}
	staff.says(200, "GET", "/v1/translations/words?language=en&kind=banner", "", "Nghỉ lễ đến mùng 5.")

	staff.want(200, "PATCH", "/v1/website-settings", `{"blocks":[`+block(saved[0].ID, "picture", image+`"title":"Xưởng may","body":"Từ 1998."`)+`]}`)
	log := staff.want(200, "GET", "/v1/activity", "").body
	for _, change := range []string{`{"field":"side","item":"Xưởng may","kind":"changed","from":"right","to":"left"}`, `{"field":"linkTitle","item":"Xưởng may","kind":"changed","from":"Tee","to":""}`} {
		if !strings.Contains(log, change) {
			t.Errorf("the log lacks %s: %s", change, log)
		}
	}

	refuse := func(status int, wrong, says string) {
		t.Helper()
		staff.says(status, "PATCH", "/v1/website-settings", `{"blocks":[`+wrong+`]}`, says)
	}
	refuse(422, block(0, "picture", `"title":"A"`), "Chọn ảnh")
	refuse(422, block(0, "picture", image+`"title":" ","body":"\n"`), "Nhập tiêu đề hoặc nội dung")
	refuse(422, block(0, "text", ""), "Nhập tiêu đề hoặc nội dung")
	refuse(422, block(0, "text", `"title":"A","link":"product"`), "Chọn trang")
	refuse(422, block(0, "text", `"title":"A","side":"top"`), "")
	refuse(422, block(0, "text", `"body":"`+strings.Repeat("ộ", 1001)+`"`), "")
	refuse(409, block(0, "picture", `"title":"A","imageId":"6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11"`), "ảnh không còn")
	refuse(409, block(0, "text", `"title":"A"`+to("product", 999)), "vừa chọn không còn")

	// What a button leads to can be deleted. The texts stay.
	save(block(0, "text", `"title":"Tee"`+to("product", p.ID)), block(0, "text", `"title":"Hè"`+to("collection", collection.ID)), block(0, "text", `"title":"Áo"`+to("category", category.ID)))
	staff.want(204, "DELETE", fmt.Sprintf("/v1/collections/%d", collection.ID), "")
	links("[product:tee none category:ao]")
	staff.want(204, "DELETE", fmt.Sprintf("/v1/products/%d", p.ID), "")
	staff.want(204, "DELETE", fmt.Sprintf("/v1/categories/%d", category.ID), "")
	links("[none none none]")
}

func TestWebsiteBlocks(t *testing.T) {
	staff, visitor, tee := openWebsite(t)
	var category, empty ref
	staff.want(201, "POST", "/v1/categories", `{"name":"Áo"}`).decode(t, &category)
	staff.want(201, "POST", "/v1/categories", `{"name":"Mũ"}`).decode(t, &empty)
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", tee.ID), fmt.Sprintf(`{"categoryId":%d}`, category.ID))
	var polo productDetail
	staff.want(201, "POST", "/v1/products", `{"title":"Polo","handle":"polo","status":"active","options":[],"variants":[{"optionValues":[],"price":250000,"tracked":false,"requiresShipping":true,"taxable":true,"oversell":false}]}`).decode(t, &polo)
	var website struct{ Items []ref }
	staff.want(200, "GET", "/v1/channels", "").decode(t, &website)
	for _, channel := range website.Items {
		staff.want(200, "POST", fmt.Sprintf("/v1/channels/%d/publish-all", channel.ID), "")
	}
	collection := func(title, handle string, products ...int64) (made ref) {
		t.Helper()
		ids, _ := json.Marshal(products)
		staff.want(201, "POST", "/v1/collections", fmt.Sprintf(`{"title":%q,"handle":%q,"includedIds":%s}`, title, handle, ids)).decode(t, &made)
		return made
	}
	first, second := collection("Cả hai", "ca-hai", tee.ID, polo.ID), collection("Chỉ polo", "chi-polo", polo.ID)

	// Every shop starts with the same page.
	var kinds []string
	start := visitor.home()
	for _, b := range start {
		kinds = append(kinds, b.Type)
	}
	if want := []string{"collection", "categories", "products", "products", "promises"}; !slices.Equal(kinds, want) {
		t.Fatalf("the page starts with %v, want %v", kinds, want)
	}
	if hero := start[0].Shelf; hero.Place == nil || hero.Place.Slug != "ca-hai" || hero.Total != 2 || *hero.From != 100_000 || len(hero.Items) != 2 {
		t.Errorf("the first collection: %+v", hero)
	}
	if popular, newest := start[2], start[3]; popular.Look != "grid" || popular.Count != 8 || popular.Shelf.Total != 2 || newest.Source != "newest" || newest.Count != 3 || newest.Shelf.Items[0].Handle != "polo" {
		t.Errorf("products: %+v, %+v", popular, newest)
	}

	ofSecond := fmt.Sprintf(`"source":"collection","collectionId":%d,"title":" Áo có cổ ","count":4`, second.ID)
	saved := staff.saveLook(`{"blocks":[` + strings.Join([]string{
		block(start[4].ID, "promises", ""), block(0, "products", ofSecond), block(start[2].ID, "products", `"visible":false`),
		block(0, "categories", fmt.Sprintf(`"categoryIds":[%d,%d]`, empty.ID, category.ID)), block(0, "collection", fmt.Sprintf(`"collectionId":%d`, second.ID)),
	}, ",") + `]}`).Blocks
	if len(saved) != 5 || saved[0].ID != start[4].ID || saved[1].Title != "Áo có cổ" || saved[1].CollectionTitle != "Chỉ polo" || saved[2].Visible || fmt.Sprint(saved[3].Categories) != "[{Mũ} {Áo}]" {
		t.Errorf("saved: %+v", saved)
	}
	page := visitor.home()
	if len(page) != 4 || page[0].Type != "promises" || page[1].Shelf.Place.Slug != "chi-polo" || page[1].Shelf.Total != 1 || page[1].Shelf.Items[0].Handle != "polo" || !slices.Equal(page[2].CategoryIDs, []int64{empty.ID, category.ID}) || page[3].Shelf.Total != 1 {
		t.Errorf("the page: %+v", page)
	}
	log := staff.want(200, "GET", "/v1/activity", "").body
	for _, change := range []string{`{"field":"blocks","item":"Áo có cổ","kind":"added"}`, `{"field":"blocks","item":"collection","kind":"removed"}`, `{"field":"visible","item":"products","kind":"changed","from":true,"to":false}`} {
		if !strings.Contains(log, change) {
			t.Errorf("the log lacks %s: %s", change, log)
		}
	}

	// Its titles have translations, like those of banners.
	staff.want(204, "PUT", "/v1/translations/words", `{"language":"en","words":[{"kind":"banner","name":"Áo có cổ","text":"With a collar"},{"kind":"collection","name":"Chỉ polo","text":"Polos"}]}`)
	if english := visitor.home("Accept-Language", "en"); english[1].Title != "With a collar" || english[1].Shelf.Place.Title != "Polos" {
		t.Errorf("in English: %+v", english[1])
	}

	staff.want(409, "PATCH", "/v1/website-settings", `{"blocks":[],"seen":{"blocks":[]}}`)
	for _, wrong := range []string{
		block(0, "products", `"source":"collection"`), block(0, "products", `"count":5`), block(0, "hero", ""), block(0, "products", `"title":"`+strings.Repeat("a", 101)+`"`),
		strings.TrimSuffix(strings.Repeat(block(0, "promises", "")+",", 21), ","),
	} {
		staff.want(422, "PATCH", "/v1/website-settings", `{"blocks":[`+wrong+`]}`)
	}
	staff.says(422, "PATCH", "/v1/website-settings", `{"blocks":[`+block(0, "products", `"title":"a\u0000b"`)+`]}`, "ký tự ẩn")
	staff.want(409, "PATCH", "/v1/website-settings", `{"blocks":[`+block(0, "categories", `"categoryIds":[999]`)+`]}`)

	// What a block is about can be deleted. The block is hidden then, instead of showing something that nobody chose.
	staff.want(204, "DELETE", fmt.Sprintf("/v1/categories/%d", empty.ID), "")
	if page = visitor.home(); len(page) != 4 || !slices.Equal(page[2].CategoryIDs, []int64{category.ID}) {
		t.Errorf("without one of two categories: %+v", page)
	}
	staff.want(204, "DELETE", fmt.Sprintf("/v1/categories/%d", category.ID), "")
	staff.want(204, "DELETE", fmt.Sprintf("/v1/collections/%d", second.ID), "")
	if page = visitor.home(); len(page) != 2 || page[1].Type != "products" || page[1].Shelf.Place != nil || page[1].Shelf.Total != 0 {
		t.Errorf("without the collection and the categories: %+v", page)
	}

	// The first collection is a choice too, and it can be another one later.
	staff.saveLook(`{"blocks":[` + block(0, "collection", "") + `]}`)
	staff.want(204, "DELETE", fmt.Sprintf("/v1/collections/%d", first.ID), "")
	if page = visitor.home(); len(page) != 1 || page[0].Shelf.Place != nil || len(page[0].Shelf.Items) != 0 {
		t.Errorf("without any collection: %+v", page)
	}

	// An empty page is fine too.
	staff.saveLook(`{"blocks":[]}`)
	if page = visitor.home(); len(page) != 0 {
		t.Errorf("an empty page: %+v", page)
	}
}

func TestWebsiteDraft(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	type page struct {
		BrandColor string
		Blocks     []websiteBlock
		Draft      *struct{ SavedAt, SavedBy string }
	}
	type version struct {
		ID                       int64
		PublishedAt, PublishedBy string
	}
	send := func(who *browser, path, body string) (saved page) {
		t.Helper()
		who.want(200, "PATCH", path, body).decode(t, &saved)
		return saved
	}
	open := func() (now page) {
		t.Helper()
		staff.want(200, "GET", "/v1/website-settings", "").decode(t, &now)
		return now
	}
	versions := func() (all []version) {
		t.Helper()
		staff.want(200, "GET", "/v1/website-versions", "").decode(t, &all)
		return all
	}
	old := func(id int64) (look page) {
		t.Helper()
		staff.want(200, "GET", fmt.Sprintf("/v1/website-versions/%d", id), "").decode(t, &look)
		return look
	}
	const live, draft = "/v1/website-settings", "/v1/website-draft"
	start := open()
	if all := versions(); start.Draft != nil || len(all) != 1 || all[0] != (version{}) || !reflect.DeepEqual(old(0), page{start.BrandColor, start.Blocks, nil}) {
		t.Fatalf("a shop starts with %+v, %+v", start, all)
	}

	// Customers see nothing of a draft, and it doesn't have to be finished.
	var category, collection ref
	staff.want(201, "POST", "/v1/categories", `{"name":"Áo"}`).decode(t, &category)
	staff.want(201, "POST", "/v1/collections", `{"title":"Hè","handle":"he"}`).decode(t, &collection)
	image, other := staff.upload(pictureOf(t, 12, 9)), staff.upload(pictureOf(t, 9, 12))
	unfinished := block(0, "banner", `"banners":[{"id":0,"visible":true,"layout":"split","imageId":null,"phoneImageId":null,"title":" ","body":"","button":"","link":"product","linkId":null}]`)
	words := block(0, "text", fmt.Sprintf(`"title":" Tết ","link":"collection","linkId":%d`, collection.ID))
	parts := strings.Join([]string{
		unfinished, words, block(start.Blocks[4].ID, "promises", ""), block(0, "picture", fmt.Sprintf(`"title":"Xưởng","imageId":%q,"link":"product","linkId":%d`, image, p.ID)),
		block(0, "categories", fmt.Sprintf(`"categoryIds":[%d]`, category.ID)), block(0, "collection", fmt.Sprintf(`"collectionId":%d`, collection.ID)),
	}, ",")
	designer := staff.app.staff(t, "designer", "settings.edit")
	staff.app.staff(t, "writer", "products.edit").want(403, "PATCH", draft, `{"fonts":"soft"}`)
	saved := send(designer, draft, `{"blocks":[`+parts+`]}`)
	if b := saved.Blocks; saved.Draft == nil || saved.Draft.SavedBy == "" || b[0].ID != 0 || b[0].Banners[0].Title != "" || b[1].Title != "Tết" || b[1].LinkTitle != "Hè" || b[2].ID != start.Blocks[4].ID || b[3].LinkTitle != "Tee" || b[4].Categories[0].Label != "Áo" {
		t.Errorf("the draft: %+v", saved)
	}
	if got := open(); !reflect.DeepEqual(got, saved) {
		t.Errorf("someone else gets %+v, want %+v", got, saved)
	}
	if got := visitor.home(); len(got) != 5 || got[0].Type != "collection" || len(versions()) != 1 {
		t.Errorf("customers see the draft: %+v", got)
	}
	staff.want(409, "PATCH", draft, `{"blocks":[],"seen":{"blocks":[]}}`)
	staff.says(422, "PATCH", live, `{}`, "Chọn ảnh cho banner")
	staff.says(422, "PATCH", draft, `{"blocks":[`+block(0, "text", `"title":"a\u0000b"`)+`]}`, "ký tự ẩn")
	staff.want(422, "PATCH", draft, `{"fonts":null}`)

	// An image in it can't be deleted, but be replaced.
	staff.says(200, "GET", "/v1/images/"+image, "", `"usedBy":[{"kind":"draft"`)
	staff.says(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":[%q]}`, image), `"count":0`)
	var replaced struct{ ID string }
	staff.want(200, "POST", "/v1/images/"+image+"/replace", pictureOf(t, 30, 30), "Content-Type", "application/octet-stream").decode(t, &replaced)
	staff.says(200, "GET", "/v1/images/"+replaced.ID, "", `"uses":1`)
	if got := open().Blocks[3].ImageID; got == nil || *got != replaced.ID {
		t.Errorf("the draft shows %v, want the new image", got)
	}

	// What it's about can be renamed or deleted meanwhile.
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"title":"Áo thun"}`)
	staff.want(204, "DELETE", fmt.Sprintf("/v1/collections/%d", collection.ID), "")
	staff.want(204, "DELETE", fmt.Sprintf("/v1/categories/%d", category.ID), "")
	if b := open().Blocks; b[1].LinkID != nil || b[1].LinkTitle != "" || b[1].Link != "collection" || b[3].LinkTitle != "Áo thun" || b[4].Visible || len(b[4].Categories) != 0 || b[5].Visible || b[5].CollectionID != nil {
		t.Errorf("after the changes: %+v", b)
	}

	// Two people can work on different parts of it. Publishing takes all of it.
	send(staff, draft, `{"brandColor":"#7a3b2e"}`)
	send(designer, draft, `{"blocks":[`+block(0, "picture", fmt.Sprintf(`"title":"Mới","imageId":%q`, other))+","+block(start.Blocks[4].ID, "promises", "")+`]}`)
	published := send(staff, live, `{}`)
	home := visitor.home()
	if published.Draft != nil || published.BrandColor != "#7a3b2e" || visitor.look().BrandColor != "#7a3b2e" || len(home) != 2 || home[0].Title != "Mới" || home[0].ID == 0 || home[1].ID != start.Blocks[4].ID {
		t.Errorf("published: %+v, customers see %+v", published, home)
	}
	all := versions()
	if len(all) != 2 || all[0].PublishedBy == "" || all[0].PublishedAt == "" || all[1].PublishedBy != "" || all[1].PublishedAt != "" {
		t.Fatalf("versions: %+v", all)
	}
	if got := old(all[1].ID); !reflect.DeepEqual(got, page{start.BrandColor, start.Blocks, nil}) {
		t.Errorf("the first version: %+v, want %+v", got, start)
	}
	if log := staff.want(200, "GET", "/v1/activity?subject=website-settings", "").body; strings.Count(log, `"subject":"website-settings"`) != 1 {
		t.Errorf("only what customers see belongs in the log: %s", log)
	}
	send(staff, live, `{}`) // Nothing new.
	if got := versions(); !reflect.DeepEqual(got, all) {
		t.Errorf("versions: %+v, want %+v", got, all)
	}

	// Back to the first version: the block that is still there is the same one.
	first := strings.Join([]string{block(start.Blocks[0].ID, "collection", ""), block(start.Blocks[4].ID, "promises", "")}, ",")
	again := send(staff, live, `{"blocks":[`+first+`]}`).Blocks
	if again[0].ID == 0 || again[0].Type != "collection" || again[1].ID != start.Blocks[4].ID || len(visitor.home()) != 2 {
		t.Errorf("back again: %+v", again)
	}
	staff.says(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":[%q]}`, other), `"count":1`)
	if got := old(versions()[1].ID).Blocks; got[0].Title != "Mới" || got[0].ImageID != nil {
		t.Errorf("a version without its image: %+v", got)
	}
	staff.want(404, "GET", "/v1/website-versions/999", "")

	// A draft can be thrown away, unless someone has saved another one meanwhile.
	mine := send(staff, draft, `{"fonts":"soft"}`)
	theirs := send(designer, draft, `{"fonts":"classic"}`)
	staff.want(409, "DELETE", draft+"?savedAt="+mine.Draft.SavedAt, "")
	staff.want(204, "DELETE", draft+"?savedAt="+theirs.Draft.SavedAt, "")
	if got := open(); got.Draft != nil || !reflect.DeepEqual(got.Blocks, again) {
		t.Errorf("without the draft: %+v", got)
	}
	send(staff, draft, `{"fonts":"soft"}`)
	if got := send(staff, draft, `{"fonts":"modern"}`); got.Draft != nil {
		t.Errorf("a draft without a difference: %+v", got)
	}
}
