package order

import (
	"context"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/rest"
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
	catchUp     func(context.Context) error
}

// NewCleanupWorker returns a worker that uses pool. Orders that should have been
// paid in advance are cancelled after cancelAfter; 0 leaves them alone. Before that
// catchUp records the money that arrived for them.
func NewCleanupWorker(pool *pgxpool.Pool, cancelAfter time.Duration, catchUp func(context.Context) error) *CleanupWorker {
	return &CleanupWorker{pool: pool, cancelAfter: cancelAfter, catchUp: catchUp}
}

// Work closes old carts and cancels unpaid orders, which puts their products back in stock.
func (w *CleanupWorker) Work(ctx context.Context, _ *river.Job[CleanupArgs]) error {
	if _, err := w.pool.Exec(ctx, `UPDATE cart SET status = 'expired' WHERE status = 'active' AND updated_at < now() - $1::interval`, cartLifetime); err != nil {
		return err
	}
	if w.cancelAfter <= 0 {
		return nil
	}
	n, err := w.cancelUnpaid(ctx)
	if n > 0 {
		slog.InfoContext(ctx, "cancelled unpaid orders", "count", n)
	}
	return err
}

// maxWait is how much longer an order can keep its products, while nobody can say whether its money arrived.
const maxWait = 24 * time.Hour

// noOpenPage leaves an order "o" alone while someone may be paying right now, or have paid without the shop knowing.
// The job payment_check finds out within an hour or so.
const noOpenPage = `NOT EXISTS (SELECT 1 FROM payment_attempt a WHERE a.order_id = o.id AND a.state IN ('open', 'processing'))`

// cancelUnpaid cancels orders that were to be paid before shipping and weren't. One that can't be
// cancelled is logged and left for the next run: it isn't an error, because River would retry this
// job for weeks, next to the new one of every minute.
func (w *CleanupWorker) cancelUnpaid(ctx context.Context) (n int, err error) {
	pool := w.pool
	orders, err := rest.Rows[struct {
		ID       int64
		Transfer bool // The customer was going to pay by bank transfer.
		Late     bool
	}](ctx, pool, `
		SELECT o.id, EXISTS (SELECT 1 FROM payment_transaction t WHERE t.order_id = o.id AND t.status = 'pending' AND t.gateway = 'bank_transfer') AS transfer,
		       o.created_at < now() - $1::interval - $2::interval AS late
		FROM orders o
		WHERE o.created_at < now() - $1::interval AND `+store.AwaitsPayment+`
		AND `+noOpenPage+`
		ORDER BY o.id LIMIT 500`, w.cancelAfter, maxWait)
	if err != nil {
		return 0, err
	}
	var unknown error
	if len(orders) > 0 {
		unknown = w.catchUp(ctx)
	}
	for _, o := range orders {
		if unknown != nil && o.Transfer && !o.Late {
			continue
		}
		cancelled := false
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			// payment.Start holds this lock while it opens a page to pay on. The next run sees the page.
			var free bool
			if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock(hashtextextended('payment', $1))`, o.ID).Scan(&free); err != nil || !free {
				return err
			}
			// Looks again now that it's locked: it may have been paid or shipped meanwhile, or have such a page. If just that amount arrived
			// without the order's number, staff get a day to say what it's for.
			tag, err := tx.Exec(ctx, `SELECT 1 FROM orders o WHERE id = $1 AND financial_status = 'pending' AND fulfillment_status IN ('unfulfilled', 'not_required')
				AND cancelled_at IS NULL AND `+noOpenPage+` AND ($2 OR NOT EXISTS (SELECT 1 FROM bank_transfer t JOIN order_balance b ON b.balance = -t.amount
					WHERE b.order_id = o.id AND t.created_at >= o.created_at AND t.transaction_id IS NULL AND NOT t.ignored)) FOR UPDATE`, o.ID, o.Late || !o.Transfer)
			if err != nil || tag.RowsAffected() == 0 {
				return err
			}
			cancelled = true
			_, err = tx.Exec(ctx, `SELECT cancel_order($1, 'unpaid')`, o.ID)
			return err
		})
		if err != nil {
			// Without a database, or out of time, the other orders would fail too.
			if pingErr := pool.Ping(ctx); pingErr != nil {
				return n, err
			}
			slog.ErrorContext(ctx, "unpaid order not cancelled", "order", o.ID, "err", err)
		} else if cancelled {
			n++
		}
	}
	return n, nil
}
