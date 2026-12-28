package order

import (
	"context"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/store"
)

// cartLifetime is how long a cart or a draft may stay untouched.
const cartLifetime = 90 * 24 * time.Hour

// CleanupArgs is the job that closes what customers left behind.
type CleanupArgs struct{}

// Kind names the job in the queue.
func (CleanupArgs) Kind() string { return "order_cleanup" }

// CleanupWorker runs CleanupArgs jobs.
type CleanupWorker struct {
	river.WorkerDefaults[CleanupArgs]
	pool        *pgxpool.Pool
	cancelAfter time.Duration
}

// NewCleanupWorker returns a worker that uses pool. Orders that should have been
// paid in advance are cancelled after cancelAfter; 0 leaves them alone.
func NewCleanupWorker(pool *pgxpool.Pool, cancelAfter time.Duration) *CleanupWorker {
	return &CleanupWorker{pool: pool, cancelAfter: cancelAfter}
}

// Work closes old carts and cancels unpaid orders, which puts their products back in stock.
func (w *CleanupWorker) Work(ctx context.Context, _ *river.Job[CleanupArgs]) error {
	if _, err := w.pool.Exec(ctx, `UPDATE cart SET status = 'expired' WHERE status = 'active' AND updated_at < now() - $1::interval`, cartLifetime); err != nil {
		return err
	}
	if w.cancelAfter <= 0 {
		return nil
	}
	n, err := cancelUnpaid(ctx, w.pool, w.cancelAfter)
	if n > 0 {
		slog.InfoContext(ctx, "cancelled unpaid orders", "count", n)
	}
	return err
}

// CleanupSchedule runs the cleanup every minute, so that orders are cancelled at the
// time that their customers were told.
func CleanupSchedule() *river.PeriodicJob {
	return river.NewPeriodicJob(river.PeriodicInterval(time.Minute),
		func() (river.JobArgs, *river.InsertOpts) { return CleanupArgs{}, nil },
		&river.PeriodicJobOpts{RunOnStart: true})
}

// cancelUnpaid cancels orders that were to be paid before shipping and weren't. One that can't be
// cancelled is logged and left for the next run: it isn't an error, because River would retry this
// job for weeks, next to the new one of every minute.
func cancelUnpaid(ctx context.Context, pool *pgxpool.Pool, after time.Duration) (n int, err error) {
	rows, err := pool.Query(ctx, `
		SELECT o.id FROM orders o
		WHERE o.created_at < now() - $1::interval AND `+store.AwaitsPayment+`
		-- Someone may be paying right now, or have paid without the shop knowing. The job payment_check finds out within an hour or so.
		AND NOT EXISTS (SELECT 1 FROM payment_attempt a WHERE a.order_id = o.id AND a.state IN ('open', 'processing'))
		ORDER BY o.id LIMIT 500`, after)
	if err != nil {
		return 0, err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return 0, err
	}
	for _, id := range ids {
		cancelled := false
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			// Looks again now that it's locked: it may have been paid or shipped meanwhile.
			tag, err := tx.Exec(ctx, `SELECT 1 FROM orders WHERE id = $1 AND financial_status = 'pending' AND fulfillment_status IN ('unfulfilled', 'not_required')
				AND cancelled_at IS NULL FOR UPDATE`, id)
			if err != nil || tag.RowsAffected() == 0 {
				return err
			}
			cancelled = true
			_, err = tx.Exec(ctx, `SELECT cancel_order($1, 'unpaid')`, id)
			return err
		})
		if err != nil {
			// Without a database, or out of time, the other orders would fail too.
			if pingErr := pool.Ping(ctx); pingErr != nil {
				return n, err
			}
			slog.ErrorContext(ctx, "unpaid order not cancelled", "order", id, "err", err)
		} else if cancelled {
			n++
		}
	}
	return n, nil
}
