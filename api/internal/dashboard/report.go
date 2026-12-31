package dashboard

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// maxExported is how many rows a file can have, as for the lists.
const maxExported = 10_000

// Days are the first and the last day of a report.
type Days struct {
	From string `json:"from" format:"date"`
	To   string `json:"to" format:"date" doc:"Included. Never after today."`
}

func (p period) days() Days {
	return Days{p.first.Format(time.DateOnly), p.last.Format(time.DateOnly)}
}

// PreviousDays are those that a report is compared with.
type PreviousDays struct {
	PreviousFrom string `json:"previousFrom" format:"date"`
	PreviousTo   string `json:"previousTo" format:"date"`
}

func (p period) previousDays() PreviousDays {
	return PreviousDays{p.previousFirst.Format(time.DateOnly), p.previousLast.Format(time.DateOnly)}
}

// whole is a list that fits on one page, whatever its length.
func whole[T any](items []T) rest.Page[T] {
	return rest.Page[T]{Items: items, Total: len(items), Page: 1, PageSize: max(len(items), 1), PageCount: 1}
}

// startOf is the step of time that a column falls in, as step.starts has it.
// unit and zone are the numbers of their arguments. Behind the zone there can be something to add to the time there.
func startOf(column, unit, zone string) string {
	return `to_char(date_trunc(` + unit + `, ` + column + ` AT TIME ZONE ` + zone + `), 'YYYY-MM-DD HH24')`
}

// everything is the query string of a report that can be read in pages.
type everything interface{ Everything(limit int) }

// handleReport adds a report at path, and all of its rows at once for a file at
// path/export. rows counts those of an answer, for the activity log.
func handleReport[I, O any](api huma.API, pool *pgxpool.Pool, path, summary string, find func(context.Context, *I) (O, error), rows func(O) int) {
	rest.Handle(api, http.MethodGet, path, summary, func(ctx context.Context, in *I) (*rest.Output[O], error) {
		return rest.Reply(find(ctx, in))
	}, auth.Needs(auth.ReportsView))
	rest.Handle(api, http.MethodGet, path+"/export", summary+", all rows at once for a file", func(ctx context.Context, in *I) (*rest.Output[O], error) {
		if !auth.Can(ctx, auth.Export) {
			return nil, rest.Forbidden(msg.RoleCantExport())
		}
		if paged, ok := any(in).(everything); ok {
			paged.Everything(maxExported)
		}
		out, err := find(ctx, in)
		if err != nil {
			return nil, err
		}
		return rest.Reply(out, activity.Log(ctx, pool, activity.Entry{Action: "export", Subject: "reports", Details: activity.Details{Rows: rows(out)}}))
	}, auth.Needs(auth.ReportsView))
}
