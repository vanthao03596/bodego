// Package listing keeps how each person set up the lists of the panel: the
// filters they saved as tabs, and the columns they chose.
package listing

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// View is a set of filters saved under a name.
type View struct {
	ID     int64          `json:"id"`
	List   string         `json:"list"`
	Name   string         `json:"name"`
	Search map[string]any `json:"search" doc:"The search params of the list: its filters and sorting."`
}

// NewView is a View to add.
type NewView struct {
	List   string         `json:"list" pattern:"^[a-z-]+$" maxLength:"40"`
	Name   string         `json:"name" minLength:"1" maxLength:"40"`
	Search map[string]any `json:"search"`
}

// ViewFields are the parts of a View that can be edited.
type ViewFields struct {
	Name   rest.Field[string]         `json:"name,omitzero" minLength:"1" maxLength:"40"`
	Search rest.Field[map[string]any] `json:"search,omitzero"`
}

// Columns is which columns a list shows, and in what order.
type Columns struct {
	Ordered []string `json:"ordered" maxItems:"50" nullable:"false" doc:"Every column, hidden ones too."`
	Hidden  []string `json:"hidden" maxItems:"50" nullable:"false"`
}

// ListColumns is the Columns of one list.
type ListColumns struct {
	List string `json:"list"`
	Columns
}

// Settings is everything one person set up.
type Settings struct {
	Views   []View        `json:"views" nullable:"false"`
	Columns []ListColumns `json:"columns" nullable:"false" doc:"Only the lists whose columns were changed."`
}

const selectView = `SELECT id, list, name, search FROM saved_view`

func read(ctx context.Context, db rest.DB, id int64) (View, error) {
	return rest.Row[View](ctx, db, selectView+` WHERE id = $1`, id)
}

// Register adds the routes. Everyone has their own settings, viewers too.
func Register(api huma.API, pool *pgxpool.Pool) {
	rest.Handle(api, http.MethodGet, "/v1/list-settings", "Get your saved views and columns", func(ctx context.Context, _ *struct{}) (*rest.Output[Settings], error) {
		user := auth.User(ctx).ID
		views, err := rest.Rows[View](ctx, pool, selectView+` WHERE user_id = $1 ORDER BY id`, user)
		if err != nil {
			return nil, err
		}
		columns, err := rest.Rows[ListColumns](ctx, pool, `SELECT list, ordered, hidden FROM list_columns WHERE user_id = $1 ORDER BY list`, user)
		return rest.Reply(Settings{views, columns}, err)
	}, auth.Everyone)

	rest.Handle(api, http.MethodPost, "/v1/saved-views", "Save a view", func(ctx context.Context, in *rest.Input[NewView]) (*rest.Output[View], error) {
		return rest.Reply(rest.Row[View](ctx, pool, `INSERT INTO saved_view (user_id, list, name, search) VALUES ($1, $2, $3, $4) RETURNING id, list, name, search`,
			auth.User(ctx).ID, in.Body.List, in.Body.Name, in.Body.Search))
	}, auth.Everyone, rest.Created)

	rest.Handle(api, http.MethodPatch, "/v1/saved-views/{id}", "Change a view", func(ctx context.Context, in *rest.Change[ViewFields]) (*rest.Output[View], error) {
		return rest.Save(ctx, pool, func(tx pgx.Tx) (int64, error) {
			if err := tx.QueryRow(ctx, `SELECT id FROM saved_view WHERE id = $1 AND user_id = $2`, in.ID, auth.User(ctx).ID).Scan(new(int64)); err != nil {
				return 0, err
			}
			var c rest.Columns
			c.Add("name", in.Body.Name)
			c.Add("search", in.Body.Search)
			return in.ID, c.Update(ctx, tx, "saved_view", in.ID)
		}, read)
	}, auth.Everyone)

	rest.Handle(api, http.MethodDelete, "/v1/saved-views/{id}", "Delete a view", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return nil, rest.Changed(pool.Exec(ctx, `DELETE FROM saved_view WHERE id = $1 AND user_id = $2`, in.ID, auth.User(ctx).ID))
	}, auth.Everyone)

	rest.Handle(api, http.MethodPut, "/v1/list-columns/{list}", "Choose the columns of a list", func(ctx context.Context, in *struct {
		List string `path:"list" pattern:"^[a-z-]+$" maxLength:"40"`
		Body Columns
	}) (*rest.Output[ListColumns], error) {
		return rest.Reply(rest.Row[ListColumns](ctx, pool, `INSERT INTO list_columns (user_id, list, ordered, hidden) VALUES ($1, $2, $3, $4)
			ON CONFLICT (user_id, list) DO UPDATE SET ordered = excluded.ordered, hidden = excluded.hidden RETURNING list, ordered, hidden`,
			auth.User(ctx).ID, in.List, in.Body.Ordered, in.Body.Hidden))
	}, auth.Everyone)

	rest.Handle(api, http.MethodDelete, "/v1/list-columns/{list}", "Go back to the usual columns", func(ctx context.Context, in *struct {
		List string `path:"list"`
	}) (*struct{}, error) {
		_, err := pool.Exec(ctx, `DELETE FROM list_columns WHERE list = $1 AND user_id = $2`, in.List, auth.User(ctx).ID)
		return nil, err
	}, auth.Everyone)
}
