// Package pgtest gives each test its own migrated Postgres database.
package pgtest

import (
	"context"
	"crypto/sha256"
	"fmt"
	"io/fs"
	"os"
	"strings"
	"sync"
	"testing"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"
	"github.com/vanthao03596/tanstack-admin/api/db"
	"github.com/vanthao03596/tanstack-admin/api/internal/postgres"
)

// New creates a database on the server at TEST_DATABASE_URL and drops it when
// the test ends. Without that variable the test is skipped, except in CI, where
// a silent skip would hide a broken setup.
func New(t testing.TB) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		if os.Getenv("CI") != "" {
			t.Fatal("TEST_DATABASE_URL must be set in CI")
		}
		t.Skip("TEST_DATABASE_URL is not set; run `make test`")
	}
	template, err := migrated(url)
	if err != nil {
		t.Fatalf("migrate the template database: %v", err)
	}
	ctx := context.Background()
	admin, err := pgx.Connect(ctx, url)
	if err != nil {
		t.Fatalf("connect to test server: %v", err)
	}
	name := "test_" + strings.ReplaceAll(uuid.New().String(), "-", "")
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+name+" TEMPLATE "+template); err != nil {
		t.Fatalf("create test database: %v", err)
	}
	pool, err := open(ctx, url, name)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		if _, err := admin.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)"); err != nil {
			t.Errorf("drop test database: %v", err)
		}
		_ = admin.Close(ctx)
	})
	return pool
}

func open(ctx context.Context, url, database string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, err
	}
	cfg.ConnConfig.Database = database
	// Nobody misses a test database after a crash, so don't wait for the disk.
	cfg.ConnConfig.RuntimeParams["synchronous_commit"] = "off"
	return pgxpool.NewWithConfig(ctx, cfg)
}

var (
	once     sync.Once
	template string
	errOnce  error
)

// migrated returns the name of a database to copy, which is much faster than
// running every migration for every test. All packages share it, and later runs
// do too: its name changes with the migrations.
func migrated(url string) (string, error) {
	once.Do(func() { template, errOnce = migrate(context.Background(), url) })
	return template, errOnce
}

func migrate(ctx context.Context, url string) (string, error) {
	hash := sha256.New()
	files, err := fs.Glob(db.Migrations, "migrations/*.sql")
	if err != nil {
		return "", err
	}
	for _, file := range files {
		sql, err := db.Migrations.ReadFile(file)
		if err != nil {
			return "", err
		}
		_, _ = fmt.Fprintf(hash, "%s\n%s\n", file, sql)
	}
	jobs, err := rivermigrate.New(riverpgxv5.New(nil), nil)
	if err != nil {
		return "", err
	}
	for _, version := range jobs.AllVersions() {
		_, _ = fmt.Fprintln(hash, version.SQLUp)
	}
	name := fmt.Sprintf("test_template_%x", hash.Sum(nil)[:8])

	admin, err := pgx.Connect(ctx, url)
	if err != nil {
		return "", err
	}
	defer func() { _ = admin.Close(ctx) }() // Also releases the lock.
	// Each package is its own process: the first one makes it, the others wait.
	if _, err := admin.Exec(ctx, "SELECT pg_advisory_lock(hashtext($1))", name); err != nil {
		return "", err
	}
	var exists bool
	if err := admin.QueryRow(ctx, "SELECT EXISTS (SELECT FROM pg_database WHERE datname = $1)", name).Scan(&exists); err != nil || exists {
		return name, err
	}
	// It gets its name when it's complete, in case this is interrupted.
	draft := name + "_draft"
	if _, err := admin.Exec(ctx, "DROP DATABASE IF EXISTS "+draft+" WITH (FORCE)"); err != nil {
		return "", err
	}
	if _, err := admin.Exec(ctx, "CREATE DATABASE "+draft); err != nil {
		return "", err
	}
	pool, err := open(ctx, url, draft)
	if err != nil {
		return "", err
	}
	err = postgres.Migrate(ctx, pool)
	pool.Close()
	if err != nil {
		return "", err
	}
	_, err = admin.Exec(ctx, "ALTER DATABASE "+draft+" RENAME TO "+name)
	return name, err
}
