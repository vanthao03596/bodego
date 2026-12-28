package catalog

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// PriceListRow is a price list in the list.
type PriceListRow struct {
	ID            int64      `json:"id"`
	Name          string     `json:"name"`
	AdjustmentBps int32      `json:"adjustmentBps"`
	PriceCount    int64      `json:"priceCount" doc:"Variants with a price of their own."`
	Audiences     []Audience `json:"audiences" nullable:"false"`
}

// Audience is who a price list applies to, by name. Null means everyone.
type Audience struct {
	Channel *string `json:"channel"`
	Group   *string `json:"group"`
}

// PriceList is a price list with everything the edit page needs.
type PriceList struct {
	ID            int64          `json:"id"`
	Name          string         `json:"name"`
	AdjustmentBps int32          `json:"adjustmentBps"`
	Assignments   []Assignment   `json:"assignments" nullable:"false"`
	Prices        []VariantPrice `json:"prices" nullable:"false"`
}

// Assignment applies a price list to a channel, a customer group, both
// together, or with neither to everyone.
type Assignment struct {
	ChannelID *int64 `json:"channelId"`
	GroupID   *int64 `json:"groupId"`
	Priority  int16  `json:"priority" minimum:"1" maximum:"1000" doc:"When several lists apply to a customer, the lowest number wins."`
}

// Price replaces the price of one variant, from a quantity up.
type Price struct {
	VariantID int64 `json:"variantId" minimum:"1"`
	MinQty    int32 `json:"minQty" minimum:"1" maximum:"1000000"`
	Price     int64 `json:"price" minimum:"0"`
}

// VariantPrice adds what the page shows next to a Price.
type VariantPrice struct {
	Price
	ProductTitle string `json:"productTitle"`
	Title        string `json:"title"`
	BasePrice    int64  `json:"basePrice"`
}

// PriceListFields are the parts of a price list that can be edited.
type PriceListFields struct {
	Name          rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"200"`
	AdjustmentBps rest.Field[int32]  `json:"adjustmentBps,omitzero" minimum:"-10000" maximum:"100000" doc:"-500 is 5% below the normal price. Variants in prices don't use it."`
	Assignments   *[]Assignment      `json:"assignments,omitempty" maxItems:"100"`
	Prices        *[]Price           `json:"prices,omitempty" maxItems:"2000"`
	Seen          rest.Seen          `json:"seen,omitempty"`
}

func readPriceList(ctx context.Context, db rest.DB, id int64) (PriceList, error) {
	return rest.Row[PriceList](ctx, db, `
		SELECT l.id, l.name, l.adjustment_bps,
		       (SELECT coalesce(json_agg(json_build_object('channelId', a.channel_id, 'groupId', a.customer_group_id, 'priority', a.priority)
		          ORDER BY a.priority, a.id), '[]') FROM price_list_assignment a WHERE a.price_list_id = l.id) AS assignments,
		       (SELECT coalesce(json_agg(json_build_object('variantId', v.id, 'minQty', x.min_qty, 'price', x.price,
		          'productTitle', p.title, 'title', v.title, 'basePrice', v.price) ORDER BY p.title COLLATE "vi-x-icu", p.id, v.position, v.id, x.min_qty), '[]')
		        FROM price_list_price x JOIN product_variant v ON v.id = x.variant_id JOIN product p ON p.id = v.product_id
		        WHERE x.price_list_id = l.id) AS prices
		FROM price_list l WHERE l.id = $1`, id)
}

func registerPriceLists(api huma.API, pool *pgxpool.Pool) {
	columns := func(in PriceListFields) *rest.Columns {
		var c rest.Columns
		c.Add("name", in.Name)
		c.Add("adjustment_bps", in.AdjustmentBps)
		return &c
	}
	activity.List(api, pool, "/v1/price-lists", "List price lists", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[PriceListRow]], error) {
		return rest.Reply(rest.Find[PriceListRow](ctx, pool, *in, rest.List{
			SQL: `SELECT l.id, l.name, l.adjustment_bps,
				(SELECT count(DISTINCT variant_id) FROM price_list_price x WHERE x.price_list_id = l.id) AS price_count,
				(SELECT coalesce(json_agg(json_build_object('channel', c.name, 'group', g.name) ORDER BY a.priority, a.id), '[]')
				 FROM price_list_assignment a LEFT JOIN channel c ON c.id = a.channel_id LEFT JOIN customer_group g ON g.id = a.customer_group_id
				 WHERE a.price_list_id = l.id) AS audiences
				FROM price_list l WHERE ` + rest.Found(`l.name`),
			Sorts: map[string]string{"": rest.ByText("name"), "name": rest.ByText("name"), "adjustmentBps": "adjustment_bps"},
		}))
	}, auth.Needs(auth.DiscountsView))
	rest.Handle(api, http.MethodGet, "/v1/price-lists/{id}", "Get a price list", func(ctx context.Context, in *rest.ID) (*rest.Output[PriceList], error) {
		return rest.Reply(readPriceList(ctx, pool, in.ID))
	}, auth.Needs(auth.DiscountsView))
	rest.Handle(api, http.MethodPost, "/v1/price-lists", "Add a price list", func(ctx context.Context, in *rest.Input[PriceListFields]) (*rest.Output[PriceList], error) {
		return activity.Save(ctx, pool, "price-lists", 0, func(tx pgx.Tx) (int64, error) {
			var currency string
			if err := tx.QueryRow(ctx, `SELECT currency FROM regional_setting`).Scan(&currency); err != nil {
				return 0, err
			}
			c := columns(in.Body)
			c.Put("currency", currency)
			id, err := c.Insert(ctx, tx, "price_list")
			if err != nil {
				return 0, err
			}
			return id, savePriceListParts(ctx, tx, id, in.Body)
		}, readPriceList)
	}, rest.Created, auth.Needs(auth.DiscountsEdit))
	rest.Handle(api, http.MethodPatch, "/v1/price-lists/{id}", "Change a price list", func(ctx context.Context, in *rest.Change[PriceListFields]) (*rest.Output[PriceList], error) {
		return activity.Update(ctx, pool, "price-lists", "price_list", in.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			if err := columns(in.Body).Update(ctx, tx, "price_list", in.ID); err != nil {
				return 0, err
			}
			return in.ID, savePriceListParts(ctx, tx, in.ID, in.Body)
		}, readPriceList)
	}, auth.Needs(auth.DiscountsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/price-lists/{id}", "Delete a price list", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "price-lists", in.ID, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM price_list WHERE id = $1`, in.ID))
		}, readPriceList)
	}, auth.Needs(auth.DiscountsEdit))
}

func savePriceListParts(ctx context.Context, tx pgx.Tx, id int64, in PriceListFields) error {
	if in.Assignments != nil {
		if _, err := tx.Exec(ctx, `DELETE FROM price_list_assignment WHERE price_list_id = $1`, id); err != nil {
			return err
		}
		for _, a := range *in.Assignments {
			if _, err := tx.Exec(ctx, `INSERT INTO price_list_assignment (price_list_id, channel_id, customer_group_id, priority) VALUES ($1, $2, $3, $4)`,
				id, a.ChannelID, a.GroupID, a.Priority); err != nil {
				return err
			}
		}
	}
	if in.Prices == nil {
		return nil
	}
	if _, err := tx.Exec(ctx, `DELETE FROM price_list_price WHERE price_list_id = $1`, id); err != nil {
		return err
	}
	rows := make([][]any, len(*in.Prices))
	for i, p := range *in.Prices {
		rows[i] = []any{id, p.VariantID, p.MinQty, p.Price}
	}
	_, err := tx.CopyFrom(ctx, pgx.Identifier{"price_list_price"}, []string{"price_list_id", "variant_id", "min_qty", "price"}, pgx.CopyFromRows(rows))
	return err
}
