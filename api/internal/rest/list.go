package rest

import (
	"context"
	"fmt"
	"maps"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// ByText sorts a text column as Vietnamese does: "Áo" before "Bóp", "Đầm" after "Dép".
// The database's own order is by character code, which puts both after "Z".
func ByText(column string) string {
	return column + ` COLLATE "vi-x-icu"`
}

// Found is the condition that text, SQL that is never NULL, has the search text @q in it,
// whatever the accents and capitals. Without a search it doesn't work out search_text for
// every row, which is slow in a long list.
func Found(text string) string {
	return FoundIn(`search_text(` + text + `)`)
}

// FoundIn is Found for a text that has been through search_text already, such as the "search" columns of products.
func FoundIn(text string) string {
	// In brackets, what to search for is worked out once instead of for every row.
	return `(@q = '' OR strpos(` + text + `, (SELECT search_text(@q))) > 0)`
}

// ListQuery is the query string every list accepts. Embed it and add filters.
type ListQuery struct {
	Q        string `query:"q" maxLength:"100" doc:"Text to search for."`
	Sort     string `query:"sort" maxLength:"40"`
	Dir      string `query:"dir" enum:"asc,desc" default:"asc"`
	Page     int    `query:"page" minimum:"1" maximum:"1000000" default:"1"`
	PageSize int    `query:"pageSize" minimum:"1" maximum:"100" default:"25"`
}

// Everything asks for all rows at once, up to limit.
func (q *ListQuery) Everything(limit int) { q.Page, q.PageSize = 1, limit }

// Page is one page of a list.
type Page[T any] struct {
	Items     []T `json:"items" nullable:"false"`
	Total     int `json:"total"`
	Page      int `json:"page"`
	PageSize  int `json:"pageSize"`
	PageCount int `json:"pageCount"`
}

// List describes how to read a list.
type List struct {
	// SQL selects every matching row, with a unique "id" column. The search text is @q.
	SQL  string
	Args pgx.NamedArgs
	// Sorts maps the sort values clients may send to column names. Only these
	// strings ever reach the query. "" is the default. Wrap names in ByText.
	Sorts map[string]string
	// PageFirst finds the ids of the page before it reads the other columns, so
	// that those are worked out for these rows only, and a search reads the list
	// only once. For long lists with columns that take time. It runs SQL twice, so
	// not when SQL has to read everything before it knows a row, as with GROUP BY,
	// or when id isn't a table's own.
	PageFirst bool
}

// Find reads the page that q asks for.
func Find[T any](ctx context.Context, db DB, q ListQuery, list List) (Page[T], error) {
	page := Page[T]{Page: q.Page, PageSize: q.PageSize}
	column, ok := list.Sorts[q.Sort]
	if !ok {
		return page, Refuse(http.StatusUnprocessableEntity, msg.CantSortBy(q.Sort))
	}
	dir := "ASC"
	if q.Dir == "desc" {
		dir = "DESC"
	}
	named := pgx.NamedArgs{"q": q.Q, "limit": q.PageSize, "offset": (q.Page - 1) * q.PageSize}
	maps.Copy(named, list.Args)
	args := []any{named}
	order := fmt.Sprintf("%s %s NULLS LAST, id %s", column, dir, dir)
	sql := fmt.Sprintf("SELECT * FROM (%s) t ORDER BY %s LIMIT @limit OFFSET @offset", list.SQL, order)
	if list.PageFirst {
		sql = fmt.Sprintf(`SELECT t.* FROM (SELECT id AS page_id FROM (%[1]s) t ORDER BY %[2]s LIMIT @limit OFFSET @offset) p
			JOIN (%[1]s) t ON t.id = p.page_id ORDER BY %[2]s`, list.SQL, order)
		// After five runs of a prepared query Postgres can choose a plan without
		// looking at the values. That one works out every row again, for filters that
		// aren't even used. This mode plans each time.
		args = []any{pgx.QueryExecModeCacheDescribe, named}
	}
	var err error
	if list.PageFirst && q.Q != "" {
		// A search reads every row to count what it finds, so it finds the page on the way.
		// As text, because some ids are numbers and others UUIDs. page_total, because lists sort by a total of their own.
		var ids string
		if err := db.QueryRow(ctx, fmt.Sprintf(`SELECT coalesce(array_agg(id)::text, '{}'), coalesce(max(page_total), 0)
			FROM (SELECT id, count(*) OVER () AS page_total FROM (%s) t ORDER BY %s LIMIT @limit OFFSET @offset) p`, list.SQL, order), args...).Scan(&ids, &page.Total); err != nil {
			return page, err
		}
		if page.Total > 0 || q.Page == 1 { // Past the end, only the count below knows the total.
			page.PageCount = (page.Total + q.PageSize - 1) / q.PageSize
			named["ids"] = ids
			page.Items, err = Rows[T](ctx, db, fmt.Sprintf("SELECT * FROM (%s) t WHERE id = ANY (@ids) ORDER BY %s", list.SQL, order), args...)
			return page, err
		}
	}

	if err := db.QueryRow(ctx, "SELECT count(*) FROM ("+list.SQL+") t", args...).Scan(&page.Total); err != nil {
		return page, err
	}
	page.PageCount = (page.Total + q.PageSize - 1) / q.PageSize
	page.Items, err = Rows[T](ctx, db, sql, args...)
	return page, err
}
