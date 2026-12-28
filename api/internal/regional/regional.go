// Package regional manages the shop's time zone and how it writes dates and times.
package regional

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/activity"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Settings are for the panel and the website alike. No stored time changes with them.
type Settings struct {
	Timezone   string `json:"timezone" doc:"An IANA name. It decides when a day starts, and what a time that staff type means."`
	DateFormat string `json:"dateFormat" enum:"dd/MM/yyyy,dd-MM-yyyy,yyyy-MM-dd"`
	TimeFormat string `json:"timeFormat" enum:"24h,12h"`
}

// Fields are the parts of Settings that can be edited: all of them.
type Fields struct {
	Timezone   rest.Field[string] `json:"timezone,omitzero" minLength:"1" maxLength:"60"`
	DateFormat rest.Field[string] `json:"dateFormat,omitzero" enum:"dd/MM/yyyy,dd-MM-yyyy,yyyy-MM-dd"`
	TimeFormat rest.Field[string] `json:"timeFormat,omitzero" enum:"24h,12h"`
	Seen       rest.Seen          `json:"seen,omitempty"`
}

// The only row of regional_setting.
const only = 1

func read(ctx context.Context, db rest.DB, id int64) (Settings, error) {
	return rest.Row[Settings](ctx, db, `SELECT timezone, date_format, time_format FROM regional_setting WHERE id = $1`, id)
}

// Register adds the routes for the regional settings.
func Register(api huma.API, pool *pgxpool.Pool) {
	rest.Handle(api, http.MethodGet, "/v1/regional-settings", "Get the time zone and the date format", func(ctx context.Context, _ *struct{}) (*rest.Output[Settings], error) {
		return rest.Reply(read(ctx, pool, only))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPatch, "/v1/regional-settings", "Change the time zone and the date format", func(ctx context.Context, in *rest.Input[Fields]) (*rest.Output[Settings], error) {
		return activity.Update(ctx, pool, "regional-settings", "regional_setting", only, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			if err := checkZone(ctx, tx, in.Body.Timezone); err != nil {
				return 0, err
			}
			var c rest.Columns
			c.Add("timezone", in.Body.Timezone)
			c.Add("date_format", in.Body.DateFormat)
			c.Add("time_format", in.Body.TimeFormat)
			return only, c.Update(ctx, tx, "regional_setting", only)
		}, read)
	}, auth.Needs(auth.SettingsEdit))
}

// checkZone wants a name that both Go and the database know: reports use both.
func checkZone(ctx context.Context, db rest.DB, name rest.Field[string]) error {
	if !name.Sent || name.Null {
		return nil // Null is refused by the column.
	}
	known := false
	// Go also takes "Local", which means the server's own zone.
	if _, err := time.LoadLocation(name.Value); err == nil {
		if err := db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = $1)`, name.Value).Scan(&known); err != nil {
			return err
		}
	}
	if !known {
		return rest.Invalid("timezone", "Không có múi giờ này.")
	}
	return nil
}
