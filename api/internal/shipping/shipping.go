// Package shipping manages shipping zones, their methods and prices.
package shipping

import (
	"context"
	"errors"
	"fmt"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// Region is a place in a zone. "*" means everywhere else.
type Region struct {
	Country string `json:"country" pattern:"^([A-Z]{2}|\\*)$" doc:"VN, or * for every country that no zone names."`
	City    string `json:"city" minLength:"1" maxLength:"100" doc:"The state where addresses in the country have one, such as CA, and else the city, in Vietnam the province. Or * for the whole country. Accents, case, \"TP.\" and common short names make no difference."`
}

// Rate is the price from a weight or subtotal upwards.
type Rate struct {
	FromValue int64  `json:"fromValue" minimum:"0"`
	Price     *int64 `json:"price" minimum:"0" doc:"Null: not delivered from here on."`
}

// Method is one way to deliver in a zone.
type Method struct {
	ID        int64  `json:"id,omitempty" minimum:"0" doc:"Leave out for a new method."`
	Name      string `json:"name" minLength:"1" maxLength:"100"`
	Active    bool   `json:"active"`
	RateBasis string `json:"rateBasis" enum:"flat,weight,subtotal"`
	FreeFrom  *int64 `json:"freeFrom" minimum:"0" required:"false" doc:"Free when the goods cost this much after discounts."`
	MinDays   *int32 `json:"minDays" minimum:"0" maximum:"365" required:"false"`
	MaxDays   *int32 `json:"maxDays" minimum:"0" maximum:"365" required:"false"`
	Rates     []Rate `json:"rates" minItems:"1" maxItems:"50" nullable:"false"`
}

// Zone is a group of places with the same shipping methods.
type Zone struct {
	ID      int64    `json:"id"`
	Name    string   `json:"name"`
	Regions []Region `json:"regions" nullable:"false"`
	Methods []Method `json:"methods" nullable:"false"`
}

// ZoneFields are the parts of a zone that can be edited.
type ZoneFields struct {
	Name    rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"100"`
	Regions *[]Region          `json:"regions,omitempty" maxItems:"300"`
	Methods *[]Method          `json:"methods,omitempty" maxItems:"50"`
	Seen    rest.Seen          `json:"seen,omitempty"`
}

const selectZone = `
	SELECT z.id, z.name,
	       (SELECT coalesce(json_agg(json_build_object('country', r.country, 'city', r.city) ORDER BY r.country, r.city), '[]')
	        FROM shipping_zone_region r WHERE r.zone_id = z.id) AS regions,
	       (SELECT coalesce(json_agg(json_build_object('id', m.id, 'name', m.name, 'active', m.active, 'rateBasis', m.rate_basis,
	          'freeFrom', m.free_from, 'minDays', m.min_days, 'maxDays', m.max_days,
	          'rates', (SELECT coalesce(json_agg(json_build_object('fromValue', t.from_value, 'price', t.price) ORDER BY t.from_value), '[]')
	                    FROM shipping_rate t WHERE t.method_id = m.id)) ORDER BY m.id), '[]')
	        FROM shipping_method m WHERE m.zone_id = z.id) AS methods
	FROM shipping_zone z`

func read(ctx context.Context, db rest.DB, id int64) (Zone, error) {
	return rest.Row[Zone](ctx, db, selectZone+` WHERE z.id = $1`, id)
}

func saveParts(ctx context.Context, tx pgx.Tx, id int64, in ZoneFields) error {
	if in.Regions != nil {
		if _, err := tx.Exec(ctx, `DELETE FROM shipping_zone_region WHERE zone_id = $1`, id); err != nil {
			return err
		}
		// One at a time, so that two zones can't take the same place at once.
		if _, err := tx.Exec(ctx, `LOCK TABLE shipping_zone_region IN SHARE ROW EXCLUSIVE MODE`); err != nil {
			return err
		}
		for _, r := range *in.Regions {
			if r.City != "*" {
				state, ok := address.State(r.Country, r.City)
				if !ok {
					return rest.Invalid("regions", fmt.Sprintf("%s không có trong danh sách bang, tỉnh của nước này.", r.City))
				}
				r.City = state
			}
			if err := checkFree(ctx, tx, id, r); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `INSERT INTO shipping_zone_region (country, city, zone_id) VALUES ($1, $2, $3)`, r.Country, r.City, id); err != nil {
				return err
			}
		}
	}
	if in.Methods == nil {
		return nil
	}
	keep := []int64{}
	for _, m := range *in.Methods {
		if m.ID != 0 {
			keep = append(keep, m.ID)
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM shipping_method WHERE zone_id = $1 AND id <> ALL ($2)`, id, keep); err != nil {
		return err
	}
	// Free every name first, so two methods can swap theirs.
	if _, err := tx.Exec(ctx, `UPDATE shipping_method SET name = 'renaming ' || id WHERE zone_id = $1`, id); err != nil {
		return err
	}
	for _, m := range *in.Methods {
		if m.MinDays != nil && m.MaxDays != nil && *m.MaxDays < *m.MinDays {
			return rest.Invalid("methods", fmt.Sprintf("%s: thời gian giao chậm nhất ngắn hơn thời gian nhanh nhất.", m.Name))
		}
		if err := saveMethod(ctx, tx, id, m); err != nil {
			return err
		}
	}
	return nil
}

// checkFree refuses a place that is in another zone, also when it's written another way there.
func checkFree(ctx context.Context, tx pgx.Tx, zone int64, r Region) error {
	var name, city string
	err := tx.QueryRow(ctx, `
		SELECT z.name, r.city FROM shipping_zone_region r JOIN shipping_zone z ON z.id = r.zone_id
		WHERE r.zone_id <> $1 AND r.country = $2 AND (r.city = $3 OR (r.city <> '*' AND $3 <> '*' AND city_key(r.city) = city_key($3)))
		ORDER BY r.city <> $3 LIMIT 1`, zone, r.Country, r.City).Scan(&name, &city)
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		return nil
	case err != nil:
		return err
	case city == r.City:
		return rest.Invalid("regions", "Một trong các nơi này đã thuộc khu vực khác.")
	}
	return rest.Invalid("regions", fmt.Sprintf("%s đã thuộc khu vực %s, ghi là %s.", r.City, name, city))
}

func saveMethod(ctx context.Context, tx pgx.Tx, zone int64, m Method) error {
	args := []any{zone, m.Name, m.Active, m.RateBasis, m.FreeFrom, m.MinDays, m.MaxDays}
	if m.ID == 0 {
		if err := tx.QueryRow(ctx, `INSERT INTO shipping_method (zone_id, name, active, rate_basis, free_from, min_days, max_days)
			VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, args...).Scan(&m.ID); err != nil {
			return err
		}
	} else if err := rest.Changed(tx.Exec(ctx, `UPDATE shipping_method SET name = $2, active = $3, rate_basis = $4, free_from = $5, min_days = $6, max_days = $7
		WHERE zone_id = $1 AND id = $8`, append(args, m.ID)...)); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM shipping_rate WHERE method_id = $1`, m.ID); err != nil {
		return err
	}
	seen := map[int64]bool{}
	for _, r := range m.Rates {
		if m.RateBasis == "flat" {
			r.FromValue = 0
		}
		if seen[r.FromValue] {
			return rest.Invalid("methods", fmt.Sprintf("%s: hai mức giá bắt đầu từ cùng một giá trị.", m.Name))
		}
		seen[r.FromValue] = true
		if _, err := tx.Exec(ctx, `INSERT INTO shipping_rate (method_id, from_value, price) VALUES ($1, $2, $3)`, m.ID, r.FromValue, r.Price); err != nil {
			return err
		}
	}
	return nil
}

// Register adds the shipping routes.
func Register(api huma.API, pool *pgxpool.Pool) {
	rest.Handle(api, http.MethodGet, "/v1/shipping-zones", "List shipping zones", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[Zone]], error) {
		return rest.Reply(rest.Find[Zone](ctx, pool, *in, rest.List{
			SQL: selectZone + ` WHERE ` + rest.Found(`z.name`), Sorts: map[string]string{"": "id", "name": rest.ByText("name")},
		}))
	}, auth.Everyone)
	rest.Handle(api, http.MethodGet, "/v1/shipping-zones/{id}", "Get a shipping zone", func(ctx context.Context, in *rest.ID) (*rest.Output[Zone], error) {
		return rest.Reply(read(ctx, pool, in.ID))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPost, "/v1/shipping-zones", "Add a shipping zone", func(ctx context.Context, in *rest.Input[ZoneFields]) (*rest.Output[Zone], error) {
		return activity.Save(ctx, pool, "shipping-zones", 0, func(tx pgx.Tx) (int64, error) {
			var c rest.Columns
			c.Add("name", in.Body.Name)
			id, err := c.Insert(ctx, tx, "shipping_zone")
			if err != nil {
				return 0, err
			}
			return id, saveParts(ctx, tx, id, in.Body)
		}, read)
	}, rest.Created, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPatch, "/v1/shipping-zones/{id}", "Change a shipping zone", func(ctx context.Context, in *rest.Change[ZoneFields]) (*rest.Output[Zone], error) {
		return activity.Update(ctx, pool, "shipping-zones", "shipping_zone", in.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			var c rest.Columns
			c.Add("name", in.Body.Name)
			if err := c.Update(ctx, tx, "shipping_zone", in.ID); err != nil {
				return 0, err
			}
			return in.ID, saveParts(ctx, tx, in.ID, in.Body)
		}, read)
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/shipping-zones/{id}", "Delete a shipping zone", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "shipping-zones", in.ID, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM shipping_zone WHERE id = $1`, in.ID))
		}, read)
	}, auth.Needs(auth.SettingsEdit))
}
