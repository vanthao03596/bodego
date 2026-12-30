// Package design manages what the shop's website looks like: its logo, colors and fonts, and the banners of its home page.
package design

import (
	"context"
	"math"
	"net/http"
	"strconv"
	"strings"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Settings are what customers see within seconds.
type Settings struct {
	LogoImageID *uuid.UUID `json:"logoImageId" doc:"Null: the website writes the shop's name."`
	BrandColor  string     `json:"brandColor" doc:"Of buttons, bars and links."`
	GroundColor string     `json:"groundColor" doc:"Behind everything. The website mixes every other color from these two."`
	Fonts       string     `json:"fonts" doc:"A pair of fonts, for headings and for text."`
	Banners     []Banner   `json:"banners" nullable:"false" doc:"At the top of the home page, in this order. Customers go through several one by one."`
	WebURL      string     `json:"webUrl" doc:"Where the website is. Empty if the shop has none yet."`
}

// Banner is a large picture that leads somewhere.
type Banner struct {
	ID int64 `json:"id"`
	BannerFields
	LinkTitle string `json:"linkTitle" doc:"What the category, collection or product is called."`
}

// BannerFields are the parts of a banner that can be edited.
type BannerFields struct {
	Visible      bool       `json:"visible"`
	Layout       string     `json:"layout" enum:"split,picture" doc:"split: the texts are beside the image. picture: they are in it already."`
	ImageID      uuid.UUID  `json:"imageId"`
	PhoneImageID *uuid.UUID `json:"phoneImageId" doc:"A taller one for phones. Null: the same."`
	Title        string     `json:"title" minLength:"1" maxLength:"100" doc:"Of a picture: what it says, for people who can't see it."`
	Body         string     `json:"body" maxLength:"300"`
	Button       string     `json:"button" maxLength:"40" doc:"Empty: the website has a word for it."`
	Link         string     `json:"link" enum:"none,all,newest,category,collection,product" doc:"Where it leads. all and newest are lists of all products."`
	LinkID       *int64     `json:"linkId" doc:"Of the category, collection or product. Null once that is deleted: the banner leads nowhere then."`
}

// SavedBanner is a banner as the panel sends it. One without an ID is new.
type SavedBanner struct {
	ID int64 `json:"id" minimum:"0" required:"false"`
	BannerFields
}

// Fields are the parts of Settings that can be edited.
type Fields struct {
	LogoImageID rest.Field[uuid.UUID] `json:"logoImageId,omitzero"`
	BrandColor  rest.Field[string]    `json:"brandColor,omitzero" pattern:"^#[0-9a-f]{6}$"`
	GroundColor rest.Field[string]    `json:"groundColor,omitzero" pattern:"^#[0-9a-f]{6}$" doc:"A light one: the text on it is dark."`
	Fonts       rest.Field[string]    `json:"fonts,omitzero" enum:"modern,plain,classic,elegant,soft"`
	Banners     *[]SavedBanner        `json:"banners,omitempty" maxItems:"6" doc:"All of them."`
	Seen        rest.Seen             `json:"seen,omitempty"`
}

// The only row of website_setting.
const only = 1

// minLight is how light the ground has to be, from 0 to 1. The gray texts that the website mixes for a darker one
// are hard to read.
const minLight = 0.7

// light is the relative luminance of a color, as WCAG counts it.
func light(hex string) float64 {
	sum := 0.0
	for i, share := range []float64{0.2126, 0.7152, 0.0722} {
		n, _ := strconv.ParseUint(hex[1+2*i:3+2*i], 16, 8)
		c := float64(n) / 255
		if c <= 0.04045 {
			c /= 12.92
		} else {
			c = math.Pow((c+0.055)/1.055, 2.4)
		}
		sum += share * c
	}
	return sum
}

// tooClose tells if a button in the brand's color would be lost on the ground. The panel says so too, in look.ts.
func tooClose(brand, ground string) bool {
	for i := 1; i < 7; i += 2 {
		a, _ := strconv.ParseInt(brand[i:i+2], 16, 0)
		b, _ := strconv.ParseInt(ground[i:i+2], 16, 0)
		if a-b >= 24 || b-a >= 24 {
			return false
		}
	}
	return true
}

func reader(webURL string) func(context.Context, rest.DB, int64) (Settings, error) {
	return func(ctx context.Context, db rest.DB, id int64) (Settings, error) {
		return rest.Row[Settings](ctx, db, `SELECT logo_image_id, brand_color, ground_color, fonts, $2::text AS web_url,
			(SELECT coalesce(json_agg(json_build_object('id', b.id, 'visible', b.visible, 'layout', b.layout, 'imageId', b.image_id, 'phoneImageId', b.phone_image_id,
			   'title', b.title, 'body', b.body, 'button', b.button, 'link', b.link, 'linkId', coalesce(b.category_id, b.collection_id, b.product_id),
			   'linkTitle', coalesce(c.name, l.title, p.title, '')) ORDER BY b.position), '[]')
			 FROM website_banner b LEFT JOIN category c ON c.id = b.category_id LEFT JOIN collection l ON l.id = b.collection_id LEFT JOIN product p ON p.id = b.product_id) AS banners
			FROM website_setting WHERE id = $1`, id, webURL)
	}
}

// saveBanners keeps the ones that were there, so that the log says what changed about them.
func saveBanners(ctx context.Context, tx pgx.Tx, banners []SavedBanner) error {
	kept := []int64{}
	for _, b := range banners {
		kept = append(kept, b.ID)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM website_banner WHERE id <> ALL ($1)`, kept); err != nil {
		return err
	}
	for i, b := range banners {
		var to *int64
		if b.Link == "category" || b.Link == "collection" || b.Link == "product" {
			if to = b.LinkID; to == nil {
				return rest.Invalid("banners", msg.ChooseBannerLink())
			}
		}
		title := strings.TrimSpace(b.Title)
		if title == "" {
			return rest.Invalid("banners", msg.CantBeEmpty())
		}
		values := []any{b.ID, i, b.Visible, b.Layout, b.ImageID, b.PhoneImageID, title, strings.TrimSpace(b.Body), strings.TrimSpace(b.Button), b.Link, to}
		const links = `CASE WHEN $10 = 'category' THEN $11::bigint END, CASE WHEN $10 = 'collection' THEN $11 END, CASE WHEN $10 = 'product' THEN $11 END`
		const columns = `(position, visible, layout, image_id, phone_image_id, title, body, button, link, category_id, collection_id, product_id)`
		sql := `UPDATE website_banner SET ` + columns + ` = ($2, $3, $4, $5, $6, $7, $8, $9, $10, ` + links + `) WHERE id = $1`
		if b.ID == 0 {
			sql = `INSERT INTO website_banner ` + columns + ` SELECT $2, $3, $4, $5, $6, $7, $8, $9, $10, ` + links + ` WHERE $1 = 0`
		}
		if err := rest.Changed(tx.Exec(ctx, sql, values...)); err != nil {
			return err
		}
	}
	return nil
}

// Register adds the routes for what the website looks like. Images for it are uploaded to /v1/website/images. webURL
// is where the website is.
func Register(api huma.API, pool *pgxpool.Pool, webURL string) {
	read := reader(webURL)
	rest.Handle(api, http.MethodGet, "/v1/website-settings", "Get what the website looks like", func(ctx context.Context, _ *struct{}) (*rest.Output[Settings], error) {
		return rest.Reply(read(ctx, pool, only))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPatch, "/v1/website-settings", "Change what the website looks like", func(ctx context.Context, in *rest.Input[Fields]) (*rest.Output[Settings], error) {
		if ground := in.Body.GroundColor; ground.Sent && !ground.Null && light(ground.Value) < minLight {
			return nil, rest.Invalid("groundColor", msg.GroundColorTooDark())
		}
		return activity.Update(ctx, pool, "website-settings", "website_setting", only, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			if in.Body.Banners != nil {
				if err := saveBanners(ctx, tx, *in.Body.Banners); err != nil {
					return 0, err
				}
			}
			var c rest.Columns
			c.Add("logo_image_id", in.Body.LogoImageID)
			c.Add("brand_color", in.Body.BrandColor)
			c.Add("ground_color", in.Body.GroundColor)
			c.Add("fonts", in.Body.Fonts)
			if err := c.Update(ctx, tx, "website_setting", only); err != nil {
				return 0, err
			}
			var brand, ground string
			if err := tx.QueryRow(ctx, `SELECT brand_color, ground_color FROM website_setting WHERE id = $1`, only).Scan(&brand, &ground); err != nil {
				return 0, err
			}
			if tooClose(brand, ground) {
				return 0, rest.Invalid("brandColor", msg.BrandColorTooClose())
			}
			return only, nil
		}, read)
	}, auth.Needs(auth.SettingsEdit))
}
