package catalog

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

// BatchChange does the same to several products. What's left out stays as it is.
type BatchChange struct {
	ProductIDs      []int64            `json:"productIds" minItems:"1" maxItems:"500" nullable:"false"`
	Status          rest.Field[string] `json:"status,omitzero" enum:"draft,active,archived"`
	CategoryID      rest.Field[int64]  `json:"categoryId,omitzero" doc:"Null takes them out of their category."`
	AddChannelID    int64              `json:"addChannelId,omitempty" minimum:"1" doc:"On sale there from now on, also those that were planned for later."`
	RemoveChannelID int64              `json:"removeChannelId,omitempty" minimum:"1"`
}

// BatchCount says how many of the products still exist, and so have changed.
type BatchCount struct {
	Changed int64 `json:"changed"`
}

func registerBatch(api huma.API, pool *pgxpool.Pool, refresh func(context.Context, pgx.Tx, ...int64) error) {
	type input struct{ Body BatchChange }
	rest.Handle(api, http.MethodPost, "/v1/products/batch", "Change several products, all of them or none", func(ctx context.Context, in *input) (*rest.Output[BatchCount], error) {
		var out BatchCount
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			var ids []int64
			// In the same order each time, so that two batches don't wait for each other.
			// NO KEY, because orders for these products would wait too otherwise.
			if err := tx.QueryRow(ctx, `SELECT coalesce(array_agg(id), '{}') FROM (SELECT id FROM product WHERE id = ANY ($1) ORDER BY id FOR NO KEY UPDATE) p`,
				in.Body.ProductIDs).Scan(&ids); err != nil {
				return err
			}
			out.Changed = int64(len(ids))
			before := make([]Product, len(ids))
			for i, id := range ids {
				var err error
				if before[i], err = readProduct(ctx, tx, id); err != nil {
					return err
				}
				var c rest.Columns
				c.Add("status", in.Body.Status)
				c.Add("category_id", in.Body.CategoryID)
				if err := c.Update(ctx, tx, "product", id); err != nil {
					return err
				}
			}
			if in.Body.RemoveChannelID != 0 {
				if _, err := tx.Exec(ctx, `DELETE FROM product_publication WHERE channel_id = $1 AND product_id = ANY ($2)`, in.Body.RemoveChannelID, ids); err != nil {
					return err
				}
			}
			if in.Body.AddChannelID != 0 {
				if _, err := tx.Exec(ctx, `INSERT INTO product_publication (channel_id, product_id, publish_at) SELECT $1, unnest($2::bigint[]), now()
					ON CONFLICT (channel_id, product_id) DO UPDATE SET publish_at = least(product_publication.publish_at, now())`, in.Body.AddChannelID, ids); err != nil {
					return err
				}
			}
			for i, id := range ids {
				after, err := readProduct(ctx, tx, id)
				if err != nil {
					return err
				}
				if err := activity.Changed(ctx, tx, "products", id, before[i], after); err != nil {
					return err
				}
			}
			return refresh(ctx, tx, ids...)
		})
		if err != nil {
			return nil, err
		}
		return &rest.Output[BatchCount]{Body: out}, nil
	}, auth.Needs(auth.ProductsEdit))
}
