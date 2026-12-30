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
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Category is what kind of thing a product is. A product has at most one.
type Category struct {
	ID           int64       `json:"id"`
	Name         string      `json:"name"`
	Groups       []SpecGroup `json:"groups" nullable:"false" doc:"The specs that its products have, in the order that customers see them."`
	ProductCount int64       `json:"productCount"`
}

// CategoryFields are the parts of a category that can be edited.
type CategoryFields struct {
	Name   rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"100"`
	Groups *[]SpecGroup       `json:"groups,omitempty" maxItems:"30" doc:"All of them. Products keep what they have when a spec is taken out."`
	Seen   rest.Seen          `json:"seen,omitempty"`
}

func registerCategories(api huma.API, pool *pgxpool.Pool) {
	const selectCategory = `SELECT c.id, c.name, ` + categoryGroups + ` AS groups, (SELECT count(*) FROM product p WHERE p.category_id = c.id) AS product_count FROM category c`
	read := func(ctx context.Context, db rest.DB, id int64) (Category, error) {
		return rest.Row[Category](ctx, db, selectCategory+` WHERE c.id = $1`, id)
	}
	columns := func(in CategoryFields) *rest.Columns {
		var c rest.Columns
		c.Add("name", in.Name)
		return &c
	}
	rest.Handle(api, http.MethodGet, "/v1/categories", "List categories", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[Category]], error) {
		// The panel chooses from all of them.
		in.Everything(10_000)
		return rest.Reply(rest.Find[Category](ctx, pool, *in, rest.List{
			SQL:   selectCategory + ` WHERE ` + rest.Found(`c.name`),
			Sorts: map[string]string{"": rest.ByText("name"), "name": rest.ByText("name")},
		}))
	}, auth.Everyone)
	rest.Handle(api, http.MethodGet, "/v1/categories/{id}", "Get a category", func(ctx context.Context, in *rest.ID) (*rest.Output[Category], error) {
		return rest.Reply(read(ctx, pool, in.ID))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPost, "/v1/categories", "Add a category", func(ctx context.Context, in *rest.Input[CategoryFields]) (*rest.Output[Category], error) {
		return activity.Save(ctx, pool, "categories", 0, func(tx pgx.Tx) (int64, error) {
			id, err := columns(in.Body).Insert(ctx, tx, "category")
			if err != nil {
				return 0, err
			}
			return id, saveTemplate(ctx, tx, id, in.Body.Groups)
		}, read)
	}, rest.Created, auth.Needs(auth.ProductsEdit))
	rest.Handle(api, http.MethodPatch, "/v1/categories/{id}", "Change a category", func(ctx context.Context, in *rest.Change[CategoryFields]) (*rest.Output[Category], error) {
		return activity.Update(ctx, pool, "categories", "category", in.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			if err := columns(in.Body).Update(ctx, tx, "category", in.ID); err != nil {
				return 0, err
			}
			return in.ID, saveTemplate(ctx, tx, in.ID, in.Body.Groups)
		}, read)
	}, auth.Needs(auth.ProductsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/categories/{id}", "Delete a category; its products stay", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		var used bool
		if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM collection_condition WHERE field = 'category' AND value = $1::bigint::text)`, in.ID).Scan(&used); err != nil {
			return nil, err
		}
		if used {
			return nil, rest.Conflict(msg.CategoryHasCollection())
		}
		return activity.Delete(ctx, pool, "categories", in.ID, func(tx pgx.Tx) error {
			// A block of the home page that has only this one would show all of them.
			if _, err := tx.Exec(ctx, `UPDATE website_block w SET visible = false
				WHERE (SELECT array_agg(category_id) FROM website_block_category WHERE block_id = w.id) = ARRAY[$1::bigint]`, in.ID); err != nil {
				return err
			}
			return rest.Changed(tx.Exec(ctx, `DELETE FROM category WHERE id = $1`, in.ID))
		}, read)
	}, auth.Needs(auth.ProductsDelete))
}
