// Command demo fills an empty database with example data. It refuses to touch
// one that is in use.
package main

import (
	"context"
	"log/slog"
	"os"
	"os/signal"
	"syscall"

	"github.com/vanthao03596/tanstack-admin/api/internal/config"
	"github.com/vanthao03596/tanstack-admin/api/internal/demo"
	"github.com/vanthao03596/tanstack-admin/api/internal/postgres"
	"github.com/vanthao03596/tanstack-admin/api/internal/store"
	"github.com/vanthao03596/tanstack-admin/api/internal/telemetry"
)

func main() {
	telemetry.SetupLogs(os.Stdout, slog.LevelInfo)
	if err := run(); err != nil {
		slog.Error("demo data failed", "err", err)
		os.Exit(1)
	}
	slog.Info("demo data added")
}

func run() error {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return err
	}
	pool, err := postgres.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	return demo.Fill(ctx, pool, &store.Store{DB: pool, TaxRateBps: cfg.Shop.TaxRateBps, TaxIncluded: cfg.Shop.TaxIncluded}, cfg.Shop.Currency)
}
