package rest_test

import (
	"fmt"
	"math/rand/v2"
	"reflect"
	"testing"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/postgres/pgtest"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

type thing struct {
	ID    int64
	Name  *string
	Count *int64
	Twice *int64
}

// PageFirst gives the same pages as a list without it, also between equal rows
// and rows without a value, with every page size and past the end.
func TestPageFirst(t *testing.T) {
	t.Parallel()
	pool := pgtest.New(t)
	// One connection, which remembers what it knows of each query.
	conn, err := pool.Acquire(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()
	exec := func(sql string) {
		t.Helper()
		if _, err := pool.Exec(t.Context(), sql); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE TABLE thing (id bigint PRIMARY KEY, name text, count int);
		INSERT INTO thing SELECT i * 7 % 101, (ARRAY['Áo', 'Đầm', 'ao', 'Zip', ''])[i % 7 + 1], nullif(i % 5, 0) FROM generate_series(1, 100) i`)
	list := rest.List{
		SQL: `SELECT id, name, count, (SELECT 2 * o.count FROM thing o WHERE o.id = t.id) AS twice FROM thing t
			WHERE strpos(coalesce(name, ''), @q) > 0 AND (@min = 0 OR count >= @min)`,
		Sorts: map[string]string{"": "id", "name": rest.ByText("name"), "count": "count", "twice": "twice"},
	}
	random := rand.New(rand.NewPCG(1, 2))
	compare := func(times int) {
		t.Helper()
		for range times {
			q := rest.ListQuery{
				Q: []string{"", "", "o", "none"}[random.IntN(4)], Sort: []string{"", "name", "count", "twice"}[random.IntN(4)],
				Dir: []string{"asc", "desc"}[random.IntN(2)], PageSize: 1 + random.IntN(40),
			}
			q.Page = 1 + random.IntN(100/q.PageSize+2)
			list.Args = pgx.NamedArgs{"min": random.IntN(6)}
			plain, first := list, list
			plain.PageFirst, first.PageFirst = false, true
			want, err := rest.Find[thing](t.Context(), pool, q, plain)
			if err != nil {
				t.Fatal(err)
			}
			got, err := rest.Find[thing](t.Context(), conn, q, first)
			if err != nil {
				t.Fatalf("%+v: %v", q, err)
			}
			if !reflect.DeepEqual(got, want) {
				t.Errorf("%+v, min %v: got %v, want %v", q, list.Args["min"], ids(got), ids(want))
			}
		}
	}
	compare(300)

	// A release changes the tables while the old version still runs. What the
	// connection remembers must not break a list that works on the new tables.
	for _, change := range []string{
		`ALTER TABLE thing ADD COLUMN more int NOT NULL DEFAULT 1`,
		`ALTER TABLE thing ALTER COLUMN count TYPE bigint`,
		`ALTER TABLE thing ALTER COLUMN name TYPE varchar(20)`,
		`ALTER TABLE thing DROP COLUMN more`,
	} {
		exec(change)
		pool.Reset() // Only for the plain list: its prepared queries fail once after a change.
		compare(50)
	}
}

// The ids of images aren't numbers.
func TestPageFirstWithUUIDs(t *testing.T) {
	t.Parallel()
	pool := pgtest.New(t)
	type photo struct {
		ID   uuid.UUID
		Name string
	}
	list := rest.List{
		SQL:   `SELECT id, name FROM photo WHERE ` + rest.Found(`name`),
		Sorts: map[string]string{"": "name"}, PageFirst: true,
	}
	if _, err := pool.Exec(t.Context(), `CREATE TABLE photo (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text);
		INSERT INTO photo (name) SELECT 'Áo ' || i FROM generate_series(1, 5) i`); err != nil {
		t.Fatal(err)
	}
	page, err := rest.Find[photo](t.Context(), pool, rest.ListQuery{Q: "ao", Page: 2, PageSize: 2}, list)
	if err != nil || page.Total != 5 || page.PageCount != 3 || len(page.Items) != 2 || page.Items[0].Name != "Áo 3" {
		t.Errorf("got %+v, %v", page, err)
	}
}

func ids(page rest.Page[thing]) string {
	list := make([]int64, len(page.Items))
	for i, item := range page.Items {
		list[i] = item.ID
	}
	return fmt.Sprint(page.Total, list)
}
