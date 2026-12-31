package main

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

func article(id int64, html string) string {
	return block(id, "article", fmt.Sprintf(`"html":%q`, html))
}

func showing(image string) string {
	return fmt.Sprintf(`<figure data-align="left" data-width="50"><img src="/images/%s" alt="Xưởng"/><figcaption>Xưởng may</figcaption></figure>`, image)
}

func TestArticles(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	image, unsafe := staff.upload(pictureOf(t, 12, 9)), `<p onclick="x()">Chào <script>alert(1)</script><strong>bạn</strong> <a href="javascript:x()">a</a> <a href="https://bodego.vn">b</a></p><iframe src="https://a.vn"></iframe><img src="https://a.vn/a.jpg"/>`
	saved := staff.saveLook(`{"blocks":[` + article(0, `<h2>Chất liệu</h2>`+unsafe+showing(image)) + `]}`)
	want := `<h2>Chất liệu</h2><p>Chào <strong>bạn</strong> a <a href="https://bodego.vn" rel="nofollow">b</a></p>` + showing(image)
	got := visitor.home()[0]
	if saved.Blocks[0].HTML != want || got.HTML != want || len(got.Images) != 1 || got.Images[0].ID != image || got.Images[0].Width != 12 {
		t.Errorf("customers read %+v", got)
	}
	for _, html := range []string{"", "<p></p>", "<p>&nbsp;</p>", "<p><br></p>", `<img src="https://a.vn/a.jpg">`} {
		staff.says(422, "PATCH", "/v1/website-settings", `{"blocks":[`+article(0, html)+`]}`, "Viết nội dung cho bài viết")
	}
	staff.want(422, "PATCH", "/v1/website-settings", `{"blocks":[`+article(0, strings.Repeat("a", 50_001))+`]}`)
	staff.says(422, "PATCH", "/v1/website-draft", `{"blocks":[`+article(0, strings.Repeat("&", 40_000))+`]}`, "Bài viết quá dài")
	staff.says(409, "PATCH", "/v1/website-settings", `{"blocks":[`+article(0, showing("6f1a0f9e-6b3f-4b7e-9d53-0d3b1f0f3c11"))+`]}`, "không còn")
	if other := staff.saveLook(`{"blocks":[` + block(saved.Blocks[0].ID, "text", fmt.Sprintf(`"title":"a","html":%q`, showing(image))) + `]}`); other.Blocks[0].HTML != "" || staff.image(image).Uses != 0 {
		t.Errorf("a text kept an article: %+v", other)
	}

	// Twenty of the longest ones, with letters of three bytes, are more than a request usually may have.
	long := article(0, "<p>"+strings.Repeat("ộ", 49_990)+"</p>")
	all := `{"blocks":[` + strings.Repeat(long+",", 19) + long + `]}`
	staff.want(200, "PATCH", "/v1/website-draft", all)
	if got := staff.saveLook(all); len(got.Blocks) != 20 {
		t.Errorf("saved %d long articles", len(got.Blocks))
	}
}

func TestArticleImages(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	image, other := staff.addImage("Xưởng", 0, pictureOf(t, 12, 9)).ID, staff.addImage("Vải", 0, pictureOf(t, 5, 5)).ID
	kept := func(id string, uses int) {
		t.Helper()
		if one := staff.image(id); one.Uses != uses || len(one.UsedBy) != uses {
			t.Errorf("want %d uses: %+v", uses, one)
		}
		if uses > 0 {
			staff.says(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(id)), `"count":0`)
			staff.want(200, "GET", "/v1/images/"+id, "")
		}
	}
	page := staff.savePage("POST", pages, `{"title":"Giới thiệu","blocks":[`+article(0, showing(image))+`]}`)
	path := fmt.Sprintf("%s/%d", pages, page.ID)
	kept(image, 1) // A draft that nobody has seen.
	page = staff.savePage("PATCH", path, `{}`)
	kept(image, 1)
	staff.says(200, "GET", "/v1/images/"+image, "", fmt.Sprintf(`"usedBy":[{"kind":"page","id":%d,"title":"Giới thiệu"}]`, page.ID))
	english := fmt.Sprintf("/v1/website-articles/%d/translations/en", page.Blocks[0].ID)
	staff.want(200, "PATCH", english, fmt.Sprintf(`{"translatedHtml":%q}`, showing(image)+showing(other)))
	kept(other, 1)

	// It follows an image that another one replaces, in every language, and the translation is still right.
	var now mediaImage
	staff.want(200, "POST", "/v1/images/"+image+"/replace", pictureOf(t, 7, 7), "Content-Type", "image/png").decode(t, &now)
	if got := visitor.opens("gioi-thieu").Blocks[0]; got.HTML != showing(now.ID) || len(got.Images) != 2 {
		t.Errorf("replaced: %+v", got)
	}
	if got := staff.want(200, "GET", english, "").body; !strings.Contains(got, now.ID) || !strings.Contains(got, `"htmlOutdated":false`) {
		t.Errorf("its translation: %s", got)
	}
	kept(now.ID, 1)

	// Older versions leave out what is gone meanwhile.
	staff.savePage("PATCH", path, fmt.Sprintf(`{"blocks":[%s]}`, article(page.Blocks[0].ID, "<p>Mới</p>"+showing(now.ID))))
	staff.want(200, "PATCH", english, `{"translatedHtml":""}`)
	kept(other, 0)
	staff.savePage("PATCH", path, fmt.Sprintf(`{"blocks":[%s]}`, article(page.Blocks[0].ID, "<p>Mới</p>")))
	kept(now.ID, 0)
	var versions []struct{ ID int64 }
	staff.want(200, "GET", path+"/versions", "").decode(t, &versions)
	old := func() (page ownPage) {
		staff.want(200, "GET", fmt.Sprintf("%s/versions/%d", path, versions[1].ID), "").decode(t, &page)
		return page
	}
	if got := old().Blocks[0]; got.HTML != "<p>Mới</p>"+showing(now.ID) {
		t.Errorf("an older version: %+v", got)
	}
	staff.says(200, "POST", "/v1/images/delete", fmt.Sprintf(`{"ids":%s}`, idList(now.ID)), `"count":1`)
	if got := old().Blocks[0].HTML; got != "<p>Mới</p>" {
		t.Errorf("without its image: %s", got)
	}
}

func TestArticleTranslations(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	home := staff.saveLook(`{"blocks":[` + article(0, "<h2>Về shop</h2><p>Từ 1998.</p>") + `]}`)
	page := staff.savePage("PATCH", fmt.Sprintf("%s/%d", pages, staff.savePage("POST", pages, `{"title":"Chọn cỡ"}`).ID), `{"blocks":[`+article(0, "<p>Đo vòng ngực.</p>")+`]}`)
	at := func(b websiteBlock) string { return fmt.Sprintf("/v1/website-articles/%d/translations/en", b.ID) }
	todo := func(count string) {
		t.Helper()
		staff.says(200, "GET", "/v1/translations?language=en", "", `{"kind":"article","count":`+count+`}`)
	}
	todo("2")
	staff.says(200, "GET", "/v1/translations/articles?language=en&q=vong+nguc", "", `"pageTitle":"Chọn cỡ","title":"Đo vòng ngực.","state":"missing"`)
	staff.says(200, "PATCH", at(home.Blocks[0]), `{"translatedHtml":"<h2>About us</h2><script>x</script>"}`, `"title":"Về shop Từ 1998.","html":"<h2>Về shop</h2><p>Từ 1998.</p>","translatedHtml":"<h2>About us</h2>","htmlOutdated":false`)
	english := []string{"Accept-Language", "en"}
	reads := func(html string) {
		t.Helper()
		if got := visitor.home(english...)[0].HTML; got != html {
			t.Errorf("in English: %s, want %s", got, html)
		}
	}
	reads("<h2>About us</h2>")
	if got := visitor.home()[0].HTML; got != "<h2>Về shop</h2><p>Từ 1998.</p>" {
		t.Errorf("in Vietnamese: %s", got)
	}
	if got := visitor.opens("chon-co", english...).Blocks[0].HTML; got != "<p>Đo vòng ngực.</p>" {
		t.Errorf("without a translation: %s", got)
	}
	todo("1")

	// A change of the original: customers keep reading the translation until somebody looks at it.
	staff.saveLook(`{"blocks":[` + article(home.Blocks[0].ID, "<h2>Về shop</h2><p>Từ 1996.</p>") + `]}`)
	reads("<h2>About us</h2>")
	todo("2")
	staff.says(200, "GET", "/v1/translations/articles?language=en&todo=true&sort=title", "", `"state":"outdated"`)
	staff.says(200, "GET", at(home.Blocks[0]), "", `"htmlOutdated":true`)
	staff.want(409, "PATCH", at(home.Blocks[0]), `{"translatedHtml":"a","seen":{"translatedHtml":"b"}}`)
	staff.says(200, "PATCH", at(home.Blocks[0]), `{"translatedHtml":"<h2>About us</h2>"}`, `"htmlOutdated":false`)
	todo("1")
	staff.says(200, "GET", "/v1/activity?subject=website-articles", "", `"title":"Về shop Từ 1998.","details":{"changes":[{"field":"translatedHtml"`)

	staff.want(422, "GET", strings.Replace(at(page.Blocks[0]), "/en", "/vi", 1), "")
	staff.want(404, "GET", "/v1/website-articles/999/translations/en", "")
	staff.want(404, "PATCH", "/v1/website-articles/999/translations/en", `{"translatedHtml":"a"}`)
	reader := staff.app.staff(t, "reader", "products.view")
	reader.want(200, "GET", at(page.Blocks[0]), "")
	reader.want(403, "PATCH", at(page.Blocks[0]), `{"translatedHtml":"a"}`)
	staff.app.staff(t, "designer", "settings.edit").want(200, "PATCH", at(page.Blocks[0]), `{"translatedHtml":"<p>Chest.</p>"}`)
	staff.want(200, "PATCH", at(home.Blocks[0]), `{"translatedHtml":"<p> </p>"}`)
	reads("<h2>Về shop</h2><p>Từ 1996.</p>")
	staff.saveLook(`{"blocks":[]}`)
	staff.want(404, "GET", at(home.Blocks[0]), "")
}

// An article can be away for a while: during a sale that is scheduled without it, or until staff restore an older version.
func TestArticleComesBackWithItsTranslations(t *testing.T) {
	staff, visitor, _ := openWebsite(t)
	image := staff.upload(pictureOf(t, 12, 9))
	home := staff.saveLook(`{"blocks":[` + article(0, "<p>Từ 1998.</p>") + `]}`)
	staff.want(200, "PATCH", fmt.Sprintf("/v1/website-articles/%d/translations/en", home.Blocks[0].ID), fmt.Sprintf(`{"translatedHtml":%q}`, "<p>Since 1998.</p>"+showing(image)))
	staff.want(200, "PUT", homeNext, fmt.Sprintf(`{"blocks":[%s],"startsAt":%q,"endsAt":%q}`, words(0, "Sale 9/9"), in(time.Hour), in(2*time.Hour)))
	staff.app.turn(t, time.Hour)
	if home := visitor.home("Accept-Language", "en"); len(home) != 1 || home[0].Type != "text" {
		t.Errorf("during the sale: %+v", home)
	}
	var now struct{ ID string }
	staff.want(200, "POST", "/v1/images/"+image+"/replace", pictureOf(t, 30, 30), "Content-Type", "application/octet-stream").decode(t, &now)
	staff.app.turn(t, time.Hour)
	if got := visitor.home("Accept-Language", "en")[0].HTML; !strings.Contains(got, "<p>Since 1998.</p>") || !strings.Contains(got, now.ID) {
		t.Errorf("after the sale: %s", got)
	}

	// Nothing waits for an article that no version has.
	staff.app.exec(t, `DELETE FROM website_version`)
	staff.saveLook(`{"blocks":[]}`)
	staff.app.exec(t, `DELETE FROM website_version`)
	staff.saveLook(`{"blocks":[` + words(0, "Mới") + `]}`)
	if left := get[int](t, staff.app, `SELECT count(*) FROM article_translation`); left != 0 {
		t.Errorf("%d translations left", left)
	}
}
