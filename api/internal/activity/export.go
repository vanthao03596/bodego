package activity

import (
	"context"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// maxExported is how many rows one file can have.
const maxExported = 10_000

// List registers a list that can also be exported: path/export answers with all
// rows at once, needs auth.Export as well, and leaves an entry in the log.
func List[I, T any, P interface {
	*I
	Everything(limit int)
}](api huma.API, pool *pgxpool.Pool, path, summary string, find func(context.Context, *I) (*rest.Output[rest.Page[T]], error), access func(*huma.Operation)) {
	rest.Handle(api, http.MethodGet, path, summary, find, access)
	rest.Handle(api, http.MethodGet, path+"/export", summary+", all rows at once for a file", func(ctx context.Context, in *I) (*rest.Output[rest.Page[T]], error) {
		if !auth.Can(ctx, auth.Export) {
			return nil, rest.Forbidden(msg.RoleCantExport())
		}
		P(in).Everything(maxExported)
		out, err := find(ctx, in)
		if err != nil {
			return nil, err
		}
		return out, Log(ctx, pool, Entry{Action: "export", Subject: strings.TrimPrefix(path, "/v1/"), Details: Details{Rows: len(out.Body.Items)}})
	}, access)
}
