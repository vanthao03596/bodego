// Package tax manages whether the shop's prices include tax, and how much it is.
package tax

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/activity"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Settings are for what is sold or ordered from now on. Everything before keeps
// the tax it had.
type Settings struct {
	RateBps          int32 `json:"rateBps" doc:"Of sales. 1000 is 10%, and 0 is no tax."`
	SalesIncluded    bool  `json:"salesIncluded" doc:"Whether the prices of products and delivery include it. If not, it's added to the products when they are sold."`
	PurchaseIncluded bool  `json:"purchaseIncluded" doc:"Whether a new purchase order starts with unit costs that include tax."`
	PurchaseInCost   bool  `json:"purchaseInCost" doc:"Whether the tax of a new purchase order starts as part of what the goods cost."`
}

// Fields are the parts of Settings that can be edited: all of them.
type Fields struct {
	RateBps          rest.Field[int64] `json:"rateBps,omitzero" minimum:"0" maximum:"10000"`
	SalesIncluded    rest.Field[bool]  `json:"salesIncluded,omitzero"`
	PurchaseIncluded rest.Field[bool]  `json:"purchaseIncluded,omitzero"`
	PurchaseInCost   rest.Field[bool]  `json:"purchaseInCost,omitzero"`
	Seen             rest.Seen         `json:"seen,omitempty"`
}

// The only row of tax_setting.
const only = 1

func read(ctx context.Context, db rest.DB, id int64) (Settings, error) {
	return rest.Row[Settings](ctx, db, `SELECT rate_bps, sales_included, purchase_included, purchase_in_cost FROM tax_setting WHERE id = $1`, id)
}

// Register adds the routes for the tax settings.
func Register(api huma.API, pool *pgxpool.Pool) {
	rest.Handle(api, http.MethodGet, "/v1/tax-settings", "Get the tax settings", func(ctx context.Context, _ *struct{}) (*rest.Output[Settings], error) {
		return rest.Reply(read(ctx, pool, only))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPatch, "/v1/tax-settings", "Change the tax settings", func(ctx context.Context, in *rest.Input[Fields]) (*rest.Output[Settings], error) {
		return activity.Update(ctx, pool, "tax-settings", "tax_setting", only, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			var c rest.Columns
			c.Add("rate_bps", in.Body.RateBps)
			c.Add("sales_included", in.Body.SalesIncluded)
			c.Add("purchase_included", in.Body.PurchaseIncluded)
			c.Add("purchase_in_cost", in.Body.PurchaseInCost)
			return only, c.Update(ctx, tx, "tax_setting", only)
		}, read)
	}, auth.Needs(auth.SettingsEdit))
}
