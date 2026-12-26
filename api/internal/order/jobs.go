package order

import (
	"context"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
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

// CleanupSchedule runs the cleanup every 15 minutes.
func CleanupSchedule() *river.PeriodicJob {
	return river.NewPeriodicJob(river.PeriodicInterval(15*time.Minute),
		func() (river.JobArgs, *river.InsertOpts) { return CleanupArgs{}, nil },
		&river.PeriodicJobOpts{RunOnStart: true})
}

// cancelUnpaid cancels orders that were to be paid before shipping and weren't.
// Cash orders are paid on delivery or at the counter, so those are never late.
func cancelUnpaid(ctx context.Context, pool *pgxpool.Pool, after time.Duration) (n int, err error) {
	rows, err := pool.Query(ctx, `
		SELECT o.id FROM orders o
		WHERE o.cancelled_at IS NULL AND o.closed_at IS NULL AND o.financial_status = 'pending' AND o.created_at < now() - $1::interval
		AND EXISTS (SELECT 1 FROM payment_transaction t WHERE t.order_id = o.id AND t.kind = 'sale' AND t.status = 'pending'
		            AND t.gateway NOT IN ('cod', 'cash', 'manual', 'other'))
		AND NOT EXISTS (SELECT 1 FROM fulfillment f WHERE f.order_id = o.id)
		-- Someone may be paying right now.
		AND NOT EXISTS (SELECT 1 FROM payment_attempt a WHERE a.order_id = o.id AND a.created_at > now() - interval '1 hour')
		ORDER BY o.id LIMIT 500`, after)
	if err != nil {
		return 0, err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return 0, err
	}
	for _, id := range ids {
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			// Looks again now that it's locked: it may have been paid or shipped meanwhile.
			tag, err := tx.Exec(ctx, `SELECT 1 FROM orders WHERE id = $1 AND financial_status = 'pending' AND fulfillment_status IN ('unfulfilled', 'not_required')
				AND cancelled_at IS NULL FOR UPDATE`, id)
			if err != nil || tag.RowsAffected() == 0 {
				return err
			}
			n++
			_, err = tx.Exec(ctx, `SELECT cancel_order($1, 'unpaid')`, id)
			return err
		})
		if err != nil {
			return n, err
		}
	}
	return n, nil
}
