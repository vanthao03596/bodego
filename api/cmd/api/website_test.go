package main

import (
	"bytes"
	"fmt"
	"image"
	"image/png"
	"slices"
	"strings"
	"testing"

	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/catalog"
)

type websiteBanner struct {
	ID                           int64
	Visible                      bool
	Title, Link, LinkTitle, Slug string
	LinkID                       *int64
}

type websiteLook struct {
	Logo *struct {
		ID            string
		Width, Height int
	}
	BrandColor, GroundColor, Fonts string
	Banners                        []websiteBanner
}

// look is what customers get.
func (b *browser) look(header ...string) websiteLook {
	b.t.Helper()
	var shop struct{ Look websiteLook }
	b.want(200, "GET", "/v1/store/shop", "", header...).decode(b.t, &shop)
	return shop.Look
}

func (b *browser) saveLook(body string) (saved struct{ Banners []websiteBanner }) {
	b.t.Helper()
	b.want(200, "PATCH", "/v1/website-settings", body).decode(b.t, &saved)
	return saved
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
	if got := visitor.look(); got.Logo != nil || got.BrandColor != "#2b3a63" || got.GroundColor != "#f3f1ec" || got.Fonts != "modern" || len(got.Banners) != 0 {
		t.Errorf("before anyone changed it: %+v", got)
	}

	// Whoever designs the website needs nothing else, not even to upload a logo.
	designer := admin.app.staff(t, "designer", "settings.edit")
	var logo struct{ ID string }
	designer.want(201, "POST", "/v1/website/images", pictureOf(t, 300, 80), "Content-Type", "image/png").decode(t, &logo)
	designer.want(403, "POST", "/v1/images", pictureOf(t, 1, 1), "Content-Type", "image/png")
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

	saved := staff.saveLook(`{"banners":[` + strings.Join([]string{
		banner(0, "Hàng mới", `"link":"newest","linkId":null`), banner(0, "Áo hè", fmt.Sprintf(`"link":"category","linkId":%d`, category.ID)),
		banner(0, "Áo thun", fmt.Sprintf(`"link":"product","linkId":%d`, p.ID)), banner(0, "Bộ trống", fmt.Sprintf(`"link":"collection","linkId":%d`, collection.ID)),
	}, ",") + `]}`).Banners
	if saved[1].LinkTitle != "Áo" || saved[1].LinkID == nil || *saved[1].LinkID != category.ID || saved[0].LinkID != nil {
		t.Errorf("saved: %+v", saved)
	}
	links := func(want string) {
		t.Helper()
		var got []string
		for _, b := range visitor.look().Banners {
			got = append(got, strings.TrimSuffix(b.Link+":"+b.Slug, ":"))
		}
		if fmt.Sprint(got) != want {
			t.Errorf("banners lead to %v, want %s", got, want)
		}
	}
	links("[newest category:ao product:tee none]") // Nobody can buy anything in the collection.
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"draft"}`)
	links("[newest none none none]")
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"active"}`)

	// In another order, with one hidden and one gone. The rest are still the same ones.
	hidden := strings.Replace(banner(saved[1].ID, "Áo hè", `"link":"all","linkId":null`), "true", "false", 1)
	again := staff.saveLook(fmt.Sprintf(`{"banners":[%s,%s,%s]}`, banner(saved[2].ID, " Áo thun ", fmt.Sprintf(`"link":"product","linkId":%d`, p.ID)), hidden, banner(saved[0].ID, "Hàng mới", `"link":"newest","linkId":null`))).Banners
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
		staff.want(422, "PATCH", "/v1/website-settings", `{"banners":[`+wrong+`]}`)
	}
	staff.want(404, "PATCH", "/v1/website-settings", `{"banners":[`+banner(999, "A", `"link":"all","linkId":null`)+`]}`)
	staff.want(422, "PATCH", "/v1/website-settings", `{"banners":[`+strings.TrimSuffix(strings.Repeat(banner(0, "A", `"link":"all","linkId":null`)+",", 7), ",")+`]}`)

	// Its texts have translations like everything that customers read, by who may change them.
	word := `{"language":"en","words":[{"kind":"banner","name":"Hàng mới","text":"New in"}]}`
	staff.app.staff(t, "translator", "products.view", "products.edit").says(403, "PUT", "/v1/translations/words", word, "giao diện trang bán hàng")
	staff.want(204, "PUT", "/v1/translations/words", word)
	if got := titles(visitor.look("Accept-Language", "en").Banners); !slices.Equal(got, []string{"Áo thun", "New in"}) {
		t.Errorf("in English: %q", got)
	}

	// The cleanup knows about them, and what a banner leads to can be deleted.
	unused := staff.upload(pictureOf(t, 2, 2))
	staff.app.exec(t, `UPDATE image SET created_at = now() - interval '2 days'`)
	if err := catalog.NewImageCleanupWorker(staff.app.pool).Work(t.Context(), &river.Job[catalog.ImageCleanupArgs]{}); err != nil {
		t.Fatal(err)
	}
	visitor.want(404, "GET", "/images/"+unused, "")
	visitor.want(200, "GET", "/images/"+picture, "")
	visitor.want(200, "GET", "/images/"+phone, "")
	staff.want(204, "DELETE", fmt.Sprintf("/v1/products/%d", p.ID), "")
	links("[none newest]")
}
