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

// Paint is what a color looks like.
type Paint struct {
	Hex  string  `json:"hex"`
	Hex2 *string `json:"hex2" doc:"The other half of a two-colored one."`
}

// Color is what the option values with its name look like, in all products.
type Color struct {
	ID   int64   `json:"id"`
	Name string  `json:"name"`
	Hex  string  `json:"hex"`
	Hex2 *string `json:"hex2" doc:"The other half of a two-colored one."`
}

// ColorFields are the parts of a color that can be edited.
type ColorFields struct {
	Name rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"100"`
	Hex  rest.Field[string] `json:"hex,omitzero" pattern:"^#[0-9a-f]{6}$"`
	Hex2 rest.Field[string] `json:"hex2,omitzero" pattern:"^#[0-9a-f]{6}$"`
}

func registerColors(api huma.API, pool *pgxpool.Pool) {
	const selectColor = `SELECT c.id, c.name, c.hex, c.hex2 FROM color c`
	read := func(ctx context.Context, db rest.DB, id int64) (Color, error) {
		return rest.Row[Color](ctx, db, selectColor+` WHERE c.id = $1`, id)
	}
	columns := func(in ColorFields) *rest.Columns {
		var c rest.Columns
		c.Add("name", in.Name)
		c.Add("hex", in.Hex)
		c.Add("hex2", in.Hex2)
		return &c
	}
	rest.Handle(api, http.MethodGet, "/v1/colors", "List all colors", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[Color]], error) {
		// The panel finds the color of a value by its name, so it needs every one of them.
		in.Everything(10_000)
		return rest.Reply(rest.Find[Color](ctx, pool, *in, rest.List{
			SQL:   selectColor + ` WHERE strpos(search_text(c.name), search_text(@q)) > 0`,
			Sorts: map[string]string{"": rest.ByText("name"), "name": rest.ByText("name")},
		}))
	}, auth.Needs(auth.ProductsView))
	rest.Handle(api, http.MethodPost, "/v1/colors", "Add a color", func(ctx context.Context, in *rest.Input[ColorFields]) (*rest.Output[Color], error) {
		return activity.Save(ctx, pool, "colors", 0, func(tx pgx.Tx) (int64, error) {
			return columns(in.Body).Insert(ctx, tx, "color")
		}, read)
	}, rest.Created, auth.Needs(auth.ProductsEdit))
	rest.Handle(api, http.MethodPatch, "/v1/colors/{id}", "Change a color", func(ctx context.Context, in *rest.Change[ColorFields]) (*rest.Output[Color], error) {
		return activity.Save(ctx, pool, "colors", in.ID, func(tx pgx.Tx) (int64, error) {
			return in.ID, columns(in.Body).Update(ctx, tx, "color", in.ID)
		}, read)
	}, auth.Needs(auth.ProductsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/colors/{id}", "Delete a color; values with its name show as text", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "colors", in.ID, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM color WHERE id = $1`, in.ID))
		}, read)
	}, auth.Needs(auth.ProductsDelete))
}
