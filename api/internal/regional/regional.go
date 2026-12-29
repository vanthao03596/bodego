// Package regional manages the shop's country, currency and language, its time zone and how it writes dates and times.
package regional

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Settings are for the panel and the website alike. No stored time changes with them.
type Settings struct {
	Country        string        `json:"country" doc:"One of /v1/countries. It decides how numbers and amounts are written."`
	Currency       string        `json:"currency" doc:"Of every price, and one of /v1/countries. The numbers stay when it changes: 12 VND becomes 12.00 SGD."`
	CurrencyFixed  bool          `json:"currencyFixed" doc:"There are orders or purchase orders, so it can't change anymore."`
	CurrencyDigits int           `json:"currencyDigits" db:"-" doc:"How many decimals an amount has. The API counts in the smallest unit."`
	Locale         string        `json:"locale" db:"-" doc:"How the country writes numbers, as a language tag."`
	Language       text.Language `json:"language" doc:"What customers read on the website, in emails and on the payment page. The panel is in it too for staff who haven't chosen one."`
	Timezone       string        `json:"timezone" doc:"An IANA name. It decides when a day starts, and what a time that staff type means."`
	DateFormat     string        `json:"dateFormat" enum:"dd/MM/yyyy,MM/dd/yyyy,dd.MM.yyyy,dd-MM-yyyy,yyyy-MM-dd"`
	TimeFormat     string        `json:"timeFormat" enum:"24h,12h"`
	TaxName        string        `json:"taxName" doc:"What the shop calls its tax, such as VAT. /v1/tax-settings changes it."`
}

// Language is all that someone sees who hasn't logged in.
type Language struct {
	Language text.Language `json:"language"`
}

// Fields are the parts of Settings that can be edited.
type Fields struct {
	Country    rest.Field[string]        `json:"country,omitzero" minLength:"2" maxLength:"2"`
	Currency   rest.Field[string]        `json:"currency,omitzero" minLength:"3" maxLength:"3"`
	Language   rest.Field[text.Language] `json:"language,omitzero"`
	Timezone   rest.Field[string]        `json:"timezone,omitzero" minLength:"1" maxLength:"60"`
	DateFormat rest.Field[string]        `json:"dateFormat,omitzero" enum:"dd/MM/yyyy,MM/dd/yyyy,dd.MM.yyyy,dd-MM-yyyy,yyyy-MM-dd"`
	TimeFormat rest.Field[string]        `json:"timeFormat,omitzero" enum:"24h,12h"`
	Seen       rest.Seen                 `json:"seen,omitempty"`
}

// The only row of regional_setting.
const only = 1

func read(ctx context.Context, db rest.DB, id int64) (Settings, error) {
	s, err := rest.Row[Settings](ctx, db, `SELECT country, currency, `+inUse+` AS currency_fixed, language, timezone, date_format, time_format, (SELECT name FROM tax_setting) AS tax_name
		FROM regional_setting WHERE id = $1`, id)
	here, _ := country.Get(s.Country)
	s.Locale, s.CurrencyDigits = here.Locale, country.Digits(s.Currency)
	return s, err
}

// Register adds the routes for the regional settings.
func Register(api huma.API, pool *pgxpool.Pool) {
	rest.Handle(api, http.MethodGet, "/v1/countries", "List the countries a shop can be in", func(context.Context, *struct{}) (*rest.Output[[]country.Country], error) {
		return rest.Reply(country.All, nil)
	}, auth.Everyone)
	rest.Handle(api, http.MethodGet, "/v1/language", "Get the shop's language, for the login page", func(ctx context.Context, _ *struct{}) (*rest.Output[Language], error) {
		return rest.Reply(rest.Row[Language](ctx, pool, `SELECT language FROM regional_setting WHERE id = $1`, only))
	}, func(op *huma.Operation) { op.Security = auth.Public })
	rest.Handle(api, http.MethodGet, "/v1/regional-settings", "Get the country, the currency, the language, the time zone and the date format", func(ctx context.Context, _ *struct{}) (*rest.Output[Settings], error) {
		return rest.Reply(read(ctx, pool, only))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPatch, "/v1/regional-settings", "Change the country, the currency, the language, the time zone or the date format", func(ctx context.Context, in *rest.Input[Fields]) (*rest.Output[Settings], error) {
		return activity.Update(ctx, pool, "regional-settings", "regional_setting", only, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			if code := in.Body.Country; code.Sent && !code.Null {
				if _, known := country.Get(code.Value); !known {
					return 0, rest.Invalid("country", msg.CountryNotSupported())
				}
			}
			if code := in.Body.Currency; code.Sent && !code.Null {
				if err := changeCurrency(ctx, tx, code.Value); err != nil {
					return 0, err
				}
			}
			if err := checkZone(ctx, tx, in.Body.Timezone); err != nil {
				return 0, err
			}
			if language := in.Body.Language; language.Sent && !language.Null {
				if err := startIn(ctx, tx, language.Value); err != nil {
					return 0, err
				}
			}
			var c rest.Columns
			c.Add("country", in.Body.Country)
			c.Add("currency", in.Body.Currency)
			c.Add("language", in.Body.Language)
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
		return rest.Invalid("timezone", msg.TimezoneDoesntExist())
	}
	return nil
}
