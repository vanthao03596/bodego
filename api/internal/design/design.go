// Package design manages what the shop's website looks like: its logo, colors and fonts, and the blocks of its home page.
package design

import (
	"context"
	"math"
	"net/http"
	"strconv"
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
	Blocks      []Block    `json:"blocks" nullable:"false" doc:"Of the home page, from top to bottom."`
	WebURL      string     `json:"webUrl" doc:"Where the website is. Empty if the shop has none yet."`
}

// Fields are the parts of Settings that can be edited.
type Fields struct {
	LogoImageID rest.Field[uuid.UUID] `json:"logoImageId,omitzero"`
	BrandColor  rest.Field[string]    `json:"brandColor,omitzero" pattern:"^#[0-9a-f]{6}$"`
	GroundColor rest.Field[string]    `json:"groundColor,omitzero" pattern:"^#[0-9a-f]{6}$" doc:"A light one: the text on it is dark."`
	Fonts       rest.Field[string]    `json:"fonts,omitzero" enum:"modern,plain,classic,elegant,soft"`
	Blocks      *[]SavedBlock         `json:"blocks,omitempty" maxItems:"20" doc:"All of them."`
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
		return rest.Row[Settings](ctx, db, `SELECT logo_image_id, brand_color, ground_color, fonts, $2::text AS web_url, `+blocks+` AS blocks FROM website_setting WHERE id = $1`, id, webURL)
	}
}

// Register adds the routes for what the website looks like. Its images are in the library: see package media. webURL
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
			if in.Body.Blocks != nil {
				if err := saveBlocks(ctx, tx, *in.Body.Blocks); err != nil {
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
