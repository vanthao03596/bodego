package ghn

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
)

// reportPath is where GHN says that something about a parcel changed.
const reportPath = "/carriers/ghn"

// report only has the shop ask GHN soon: the reports aren't signed, so anyone could send one.
func (s *Service) report(w http.ResponseWriter, r *http.Request) {
	var body struct{ OrderCode string }
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20)).Decode(&body); err != nil {
		http.Error(w, "not a report", http.StatusBadRequest)
		return
	}
	// GHN also reports parcels that were entered on its own page. Those are fine too.
	if err := s.recheck(r.Context(), body.OrderCode); err != nil {
		http.Error(w, "try again later", http.StatusInternalServerError)
	}
}

func (s *Service) recheck(ctx context.Context, code string) error {
	_, err := s.pool.Exec(ctx, `UPDATE ghn_waybill SET check_at = now() WHERE code = $1 AND check_at IS NOT NULL`, code)
	if err != nil {
		slog.ErrorContext(ctx, "GHN's report", "code", code, "err", err)
	}
	return err
}

// FollowArgs is the job that asks GHN what became of the parcels.
type FollowArgs struct{}

// Kind names the job in the queue.
func (FollowArgs) Kind() string { return "ghn_follow" }

// FollowWorker runs FollowArgs jobs.
type FollowWorker struct {
	river.WorkerDefaults[FollowArgs]
	service *Service
}

// NewFollowWorker returns a worker for the parcels of s.
func NewFollowWorker(s *Service) *FollowWorker { return &FollowWorker{service: s} }

// Work asks about each parcel that is due. What can't be found out now is asked again later.
func (w *FollowWorker) Work(ctx context.Context, _ *river.Job[FollowArgs]) error {
	s := w.service
	c, test, err := s.connected(ctx)
	if errors.Is(err, errNotConnected) {
		return nil
	}
	if err != nil {
		return err
	}
	due, err := rest.Rows[waybill](ctx, s.pool, `
		WITH due AS (UPDATE ghn_waybill SET check_at = now() + interval '5 minutes'
		  WHERE code IN (SELECT code FROM ghn_waybill WHERE check_at <= now() AND test = $1 ORDER BY check_at LIMIT 60) RETURNING code)
		SELECT `+waybillColumns+` WHERE w.code IN (SELECT code FROM due)`, test)
	if err != nil {
		return err
	}
	for _, waybill := range due {
		err := s.follow(ctx, c, waybill)
		if wrongToken(err) {
			_, err = s.checked(ctx, err)
			return err
		}
		var no *refused
		if errors.As(err, &no) { // It's in another account, which the shop had before. It may come back to that one.
			_, err = s.pool.Exec(ctx, `UPDATE ghn_waybill SET check_at = now() + interval '1 day' WHERE code = $1`, waybill.Code)
			slog.WarnContext(ctx, "GHN says nothing about a parcel", "code", waybill.Code, "reason", no)
		}
		if err != nil {
			slog.ErrorContext(ctx, "parcel not checked at GHN", "code", waybill.Code, "err", err)
		}
	}
	return nil
}

// CheckArgs is the job that takes over GHN's list of wards, which changes now and then.
type CheckArgs struct{}

// Kind names the job in the queue.
func (CheckArgs) Kind() string { return "ghn_check" }

// CheckWorker runs CheckArgs jobs.
type CheckWorker struct {
	river.WorkerDefaults[CheckArgs]
	service *Service
}

// NewCheckWorker returns a worker for the connection of s.
func NewCheckWorker(s *Service) *CheckWorker { return &CheckWorker{service: s} }

// Work does what the button on the settings page does.
func (w *CheckWorker) Work(ctx context.Context, _ *river.Job[CheckArgs]) error {
	problem, err := w.service.check(ctx)
	if problem == "failed" {
		return errors.New("GHN's list of wards couldn't be read") // The queue tries again soon.
	}
	return err
}

// final are GHN's statuses that nothing comes after.
var final = map[string]bool{"delivered": true, "returned": true, "lost": true, "damage": true, "scrap": true}

// delivery says what a status of GHN means for a parcel here: https://developer.ghn.vn/en/docs/master-data/order-status.
// Empty means that something is wrong with it, and staff have to find out what.
func delivery(status string) string {
	switch status {
	case "delivered":
		return "delivered"
	case "return", "return_transporting", "return_sorting", "returning", "return_fail", "returned":
		return "refused"
	case "exception", "lost", "damage", "scrap":
		return ""
	}
	return "in_transit"
}

// follow asks GHN about a parcel, and has the order say the same.
func (s *Service) follow(ctx context.Context, c *client, w waybill) error {
	now, err := c.detail(ctx, w.ShopID, w.Code)
	if err != nil {
		return err
	}
	if now.Status == "cancel" {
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
		_, err := tx.Exec(ctx, `UPDATE ghn_waybill SET status = $2, expected_at = coalesce($3, expected_at), check_at = CASE WHEN $4 THEN NULL ELSE now() + interval '30 minutes' END WHERE code = $1`,
			w.Code, w.Status, now.Expected.Time, final[w.Status])
		return err
	})
}
