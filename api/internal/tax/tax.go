// Package tax manages what the shop's tax is called, how much it is, and whether prices include it.
package tax

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Settings are for what is sold or ordered from now on. Everything before keeps
// the tax it had.
type Settings struct {
	TaxName          string         `json:"taxName" doc:"What customers and staff read, such as VAT or GST."`
	RateBps          float64        `json:"rateBps" doc:"Of sales. 1000 is 10%, 887.5 is 8.875%, and 0 is no tax. It has up to two decimals."`
	CategoryRates    []CategoryRate `json:"categoryRates" nullable:"false" doc:"The categories with a rate of their own. It only counts if rateBps isn't 0."`
	SalesIncluded    bool           `json:"salesIncluded" doc:"Whether the prices of products and delivery include it. If not, it's added to the products when they are sold."`
	PurchaseIncluded bool           `json:"purchaseIncluded" doc:"Whether a new purchase order starts with unit costs that include tax."`
	PurchaseInCost   bool           `json:"purchaseInCost" doc:"Whether the tax of a new purchase order starts as part of what the goods cost."`
}

// CategoryRate is for what is taxed at another rate than the rest, such as food or books.
type CategoryRate struct {
	ID      int64   `json:"id" doc:"Of the category."`
	Name    string  `json:"name"`
	RateBps float64 `json:"rateBps"`
}

// CategoryRateFields set the rate of a category.
type CategoryRateFields struct {
	ID      int64   `json:"id" minimum:"1"`
	RateBps float64 `json:"rateBps" minimum:"0" maximum:"10000"`
}

// Fields are the parts of Settings that can be edited: all of them.
type Fields struct {
	TaxName          rest.Field[string]    `json:"taxName,omitzero" minLength:"1" maxLength:"30"`
	CategoryRates    *[]CategoryRateFields `json:"categoryRates,omitempty" maxItems:"100" doc:"All of them."`
	RateBps          rest.Field[float64]   `json:"rateBps,omitzero" minimum:"0" maximum:"10000"`
	SalesIncluded    rest.Field[bool]      `json:"salesIncluded,omitzero"`
	PurchaseIncluded rest.Field[bool]      `json:"purchaseIncluded,omitzero"`
	PurchaseInCost   rest.Field[bool]      `json:"purchaseInCost,omitzero"`
	Seen             rest.Seen             `json:"seen,omitempty"`
}

// The only row of tax_setting.
const only = 1

func read(ctx context.Context, db rest.DB, id int64) (Settings, error) {
	return rest.Row[Settings](ctx, db, `SELECT name AS tax_name, rate_bps, sales_included, purchase_included, purchase_in_cost,
		coalesce((SELECT json_agg(json_build_object('id', c.id, 'name', c.name, 'rateBps', r.rate_bps) ORDER BY lower(c.name)) FROM tax_category_rate r JOIN category c ON c.id = r.category_id), '[]') AS category_rates
		FROM tax_setting WHERE id = $1`, id)
}

func saveCategoryRates(ctx context.Context, tx pgx.Tx, rates *[]CategoryRateFields) error {
	if rates == nil {
		return nil
	}
	if _, err := tx.Exec(ctx, `DELETE FROM tax_category_rate`); err != nil {
		return err
	}
	for _, r := range *rates {
		tag, err := tx.Exec(ctx, `INSERT INTO tax_category_rate (category_id, rate_bps) SELECT id, $2 FROM category WHERE id = $1 ON CONFLICT DO NOTHING`, r.ID, r.RateBps)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return rest.Invalid("categoryRates", msg.TaxCategoryIsWrong())
		}
	}
	return nil
}

// Register adds the routes for the tax settings.
func Register(api huma.API, pool *pgxpool.Pool) {
	rest.Handle(api, http.MethodGet, "/v1/tax-settings", "Get the tax settings", func(ctx context.Context, _ *struct{}) (*rest.Output[Settings], error) {
		return rest.Reply(read(ctx, pool, only))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPatch, "/v1/tax-settings", "Change the tax settings", func(ctx context.Context, in *rest.Input[Fields]) (*rest.Output[Settings], error) {
		return activity.Update(ctx, pool, "tax-settings", "tax_setting", only, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			if err := saveCategoryRates(ctx, tx, in.Body.CategoryRates); err != nil {
				return 0, err
			}
			var c rest.Columns
			c.Add("name", in.Body.TaxName)
			c.Add("rate_bps", in.Body.RateBps)
			c.Add("sales_included", in.Body.SalesIncluded)
			c.Add("purchase_included", in.Body.PurchaseIncluded)
			c.Add("purchase_in_cost", in.Body.PurchaseInCost)
			return only, c.Update(ctx, tx, "tax_setting", only)
		}, read)
	}, auth.Needs(auth.SettingsEdit))
}
