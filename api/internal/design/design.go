// Package design manages what the shop's website looks like: its logo, colors and fonts, and the blocks of its home page.
package design

import (
	"context"
	"math"
	"net/http"
	"reflect"
	"strconv"
	"time"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Look is everything that staff choose: what customers see, a draft, or an older version.
type Look struct {
	LogoImageID *uuid.UUID `json:"logoImageId" doc:"Null: the website writes the shop's name."`
	BrandColor  string     `json:"brandColor" doc:"Of buttons, bars and links."`
	GroundColor string     `json:"groundColor" doc:"Behind everything. The website mixes every other color from these two."`
	Fonts       string     `json:"fonts" doc:"A pair of fonts, for headings and for text."`
	Blocks      []Block    `json:"blocks" nullable:"false" doc:"Of the home page, from top to bottom."`
}

// Settings are what staff go on from: their draft, or what customers see.
type Settings struct {
	Look
	Draft  *Draft `json:"draft" doc:"Null: customers see all of this."`
	WebURL string `json:"webUrl" doc:"Where the website is. Empty if the shop has none yet."`
}

// Draft says who left the draft.
type Draft struct {
	SavedAt time.Time `json:"savedAt"`
	SavedBy string    `json:"savedBy"`
}

// Fields are the parts of a Look that were edited.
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

// with is the look after the changes.
func (l Look) with(in Fields) (Look, error) {
	for _, f := range []struct {
		name string
		sent rest.Field[string]
		to   *string
	}{{"brandColor", in.BrandColor, &l.BrandColor}, {"groundColor", in.GroundColor, &l.GroundColor}, {"fonts", in.Fonts, &l.Fonts}} {
		if f.sent.Null {
			return l, rest.Invalid(f.name, msg.CantBeEmpty())
		}
		if f.sent.Sent {
			*f.to = f.sent.Value
		}
	}
	if logo := in.LogoImageID; logo.Null {
		l.LogoImageID = nil
	} else if logo.Sent {
		l.LogoImageID = &logo.Value
	}
	if in.Blocks != nil {
		l.Blocks = blocksOf(*in.Blocks)
	}
	return l, nil
}

type service struct {
	pool   *pgxpool.Pool
	webURL string
}

// live is what customers see.
func live(ctx context.Context, db rest.DB) (Look, error) {
	return rest.Row[Look](ctx, db, `SELECT logo_image_id, brand_color, ground_color, fonts, `+blocks+` AS blocks FROM website_setting WHERE id = $1`, only)
}

func (s *service) read(ctx context.Context, db rest.DB, id int64) (out Settings, err error) {
	out.WebURL = s.webURL
	var draft *Look
	var at *time.Time
	var by string
	if err := db.QueryRow(ctx, `SELECT draft, draft_at, draft_by FROM website_setting WHERE id = $1`, id).Scan(&draft, &at, &by); err != nil {
		return out, err
	}
	if draft == nil {
		out.Look, err = live(ctx, db)
		return out, err
	}
	out.Look, out.Draft = *draft, &Draft{*at, by}
	return out, renew(ctx, db, &out.Look)
}

// change is what staff go on from, with their changes. Nobody else can save meanwhile.
func (s *service) change(ctx context.Context, tx pgx.Tx, in Fields) (Look, error) {
	if err := activity.Unchanged(ctx, tx, "website_setting", only, in.Seen, s.read); err != nil {
		return Look{}, err
	}
	now, err := s.read(ctx, tx, only)
	if err != nil {
		return Look{}, err
	}
	return now.with(in)
}

// publish shows the draft with the changes to customers, and keeps what they saw until then.
func (s *service) publish(ctx context.Context, tx pgx.Tx, in Fields) error {
	next, err := s.change(ctx, tx, in)
	if err != nil {
		return err
	}
	if light(next.GroundColor) < minLight {
		return rest.Invalid("groundColor", msg.GroundColorTooDark())
	}
	if tooClose(next.BrandColor, next.GroundColor) {
		return rest.Invalid("brandColor", msg.BrandColorTooClose())
	}
	before, err := live(ctx, tx)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE website_setting SET logo_image_id = $2, brand_color = $3, ground_color = $4, fonts = $5 WHERE id = $1`,
		only, next.LogoImageID, next.BrandColor, next.GroundColor, next.Fonts); err != nil {
		return err
	}
	if err := saveBlocks(ctx, tx, next.Blocks); err != nil {
		return err
	}
	if err := dropDraft(ctx, tx); err != nil {
		return err
	}
	after, err := live(ctx, tx)
	if err != nil || reflect.DeepEqual(before, after) {
		return err
	}
	if err := keepVersion(ctx, tx, before); err != nil {
		return err
	}
	return activity.Changed(ctx, tx, "website-settings", only, before, after)
}

// Register adds the routes for what the website looks like. Its images are in the library: see package media. webURL
// is where the website is.
func Register(api huma.API, pool *pgxpool.Pool, webURL string) {
	s := &service{pool, webURL}
	edit := auth.Needs(auth.SettingsEdit)
	save := func(write func(context.Context, pgx.Tx, Fields) error) func(context.Context, *rest.Input[Fields]) (*rest.Output[Settings], error) {
		return func(ctx context.Context, in *rest.Input[Fields]) (*rest.Output[Settings], error) {
			return rest.Save(ctx, pool, func(tx pgx.Tx) (int64, error) { return only, write(ctx, tx, in.Body) }, s.read)
		}
	}
	rest.Handle(api, http.MethodGet, "/v1/website-settings", "Get what the website looks like, or the draft of that", func(ctx context.Context, _ *struct{}) (*rest.Output[Settings], error) {
		return rest.Reply(s.read(ctx, pool, only))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPatch, "/v1/website-settings", "Change what customers see, together with what is in the draft", save(s.publish), edit)
	rest.Handle(api, http.MethodPatch, "/v1/website-draft", "Change the draft of what the website looks like", save(s.saveDraft), edit)
	type discard struct {
		SavedAt time.Time `query:"savedAt" required:"true" doc:"Of the draft that was open. A newer one stays, and the answer is a 409."`
	}
	rest.Handle(api, http.MethodDelete, "/v1/website-draft", "Throw the draft away", func(ctx context.Context, in *discard) (*struct{}, error) {
		return nil, s.discard(ctx, in.SavedAt)
	}, edit)
	rest.Handle(api, http.MethodGet, "/v1/website-versions", "List what the website looked like before, the newest first", func(ctx context.Context, _ *struct{}) (*rest.Output[[]Version], error) {
		return rest.Reply(versions(ctx, pool))
	}, auth.Everyone)
	rest.Handle(api, http.MethodGet, "/v1/website-versions/{id}", "Get what the website looked like", func(ctx context.Context, in *versionID) (*rest.Output[Look], error) {
		return rest.Reply(version(ctx, pool, in.ID))
	}, auth.Everyone)
}
