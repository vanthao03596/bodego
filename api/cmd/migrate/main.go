// Command migrate updates the database schema. Run it before starting a new
// version of the API.
package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/vanthao03596/tanstack-admin/api/internal/postgres"
	"github.com/vanthao03596/tanstack-admin/api/internal/telemetry"
)

func main() {
	telemetry.SetupLogs(os.Stdout, slog.LevelInfo)
	if err := run(); err != nil {
		slog.Error("migration failed", "err", err)
		os.Exit(1)
	}
	slog.Info("database is up to date")
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	pool, err := postgres.Open(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer pool.Close()
	return postgres.Migrate(ctx, pool)
}
