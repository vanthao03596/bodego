package main

import (
	"fmt"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
)

type ownPage struct {
	ID                                  int64
	Title, Handle, Description, Address string
	Policy                              string
	ShowTitle, InFooter, Visible        bool
	PublishedAt                         *string
	Blocks                              []websiteBlock
	Draft                               *struct{ SavedAt, SavedBy string }
}

type pageLink struct{ Handle, Title, Policy string }

const pages = "/v1/website-pages"

func (b *browser) savePage(method, path, body string) (saved ownPage) {
	b.t.Helper()
	status := 200
	if path == pages {
		status = 201
	}
	b.want(status, method, path, body).decode(b.t, &saved)
	return saved
}

// opens is the page as customers see it.
func (b *browser) opens(handle string, header ...string) (page ownPage) {
	b.t.Helper()
	b.want(200, "GET", "/v1/store/pages/"+handle, "", header...).decode(b.t, &page)
	return page
}

func (b *browser) footer(header ...string) []pageLink {
	b.t.Helper()
	var shop struct{ Pages []pageLink }
	b.want(200, "GET", "/v1/store/shop", "", header...).decode(b.t, &shop)
	return shop.Pages
}

func TestWebsitePages(t *testing.T) {
	staff, visitor, tee := openWebsite(t)
	image := staff.upload(pictureOf(t, 12, 9))
	home := visitor.home()
	staff.app.staff(t, "writer", "products.edit").want(403, "POST", pages, `{"title":"Giới thiệu"}`)
	designer := staff.app.staff(t, "designer", "settings.edit")
	unfinished := block(0, "picture", `"title":"Xưởng"`)
	about := designer.savePage("POST", pages, `{"title":" Giới thiệu ","description":"Về shop","blocks":[`+unfinished+`,`+block(0, "products", "")+`]}`)
	path := fmt.Sprintf("%s/%d", pages, about.ID)
	if about.Title != "Giới thiệu" || about.Handle != "gioi-thieu" || !about.ShowTitle || about.InFooter || about.Visible || about.PublishedAt != nil || about.Draft == nil || len(about.Blocks) != 2 {
		t.Fatalf("a new page: %+v", about)
	}
	visitor.want(404, "GET", "/v1/store/pages/gioi-thieu", "")
	staff.want(404, "GET", pages+"/999", "")
	staff.says(200, "GET", path+"/versions", "", `[]`)
	staff.says(422, "PATCH", path, `{}`, "Chọn ảnh cho khối")

	// The list calls a page by its draft until customers have seen it.
	staff.savePage("PATCH", path+"/draft", `{"title":"Về chúng tôi"}`)
	staff.says(200, "GET", pages, "", `"title":"Về chúng tôi","handle":"gioi-thieu","visible":false,"inFooter":false,"policy":"","publishedAt":null,"draft":true`)
	picture := block(0, "picture", fmt.Sprintf(`"title":"Xưởng","imageId":%q,"link":"product","linkId":%d`, image, tee.ID))
	first := staff.savePage("PATCH", path, `{"title":"Giới thiệu","inFooter":true,"blocks":[`+picture+`,`+block(0, "products", "")+`,`+block(0, "text", `"title":"Ẩn","visible":false`)+`]}`)
	if !first.Visible || first.PublishedAt == nil || first.Draft != nil || first.Blocks[0].ID == 0 || first.Blocks[0].LinkTitle != "Tee" {
		t.Errorf("published: %+v", first)
	}
	got := visitor.opens("gioi-thieu")
	if got.Title != "Giới thiệu" || got.Description != "Về shop" || !got.ShowTitle || len(got.Blocks) != 2 || got.Blocks[0].Image == nil || got.Blocks[0].Slug != "tee" || got.Blocks[1].Shelf.Total != 1 {
		t.Errorf("customers see %+v", got)
	}
	if links := visitor.footer(); !reflect.DeepEqual(links, []pageLink{{"gioi-thieu", "Giới thiệu", ""}}) {
		t.Errorf("the footer has %+v", links)
	}
	if now := visitor.home(); !reflect.DeepEqual(now, home) {
		t.Errorf("the home page changed too: %+v, want %+v", now, home)
	}
	staff.says(200, "GET", "/v1/images/"+image, "", fmt.Sprintf(`"usedBy":[{"kind":"page","id":%d,"title":"Giới thiệu"}]`, about.ID))

	// The home page and another page can lead there, for as long as customers can open it.
	toPage := func(id int64) string { return fmt.Sprintf(`"link":"page","linkId":%d`, id) }
	banner := fmt.Sprintf(`{"id":0,"visible":true,"layout":"split","imageId":%q,"phoneImageId":null,"title":"Xưởng","body":"","button":"",%s}`, image, toPage(about.ID))
	saved := staff.saveLook(`{"blocks":[` + block(0, "banner", `"banners":[`+banner+`]`) + `,` + block(0, "text", `"title":"Về shop",`+toPage(about.ID)) + `]}`)
	if saved.Blocks[0].Banners[0].LinkTitle != "Giới thiệu" || saved.Blocks[1].LinkTitle != "Giới thiệu" {
		t.Errorf("links: %+v", saved)
	}
	leads := func(link, slug string) {
		t.Helper()
		b := visitor.home()
		if b[0].Banners[0].Link != link || b[0].Banners[0].Slug != slug || b[1].Link != link || b[1].Slug != slug {
			t.Errorf("want %s %q: %+v", link, slug, b)
		}
	}
	leads("page", "gioi-thieu")
	staff.says(422, "PATCH", "/v1/website-settings", `{"blocks":[`+block(0, "text", `"title":"a","link":"page"`)+`]}`, "Chọn trang")
	staff.says(409, "PATCH", "/v1/website-settings", `{"blocks":[`+block(0, "text", `"title":"a",`+toPage(999))+`]}`, "không còn nữa")

	// Its old address leads to the new one, until another page takes it.
	staff.savePage("PATCH", path, `{"handle":"ve-chung-toi"}`)
	if got := visitor.opens("gioi-thieu"); got.Handle != "ve-chung-toi" || got.Title != "Giới thiệu" {
		t.Errorf("at the old address: %+v", got)
	}
	leads("page", "ve-chung-toi")
	other := staff.savePage("POST", pages, `{"title":"Giới thiệu"}`)
	if other.Handle != "gioi-thieu" || other.Draft != nil || visitor.opens("gioi-thieu").Handle != "ve-chung-toi" {
		t.Errorf("a page that nobody sees yet took the address: %+v", other)
	}
	staff.savePage("PATCH", fmt.Sprintf("%s/%d", pages, other.ID), `{"showTitle":false}`)
	if got := visitor.opens("gioi-thieu"); got.Handle != "gioi-thieu" || got.ShowTitle || len(got.Blocks) != 0 {
		t.Errorf("the other page: %+v", got)
	}
	staff.says(409, "PATCH", path, `{"handle":"gioi-thieu"}`, "Đường dẫn này đã dùng cho trang khác")
	if again := staff.savePage("POST", pages, `{"title":"Giới thiệu"}`); again.Handle != "gioi-thieu-2" {
		t.Errorf("a third one is at %q", again.Handle)
	}
	staff.says(409, "POST", pages, `{"title":"A","handle":"ve-chung-toi"}`, "Đường dẫn này đã dùng")

	// Hiding it keeps what staff are working on.
	staff.savePage("PATCH", path+"/draft", `{"description":"Mới"}`)
	if hidden := staff.savePage("POST", path+"/hide", ""); hidden.Visible || hidden.Draft == nil || hidden.Description != "Mới" {
		t.Errorf("hidden: %+v", hidden)
	}
	visitor.want(404, "GET", "/v1/store/pages/ve-chung-toi", "")
	leads("none", "")
	if links := visitor.footer(); len(links) != 0 {
		t.Errorf("the footer still has %+v", links)
	}
	visitor.says(200, "GET", "/v1/store/pages", "", `[{"handle":"gioi-thieu","title":"Giới thiệu","policy":""}]`)
	if back := staff.savePage("PATCH", path, `{}`); !back.Visible || visitor.opens("ve-chung-toi").Description != "Mới" {
		t.Errorf("shown again: %+v", back)
	}

	staff.want(204, "DELETE", path, "")
	visitor.want(404, "GET", "/v1/store/pages/ve-chung-toi", "")
	leads("none", "")
	staff.says(200, "GET", "/v1/images/"+image, "", `"uses":1`)
	log := staff.want(200, "GET", "/v1/activity?subject=website-pages&pageSize=100", "").body
	for _, part := range []string{`"action":"delete"`, `"field":"visible","kind":"changed","from":true,"to":false`, `"field":"handle","kind":"changed","from":"gioi-thieu","to":"ve-chung-toi"`} {
		if !strings.Contains(log, part) {
			t.Errorf("the log doesn't have %s: %s", part, log)
		}
	}
}

func TestPolicyPages(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	add := func(title, policy string) string {
		t.Helper()
		added := staff.savePage("POST", pages, fmt.Sprintf(`{"title":%q,"policy":%q}`, title, policy))
		if added.Policy != policy {
			t.Errorf("%s takes the place of %q", title, added.Policy)
		}
		return fmt.Sprintf("%s/%d", pages, added.ID)
	}
	footer := func(want ...pageLink) {
		t.Helper()
		if got := visitor.footer(); !slices.Equal(got, want) {
			t.Errorf("the footer has %+v, want %+v", got, want)
		}
	}
	staff.want(422, "POST", pages, `{"title":"A","policy":"cookies"}`)
	first, second := add("Đổi trả", "returns"), add("Đổi hàng", "returns")
	footer()
	staff.savePage("PATCH", first, `{}`)
	returns := pageLink{"doi-tra", "Đổi trả", "returns"}
	// Also without being asked for there.
	footer(returns)

	// Only one of them at a time.
	staff.says(409, "PATCH", second, `{}`, `"location":"body.policy","message":"Trang “Đổi trả” đang thay cho trang này.`)
	footer(returns)
	staff.savePage("PATCH", second, `{"policy":"delivery"}`)
	footer(returns, pageLink{"doi-hang", "Đổi hàng", "delivery"})
	staff.savePage("POST", first+"/hide", "")
	staff.savePage("PATCH", second, `{"policy":"returns"}`)
	footer(pageLink{"doi-hang", "Đổi hàng", "returns"})
	staff.want(409, "PATCH", first, `{}`)
	staff.savePage("PATCH", second, `{"policy":""}`)
	footer()
	staff.savePage("PATCH", first, `{}`)
	footer(returns)
	staff.says(200, "GET", first+"/versions/0", "", `"policy":"returns"`)
}

func TestWebsitePageVersions(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	words := func(id int64, title string) string { return block(id, "text", fmt.Sprintf(`"title":%q`, title)) }
	a := staff.savePage("POST", pages, `{"title":"A"}`)
	b := staff.savePage("POST", pages, `{"title":"B"}`)
	pathA, pathB := fmt.Sprintf("%s/%d", pages, a.ID), fmt.Sprintf("%s/%d", pages, b.ID)
	type version struct {
		ID          int64
		PublishedBy string
	}
	versions := func(path string) (all []version) {
		t.Helper()
		staff.want(200, "GET", path, "").decode(t, &all)
		return all
	}
	one := staff.savePage("PATCH", pathA, `{"blocks":[`+words(0, "Một")+`]}`)
	staff.savePage("PATCH", pathB, `{"blocks":[`+words(one.Blocks[0].ID, "Khác")+`]}`)
	if got := visitor.opens("a").Blocks; len(got) != 1 || got[0].Title != "Một" || visitor.opens("b").Blocks[0].ID == got[0].ID {
		t.Errorf("a page took the block of another one: %+v", got)
	}
	staff.savePage("PATCH", pathA, `{"title":"A2","handle":"a2","blocks":[`+words(one.Blocks[0].ID, "Hai")+`]}`)
	all := versions(pathA + "/versions")
	if len(all) != 2 || all[0].ID != 0 || all[0].PublishedBy == "" || all[1].PublishedBy == "" || len(versions(pathB+"/versions")) != 1 || len(versions("/v1/website-versions")) != 1 {
		t.Fatalf("versions: %+v", all)
	}
	var old, now ownPage
	at := fmt.Sprintf("/versions/%d", all[1].ID)
	staff.want(200, "GET", pathA+at, "").decode(t, &old)
	staff.want(200, "GET", pathA+"/versions/0", "").decode(t, &now)
	if old.Title != "A" || old.Handle != "a" || old.Blocks[0].Title != "Một" || now.Title != "A2" || now.Blocks[0].Title != "Hai" {
		t.Errorf("before: %+v, now: %+v", old, now)
	}
	staff.want(404, "GET", pathB+at, "")
	staff.want(404, "GET", fmt.Sprintf("/v1/website-versions/%d", all[1].ID), "")

	// Two people at once, and a draft that nobody wants.
	staff.want(409, "PATCH", pathA, `{"title":"A3","seen":{"title":"A"}}`)
	mine := staff.savePage("PATCH", pathA+"/draft", `{"title":"","handle":""}`)
	if mine.Title != "" || mine.Handle != "" || mine.Address != "a2" {
		t.Errorf("an unfinished draft: %+v", mine)
	}
	staff.says(422, "PATCH", pathA, `{}`, "title")
	staff.savePage("PATCH", pathB+"/draft", `{"title":"B2"}`)
	staff.want(409, "DELETE", pathA+"/draft?savedAt=2020-01-01T00:00:00Z", "")
	staff.want(204, "DELETE", pathA+"/draft?savedAt="+mine.Draft.SavedAt, "")
	var other ownPage
	staff.want(200, "GET", pathB, "").decode(t, &other)
	if other.Draft == nil || other.Title != "B2" {
		t.Errorf("the draft of the other page is gone: %+v", other)
	}
	if made := staff.savePage("PATCH", pathA, `{"title":"Đồ Tết 50%!","handle":""}`); made.Handle != "do-tet-50" || visitor.opens("a").Handle != "do-tet-50" {
		t.Errorf("an address made from the title: %+v", made)
	}
	for _, body := range []string{`{"title":" "}`, `{}`, `{"title":"a","handle":"A b"}`, `{"title":"a","handle":"-a"}`, `{"title":null}`, `{"title":"` + strings.Repeat("a", 101) + `"}`, `{"title":"a","description":"` + strings.Repeat("a", 301) + `"}`} {
		staff.want(422, "POST", pages, body)
	}
	if made := staff.savePage("POST", pages, `{"title":"关于我们"}`); made.Handle != "trang" {
		t.Errorf("a title without letters for an address: %q", made.Handle)
	}
}

func TestWebsitePageWords(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	page := staff.savePage("POST", pages, `{"title":"Giới thiệu","description":"Về shop"}`)
	staff.says(200, "GET", "/v1/translations/words?language=en&kind=banner&pageSize=100", "", `"total":0`)
	staff.savePage("PATCH", fmt.Sprintf("%s/%d", pages, page.ID), `{"inFooter":true,"blocks":[`+block(0, "text", `"title":"Xưởng"`)+`]}`)
	staff.want(204, "PUT", "/v1/translations/words", `{"language":"en","words":[{"kind":"banner","name":"Giới thiệu","text":"About us"},{"kind":"banner","name":"Về shop","text":"About the shop"},{"kind":"banner","name":"Xưởng","text":"Workshop"}]}`)
	got := visitor.opens("gioi-thieu", "Accept-Language", "en")
	if got.Title != "About us" || got.Description != "About the shop" || got.Blocks[0].Title != "Workshop" || got.Handle != "gioi-thieu" {
		t.Errorf("in English: %+v", got)
	}
	if links := visitor.footer("Accept-Language", "en"); links[0].Title != "About us" {
		t.Errorf("the footer in English: %+v", links)
	}
	if got := visitor.opens("gioi-thieu", "Accept-Language", "vi"); got.Title != "Giới thiệu" {
		t.Errorf("in Vietnamese: %+v", got)
	}
}

func TestWebsitePagesAtOnce(t *testing.T) {
	staff, _, _ := openWebsite(t)
	if _, err := staff.app.pool.Exec(t.Context(), `INSERT INTO website_page (title, handle) SELECT 'Old', 'old-' || i FROM generate_series(1, 97) i`); err != nil {
		t.Fatal(err)
	}
	var wait sync.WaitGroup
	statuses := make([]int, 6)
	for i := range statuses {
		wait.Go(func() { statuses[i] = staff.do("POST", pages, `{"title":"Bảng size"}`).status })
	}
	wait.Wait()
	slices.Sort(statuses)
	if want := []int{201, 201, 201, 409, 409, 409}; !slices.Equal(statuses, want) {
		t.Errorf("the last three places: %v", statuses)
	}
	staff.says(200, "GET", pages+"?q=bang-size-3", "", `"total":1`)
}
