package carrier

import (
	"context"
	"errors"
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
)

// reportPath is where a carrier says that something about a parcel changed.
func (c Company) reportPath() string { return "/carriers/" + c.ID }

// report only has the shop ask the carrier soon: the reports aren't signed, so anyone could send one.
func (s *Service) report(c Company) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 1<<20)
		code, err := c.Reported(r)
		if err != nil {
			http.Error(w, "not a report", http.StatusBadRequest)
			return
		}
		// Carriers also report parcels that were entered on their own pages. Those are fine too.
		if err := s.recheck(r.Context(), code); err != nil {
			http.Error(w, "try again later", http.StatusInternalServerError)
		}
	}
}

func (s *Service) recheck(ctx context.Context, code string) error {
	_, err := s.pool.Exec(ctx, `UPDATE waybill SET check_at = now() WHERE code = $1 AND check_at IS NOT NULL`, code)
	if err != nil {
		slog.ErrorContext(ctx, "report of a carrier", "code", code, "err", err)
	}
	return err
}

// FollowArgs is the job that asks a carrier what became of the parcels.
type FollowArgs struct {
	Carrier string `json:"carrier"`
}

// Kind names the job in the queue.
func (FollowArgs) Kind() string { return "waybill_follow" }

// FollowWorker runs FollowArgs jobs.
type FollowWorker struct {
	river.WorkerDefaults[FollowArgs]
	service *Service
}

// NewFollowWorker returns a worker for the parcels of s.
func NewFollowWorker(s *Service) *FollowWorker { return &FollowWorker{service: s} }

// Work asks about each parcel that is due. What can't be found out now is asked again later.
func (w *FollowWorker) Work(ctx context.Context, job *river.Job[FollowArgs]) error {
	s := w.service
	c, err := s.company(job.Args.Carrier)
	if err != nil {
		return river.JobCancel(err) // Queued by a version that had this carrier.
	}
	account, test, err := s.connected(ctx, c)
	if errors.Is(err, errNotConnected) {
		return nil
	}
	if err != nil {
		return err
	}
	due, err := rest.Rows[waybill](ctx, s.pool, `
		WITH due AS (UPDATE waybill SET check_at = now() + interval '5 minutes'
		  WHERE code IN (SELECT code FROM waybill WHERE check_at <= now() AND carrier = $1 AND test = $2 ORDER BY check_at LIMIT 60) RETURNING code)
		SELECT `+waybillColumns+` WHERE w.code IN (SELECT code FROM due)`, c.ID, test)
	if err != nil {
		return err
	}
	for _, waybill := range due {
		err := s.follow(ctx, account, waybill)
		if errors.Is(err, ErrWrongToken) {
			_, err = s.checked(ctx, c, err)
			return err
		}
		var no *Refused
		if errors.As(err, &no) { // It's in another account, which the shop had before. It may come back to that one.
			_, err = s.pool.Exec(ctx, `UPDATE waybill SET check_at = now() + interval '1 day' WHERE code = $1`, waybill.Code)
			slog.WarnContext(ctx, "a carrier says nothing about a parcel", "code", waybill.Code, "reason", no)
		}
		if err != nil {
			slog.ErrorContext(ctx, "parcel not checked at its carrier", "code", waybill.Code, "err", err)
		}
	}
	return nil
}

// CheckArgs is the job that takes over a carrier's list of wards, which changes now and then.
type CheckArgs struct {
	Carrier string `json:"carrier"`
}

// Kind names the job in the queue.
func (CheckArgs) Kind() string { return "carrier_check" }

// CheckWorker runs CheckArgs jobs.
type CheckWorker struct {
	river.WorkerDefaults[CheckArgs]
	service *Service
}

// NewCheckWorker returns a worker for the connections of s.
func NewCheckWorker(s *Service) *CheckWorker { return &CheckWorker{service: s} }

// Work does what the button on the settings page does.
func (w *CheckWorker) Work(ctx context.Context, job *river.Job[CheckArgs]) error {
	c, err := w.service.company(job.Args.Carrier)
	if err != nil {
		return river.JobCancel(err) // The same.
	}
	problem, err := w.service.check(ctx, c)
	if problem == "failed" {
		return errors.New("the connection to the carrier couldn't be checked") // The queue tries again soon.
	}
	return err
}

// follow asks a carrier about its parcel, and has the order say the same.
func (s *Service) follow(ctx context.Context, account Account, w waybill) error {
	now, err := account.Follow(ctx, w.PlaceID, w.Code)
	if err != nil {
		return err
	}
	if now.Status == Cancelled {
		return s.cancelled(ctx, w, 0)
	}
	before := w.Status
	w.Status = now.Status
	// Only when it means something else than before, so that what staff said about the parcel in the meantime stays.
	if d := delivery(w.Status); d != "" && d != delivery(before) {
		err := s.shop.SetDelivery(ctx, w.FulfillmentID, d, 0)
		var no *store.OrderError
		if errors.As(err, &no) { // Such as a parcel that was received already.
			slog.WarnContext(ctx, "the order stays as it is", "parcel", w.Code, "status", w.Status, "err", err)
		} else if err != nil {
			return err
		}
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if delivery(w.Status) == "" && w.Status != before {
			if err := event(ctx, tx, w, "order_waybill_problem", 0); err != nil {
				return err
			}
		}
		_, err := tx.Exec(ctx, `UPDATE waybill SET status = $2, expected_at = coalesce($3, expected_at), cod = coalesce($5, cod), check_at = CASE WHEN $4 THEN NULL ELSE now() + interval '30 minutes' END WHERE code = $1`,
			w.Code, w.Status, now.ExpectedAt, final[w.Status], now.COD)
		return err
	})
}
