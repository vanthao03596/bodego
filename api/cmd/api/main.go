// Command api serves the HTTP API and runs its background jobs.
package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/apipay"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/carrier"
	"github.com/vanthao03596/bodego/api/internal/catalog"
	"github.com/vanthao03596/bodego/api/internal/config"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/dashboard"
	"github.com/vanthao03596/bodego/api/internal/design"
	"github.com/vanthao03596/bodego/api/internal/discount"
	"github.com/vanthao03596/bodego/api/internal/email"
	"github.com/vanthao03596/bodego/api/internal/ghn"
	"github.com/vanthao03596/bodego/api/internal/ghtk"
	"github.com/vanthao03596/bodego/api/internal/httpapi"
	"github.com/vanthao03596/bodego/api/internal/inventory"
	"github.com/vanthao03596/bodego/api/internal/listing"
	"github.com/vanthao03596/bodego/api/internal/media"
	"github.com/vanthao03596/bodego/api/internal/order"
	"github.com/vanthao03596/bodego/api/internal/payment"
	"github.com/vanthao03596/bodego/api/internal/postgres"
	"github.com/vanthao03596/bodego/api/internal/purchasing"
	"github.com/vanthao03596/bodego/api/internal/regional"
	"github.com/vanthao03596/bodego/api/internal/returns"
	"github.com/vanthao03596/bodego/api/internal/review"
	"github.com/vanthao03596/bodego/api/internal/secret"
	"github.com/vanthao03596/bodego/api/internal/shipping"
	"github.com/vanthao03596/bodego/api/internal/staff"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/storefront"
	"github.com/vanthao03596/bodego/api/internal/stripe"
	"github.com/vanthao03596/bodego/api/internal/tax"
	"github.com/vanthao03596/bodego/api/internal/telemetry"
)

// shutdownGrace must be shorter than the time your platform waits between
// SIGTERM and SIGKILL (30 seconds on Kubernetes). It applies twice: first to
// requests, then to jobs.
const shutdownGrace = 12 * time.Second

func main() {
	do := run
	if len(os.Args) == 2 && os.Args[1] == "health" {
		do = health
	}
	if err := do(); err != nil {
		slog.Error("exit", "err", err)
		os.Exit(1)
	}
}

// health asks the API that runs in the same container whether it's ready. Docker
// calls it, because the image has nothing else that could ask.
func health() error {
	_, port, err := net.SplitHostPort(cmp.Or(os.Getenv("ADDR"), ":8080"))
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://127.0.0.1:"+port+"/readyz", nil) //nolint:gosec // Always this container.
	if err != nil {
		return err
	}
	resp, err := http.DefaultClient.Do(req) //nolint:gosec // The same.
	if err != nil {
		return err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("not ready: %s", resp.Status)
	}
	return nil
}

func run() (err error) {
	telemetry.SetupLogs(slog.LevelInfo)
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		return fmt.Errorf("invalid settings: %w", err)
	}
	telemetry.SetupLogs(cfg.LogLevel)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	flushTraces, err := telemetry.SetupTraces(ctx)
	if err != nil {
		return err
	}
	defer func() {
		flushCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		err = errors.Join(err, flushTraces(flushCtx))
	}()

	pool, err := postgres.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	handler, jobs, err := build(ctx, cfg, pool)
	if err != nil {
		return err
	}

	ln, err := (&net.ListenConfig{}).Listen(ctx, "tcp", cfg.Addr)
	if err != nil {
		return err
	}
	// Jobs outlive the signal: they are stopped after the last request, below.
	if err := jobs.Start(context.WithoutCancel(ctx)); err != nil {
		return err
	}
	slog.Info("listening", "addr", ln.Addr().String())
	serveErr := httpapi.Serve(ctx, ln, handler, shutdownGrace)

	stopCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), shutdownGrace)
	defer cancel()
	return errors.Join(serveErr, jobs.Stop(stopCtx))
}

// The companies that can deliver parcels. Each one is a package that says all that the rest needs to know about it.
var carriers = []carrier.Company{ghn.Company(), ghtk.Company()}

// The companies that can watch the shop's bank account, in the same way.
var watchers = []payment.Watcher{apipay.Watcher()}

// build connects the features.
func build(ctx context.Context, cfg config.Config, pool *pgxpool.Pool) (http.Handler, *river.Client[pgx.Tx], error) {
	shop := &store.Store{DB: pool}
	secrets, err := secret.NewBox(cfg.SecretsKey)
	if err != nil {
		return nil, nil, fmt.Errorf("SECRETS_KEY: %w", err)
	}
	payments := payment.New(pool, shop, cfg.BaseURL, secrets, cfg.WatcherURLs, watchers...)
	if err := payments.Use(cfg.PaymentGateway, stripe.Provider(stripe.Config(cfg.Stripe), cfg.BaseURL), payment.Fake(cfg.BaseURL)); err != nil {
		return nil, nil, fmt.Errorf("PAYMENT_GATEWAY: %w", err)
	}
	deliveries := carrier.New(pool, shop, cfg.BaseURL, secrets, cfg.CarrierURLs, carriers...)
	files, err := media.Open(pool, media.Config{Store: cfg.Images.Store, Dir: cfg.Images.Dir, S3: media.S3(cfg.Images.S3)})
	if err != nil {
		return nil, nil, fmt.Errorf("IMAGES_STORE: %w", err)
	}
	if err := files.Check(ctx); err != nil { // The rest works without it, and it may come back.
		slog.ErrorContext(ctx, "images can't be stored", "store", cfg.Images.Store, "err", err)
	}

	workers := river.NewWorkers()
	river.AddWorker(workers, auth.NewCleanupWorker(pool))
	river.AddWorker(workers, catalog.NewRebuildWorker(pool))
	river.AddWorker(workers, design.NewTurnWorker(pool))
	river.AddWorker(workers, media.NewPreviewsWorker(files))
	river.AddWorker(workers, media.NewMoveWorker(files))
	river.AddWorker(workers, media.NewDeleteFilesWorker(files))
	river.AddWorker(workers, media.NewLeftPhotosWorker(files))
	river.AddWorker(workers, order.NewCleanupWorker(shop, cfg.Shop.CancelUnpaidAfter, payments.CatchUp))
	river.AddWorker(workers, payment.NewCheckWorker(payments))
	river.AddWorker(workers, payment.NewTransferWorker(payments))
	river.AddWorker(workers, carrier.NewFollowWorker(deliveries))
	river.AddWorker(workers, carrier.NewCheckWorker(deliveries))
	river.AddWorker(workers, storefront.NewCardsWorker(pool))
	queues := map[string]river.QueueConfig{
		river.QueueDefault:  {MaxWorkers: 10},
		media.PreviewsQueue: {MaxWorkers: 1}, // Unpacking a photo takes much memory.
		media.FilesQueue:    {MaxWorkers: 1},
	}
	emails := cfg.Email.Host != ""
	if emails {
		worker, err := email.NewWorker(pool, email.Config{
			Host: cfg.Email.Host, Port: cfg.Email.Port, Username: cfg.Email.Username, Password: cfg.Email.Password,
			From: cfg.Email.From, ReplyTo: cfg.Email.ReplyTo, WebURL: cfg.Shop.WebURL, PayWithin: cfg.Shop.CancelUnpaidAfter,
		})
		if err != nil {
			return nil, nil, fmt.Errorf("SMTP_HOST: %w", err)
		}
		river.AddWorker(workers, worker)
		queues[email.Queue] = river.QueueConfig{MaxWorkers: 2} // Mail servers don't like many connections.
	}
	periodic := []*river.PeriodicJob{
		every(time.Hour, auth.CleanupArgs{}),
		every(10*time.Minute, media.PreviewsArgs{}), // For images from before there were small ones, and those that the previous version took in during a release.
		every(10*time.Minute, media.MoveArgs{}),     // For images from before the settings changed.
		every(time.Hour, media.LeftPhotosArgs{}),
		every(time.Minute, order.CleanupArgs{}), // So that orders are cancelled at the time that their customers were told.
		every(time.Minute, design.TurnArgs{}),   // For what failed, or was due while the API was down. There is a job for each time.
		every(time.Minute, storefront.CardsArgs{}),
		every(time.Minute, payment.CheckArgs{}),
		every(time.Minute, payment.TransferArgs{}),
	}
	for _, c := range carriers { // Each has its own, so that nobody waits for one that is down.
		periodic = append(periodic, every(time.Minute, carrier.FollowArgs{Carrier: c.ID}), every(24*time.Hour, carrier.CheckArgs{Carrier: c.ID}))
	}
	jobs, err := river.NewClient(riverpgxv5.New(pool), &river.Config{Logger: slog.Default(), Queues: queues, Workers: workers, PeriodicJobs: periodic})
	if err != nil {
		return nil, nil, err
	}

	sessions, err := auth.New(ctx, pool, auth.Config{
		Issuer: cfg.OIDCIssuer, ClientID: cfg.OIDCClientID, ClientSecret: cfg.OIDCClientSecret,
		BaseURL: cfg.BaseURL, SessionTTL: cfg.SessionTTL, FirstAdminEmail: cfg.FirstAdminEmail,
	})
	if err != nil {
		return nil, nil, err
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if err := pool.Ping(r.Context()); err != nil {
			httpapi.WriteProblem(w, http.StatusServiceUnavailable, "database unavailable")
			return
		}
		w.WriteHeader(http.StatusOK)
	})
	api := httpapi.NewAPI(mux, "Shop admin API", "1.0.0", sessions.Components(), sessions.Middleware)
	sessions.Register(mux, api)

	if emails {
		shop.Tell = email.Tell(jobs)
	}
	dashboard.Register(api, pool)
	order.Register(api, pool, shop)
	catalog.Register(api, pool, jobs)
	media.Register(mux, api, files, jobs)
	payments.Register(mux, api)
	deliveries.Register(mux, api)
	inventory.Register(api, pool, shop)
	purchasing.Register(api, pool, shop)
	storefront.Register(api, pool, shop, payments, deliveries, media.NewPhotos(files, jobs), storefront.Config{
		WebURL: cfg.Shop.WebURL, PanelURL: cfg.BaseURL, PayWithin: cfg.Shop.CancelUnpaidAfter, Emails: emails,
	})
	customer.Register(api, pool)
	discount.Register(api, pool)
	shipping.Register(api, pool)
	tax.Register(api, pool)
	regional.Register(api, pool)
	returns.Register(api, pool)
	review.Register(api, pool)
	design.Register(api, pool, jobs, cfg.Shop.WebURL)
	staff.Register(api, pool)
	activity.Register(api, pool)
	listing.Register(api, pool)
	if err := auth.CheckAccess(api); err != nil {
		return nil, nil, err
	}

	if cfg.WebDir != "" {
		mux.Handle("GET /", httpapi.Web(cfg.WebDir))
	}
	return httpapi.Wrap(mux), jobs, nil
}

// every runs a job at the start, and then each time that interval has passed.
func every(interval time.Duration, args river.JobArgs) *river.PeriodicJob {
	return river.NewPeriodicJob(river.PeriodicInterval(interval),
		func() (river.JobArgs, *river.InsertOpts) { return args, nil },
		&river.PeriodicJobOpts{RunOnStart: true})
}
