// Package returns manages how long customers have to return something.
package returns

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

// Settings are what the shop promises its customers. Staff can always make a return.
type Settings struct {
	Days   int64 `json:"days" doc:"Whole days after the customer got it. 0: the shop promises nothing."`
	Online bool  `json:"online" doc:"Within these days customers can ask for a return or an exchange on the website."`
}

// Fields are the parts of Settings that can be edited: all of them.
type Fields struct {
	Days   rest.Field[int64] `json:"days,omitzero" minimum:"0" maximum:"365"`
	Online rest.Field[bool]  `json:"online,omitzero"`
	Seen   rest.Seen         `json:"seen,omitempty"`
}

// The only row of return_setting.
const only = 1

func read(ctx context.Context, db rest.DB, id int64) (Settings, error) {
	return rest.Row[Settings](ctx, db, `SELECT days, online FROM return_setting WHERE id = $1`, id)
}

// Register adds the routes for the return settings.
func Register(api huma.API, pool *pgxpool.Pool) {
	rest.Handle(api, http.MethodGet, "/v1/return-settings", "Get how long customers can return something", func(ctx context.Context, _ *struct{}) (*rest.Output[Settings], error) {
		return rest.Reply(read(ctx, pool, only))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPatch, "/v1/return-settings", "Change how long customers can return something", func(ctx context.Context, in *rest.Input[Fields]) (*rest.Output[Settings], error) {
		return activity.Update(ctx, pool, "return-settings", "return_setting", only, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			var c rest.Columns
			c.Add("days", in.Body.Days)
			c.Add("online", in.Body.Online)
			return only, c.Update(ctx, tx, "return_setting", only)
		}, read)
	}, auth.Needs(auth.SettingsEdit))
}
