package activity

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/clock"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// Row is an entry in the list.
type Row struct {
	ID        int64     `json:"id"`
	CreatedAt time.Time `json:"createdAt"`
	Actor     string    `json:"actor" doc:"What the person was called then."`
	Action    string    `json:"action" enum:"create,update,delete,publish,export"`
	Subject   string    `json:"subject" doc:"A collection of this API, such as products."`
	SubjectID *int64    `json:"subjectId"`
	Title     string    `json:"title" doc:"What the record was called then."`
	Details   Details   `json:"details"`

	Currency       string `json:"currency" doc:"Of the amounts in the details. The shop may have changed its own since."`
	CurrencyDigits int    `json:"currencyDigits" db:"-" doc:"How many decimals they have."`
}

// Register adds the route. Days start at midnight in the shop's time zone. The log shows costs and staff, so it's for admins.
func Register(api huma.API, pool *pgxpool.Pool) {
	type listInput struct {
		rest.ListQuery
		ActorID int64  `query:"actorId" minimum:"0"`
		Action  string `query:"action" enum:"create,update,delete,publish,export"`
		Subject string `query:"subject" maxLength:"40"`
		From    string `query:"from" format:"date"`
		To      string `query:"to" format:"date"`
	}
	rest.Handle(api, http.MethodGet, "/v1/activity", "List who did what", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[Row]], error) {
		zone, err := clock.Zone(ctx, pool)
		if err != nil {
			return nil, err
		}
		page, err := rest.Find[Row](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT id, created_at, actor, action, subject, subject_id, title, details,
				coalesce(currency, (SELECT currency FROM regional_setting)) AS currency FROM activity
				WHERE ` + rest.Found(`title`) + `
				AND (@actor = 0 OR actor_id = @actor) AND (@action = '' OR action = @action) AND (@subject = '' OR subject = @subject)
				AND created_at >= coalesce(nullif(@from, '')::date::timestamp AT TIME ZONE @timezone, '-infinity')
				AND created_at < coalesce((nullif(@to, '')::date + 1)::timestamp AT TIME ZONE @timezone, 'infinity')`,
			Args:  pgx.NamedArgs{"actor": in.ActorID, "action": in.Action, "subject": in.Subject, "from": in.From, "to": in.To, "timezone": zone.String()},
			Sorts: map[string]string{"": "created_at", "createdAt": "created_at"},
		})
		for i, row := range page.Items {
			page.Items[i].CurrencyDigits = country.Digits(row.Currency)
		}
		return rest.Reply(page, err)
	}, auth.AdminOnly)
}
