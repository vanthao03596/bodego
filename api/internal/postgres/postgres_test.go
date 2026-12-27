package postgres_test

import (
	"testing"

	"github.com/vanthao03596/tanstack-admin/api/internal/postgres"
	"github.com/vanthao03596/tanstack-admin/api/internal/postgres/pgtest"
)

// The other tests copy a database that an earlier run may have migrated, so only
// this one always runs Migrate: on an empty database, and on one that is up to date.
func TestMigrate(t *testing.T) {
	pool := pgtest.New(t)
	if _, err := pool.Exec(t.Context(), "DROP SCHEMA public CASCADE; CREATE SCHEMA public"); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := postgres.Migrate(t.Context(), pool); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(t.Context(), "SELECT FROM orders, river_job"); err != nil {
			t.Fatal(err)
		}
	}
}
