package payment

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// CheckArgs is the job that asks the gateway about payments it should have reported by now. So each one comes to
// an end, even if a report got lost.
type CheckArgs struct{}

// Kind names the job in the queue.
func (CheckArgs) Kind() string { return "payment_check" }

// CheckWorker runs CheckArgs jobs.
type CheckWorker struct {
	river.WorkerDefaults[CheckArgs]
	service *Service
}

// NewCheckWorker returns a worker for the payments of s.
func NewCheckWorker(s *Service) *CheckWorker { return &CheckWorker{service: s} }

// CheckSchedule runs the check every minute.
func CheckSchedule() *river.PeriodicJob {
	return river.NewPeriodicJob(river.PeriodicInterval(time.Minute),
		func() (river.JobArgs, *river.InsertOpts) { return CheckArgs{}, nil },
		&river.PeriodicJobOpts{RunOnStart: true})
}

// Work asks about each payment that is due. What can't be found out now is asked again later.
func (w *CheckWorker) Work(ctx context.Context, _ *river.Job[CheckArgs]) error {
	s := w.service
	late, err := takeLate(ctx, s.pool)
	if err != nil {
		return err
	}
	for _, a := range late {
		if err := s.check(ctx, a); err != nil {
			slog.ErrorContext(ctx, "payment not checked", "order", a.OrderID, "gateway", a.Gateway, "err", err)
		}
	}
	return nil
}

func takeLate(ctx context.Context, pool *pgxpool.Pool) ([]attempt, error) {
	return rest.Rows[attempt](ctx, pool, `
		UPDATE payment_attempt SET check_at = now() + CASE state WHEN 'open' THEN interval '10 minutes' ELSE interval '1 hour' END
		WHERE reference IN (SELECT reference FROM payment_attempt WHERE state IN ('open', 'processing') AND check_at < now() ORDER BY check_at LIMIT 20)
		RETURNING reference, order_id, gateway, amount, state, page_id, page_url, return_url, check_at`)
}

func (s *Service) check(ctx context.Context, a attempt) error {
	if s.gateway == nil || a.Gateway != s.gateway.Name() || a.PageID == nil { // The shop has changed to another one.
		return s.finish(ctx, a.Reference, Closed, "")
	}
	res, err := s.gateway.Look(ctx, *a.PageID)
	var refused *Refused
	if errors.As(err, &refused) { // Such as a page from before the shop took another account.
		slog.WarnContext(ctx, "the gateway doesn't know this payment", "order", a.OrderID, "gateway", a.Gateway, "err", err)
		return s.finish(ctx, a.Reference, Closed, "")
	}
	if err != nil {
		return err
	}
	_, err = s.Settle(ctx, res)
	return err
}
