package design

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"reflect"
	"time"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Schedule is when customers see another version, and for how long.
type Schedule struct {
	StartsAt time.Time  `json:"startsAt"`
	EndsAt   *time.Time `json:"endsAt" doc:"Null: the version stays. Otherwise customers see again then what they saw before."`
	Running  bool       `json:"running" doc:"It has started. What waits is what customers see again afterwards."`
	Hides    bool       `json:"hides" doc:"Nothing waits: the page is hidden again afterwards."`
	SavedAt  time.Time  `json:"savedAt"`
	SavedBy  string     `json:"savedBy"`
}

const scheduleJSON = `json_build_object('startsAt', s.starts_at, 'endsAt', s.ends_at, 'running', s.running, 'hides', s.look IS NULL, 'savedAt', s.saved_at, 'savedBy', s.saved_by)`

// Plan is when to start and to end. A change can leave out what stays the same.
type Plan struct {
	StartsAt rest.Field[time.Time] `json:"startsAt,omitzero" doc:"Null: at once. It can't be changed once it's running."`
	EndsAt   rest.Field[time.Time] `json:"endsAt,omitzero" doc:"Null: the version stays."`
	Running  bool                  `json:"running,omitempty" doc:"Whether it was running when it was opened. If that has changed since, nothing is saved and the answer is a 409."`
}

// PlannedLook is what the website looks like then. Exported, for Huma to look into it.
type PlannedLook struct {
	Fields
	Plan
}

// PlannedPage is what a page is like then. Exported, for Huma to look into it.
type PlannedPage struct {
	PageFields
	Plan
}

// onto changes the times of a schedule.
func (p Plan) onto(s *Schedule) error {
	now := time.Now()
	if p.StartsAt.Sent && !s.Running {
		s.StartsAt = now
		if at := p.StartsAt; !at.Null {
			if s.StartsAt = at.Value; !at.Value.After(now) {
				return rest.Invalid("startsAt", msg.ChooseLaterTime())
			}
		}
	}
	if p.EndsAt.Sent {
		if s.EndsAt = nil; !p.EndsAt.Null {
			s.EndsAt = &p.EndsAt.Value
		}
	}
	if s.EndsAt != nil && (p.EndsAt.Sent || p.StartsAt.Sent) {
		if !s.EndsAt.After(now) {
			return rest.Invalid("endsAt", msg.ChooseLaterTime())
		}
		if !s.EndsAt.After(s.StartsAt) {
			return rest.Invalid("endsAt", msg.ItHasToEndAfterItStarts())
		}
	}
	// JSON has no years of five digits, and nobody means any of the ones before.
	for _, x := range []struct {
		field string
		at    *time.Time
	}{{"startsAt", &s.StartsAt}, {"endsAt", s.EndsAt}} {
		if x.at != nil && x.at.Year() > 2100 {
			return rest.Invalid(x.field, msg.CheckYear())
		}
	}
	return nil
}

func (d document[T]) lock(ctx context.Context, tx pgx.Tx, id int64) error {
	return tx.QueryRow(ctx, `SELECT id FROM `+d.table+` WHERE id = $1 FOR UPDATE`, id).Scan(new(int64))
}

// visible is whether customers can open it. Everyone who asks is about to change it.
func (d document[T]) visible(ctx context.Context, tx pgx.Tx, id int64) (visible bool, err error) {
	if !d.page {
		return true, d.lock(ctx, tx, id)
	}
	return visible, tx.QueryRow(ctx, `SELECT visible FROM website_page WHERE id = $1 FOR UPDATE`, id).Scan(&visible)
}

// show publishes what staff have been working on, together with their draft.
func (d document[T]) show(ctx context.Context, tx pgx.Tx, id int64, next T) error {
	if err := d.check(ctx, tx, id, &next); err != nil {
		return err
	}
	visible, err := d.visible(ctx, tx, id)
	if err != nil {
		return err
	}
	before, after, err := d.publish(ctx, tx, id, next)
	if err != nil {
		return err
	}
	if err := d.dropDraft(ctx, tx, id); err != nil {
		return err
	}
	return activity.Changed(ctx, tx, d.subject, id, d.logged(before, state{Visible: visible}), d.logged(after, state{Visible: true}))
}

// schedule is nil when nothing is scheduled.
func (d document[T]) schedule(ctx context.Context, db rest.DB, id int64) (s *Schedule, err error) {
	err = db.QueryRow(ctx, `SELECT (SELECT `+scheduleJSON+` FROM website_schedule s WHERE page_id IS NOT DISTINCT FROM $1)`, d.pageID(id)).Scan(&s)
	return s, err
}

// waiting is the version that customers see next.
func (d document[T]) waiting(ctx context.Context, db rest.DB, id int64) (out T, err error) {
	if err := db.QueryRow(ctx, `SELECT look FROM website_schedule WHERE page_id IS NOT DISTINCT FROM $1 AND look IS NOT NULL`, d.pageID(id)).Scan(&out); err != nil {
		return out, err
	}
	return out, renew(ctx, db, d.parts(&out))
}

// wait keeps a version until it's time. Without one, the page is hidden then.
func (d document[T]) wait(ctx context.Context, tx pgx.Tx, id int64, next *T, s Schedule) error {
	images := []uuid.UUID{}
	if next != nil {
		images = d.parts(next).library()
	}
	who := auth.User(ctx)
	_, err := tx.Exec(ctx, `INSERT INTO website_schedule (page_id, look, image_ids, starts_at, ends_at, running, staff_id, saved_by) VALUES ($1, $2, $3, $4, $5, $6, nullif($7::bigint, 0), $8)
		ON CONFLICT (page_id) DO UPDATE SET (look, image_ids, starts_at, ends_at, running, staff_id, saved_by, saved_at)
			= (EXCLUDED.look, EXCLUDED.image_ids, EXCLUDED.starts_at, EXCLUDED.ends_at, EXCLUDED.running, EXCLUDED.staff_id, EXCLUDED.saved_by, now())`,
		d.pageID(id), next, images, s.StartsAt, s.EndsAt, s.Running, who.ID, who.Name)
	return err
}

func (d document[T]) forget(ctx context.Context, tx pgx.Tx, id int64) error {
	_, err := tx.Exec(ctx, `DELETE FROM website_schedule WHERE page_id IS NOT DISTINCT FROM $1`, d.pageID(id))
	return err
}

// turn shows customers what waits for them: the version that was scheduled, or afterwards what they saw before.
func (d document[T]) turn(ctx context.Context, tx pgx.Tx, id int64, s Schedule) error {
	visible, err := d.visible(ctx, tx, id)
	if err != nil {
		return err
	}
	if s.Hides {
		if err := d.forget(ctx, tx, id); err != nil {
			return err
		}
		return hidePage(ctx, tx, id)
	}
	next, err := d.waiting(ctx, tx, id)
	if err != nil {
		return err
	}
	if err := d.settle(ctx, tx, id, &next); err != nil {
		return err
	}
	before, after, err := d.publish(ctx, tx, id, next)
	if err != nil {
		return err
	}
	shows := visible || !s.Running // Someone may have hidden the page meanwhile.
	if !shows {
		if _, err := tx.Exec(ctx, `UPDATE website_page SET visible = false WHERE id = $1`, id); err != nil {
			return err
		}
	}
	if err := activity.Changed(ctx, tx, d.subject, id, d.logged(before, state{Visible: visible}), d.logged(after, state{Visible: shows})); err != nil {
		return err
	}
	if s.Running || s.EndsAt == nil {
		return d.forget(ctx, tx, id)
	}
	back := &before
	if !visible {
		back = nil
	}
	s.Running = true
	return d.wait(ctx, tx, id, back, s)
}

// plan schedules what staff have been working on, instead of what is scheduled already. The draft moves there.
func plan[T any](ctx context.Context, tx pgx.Tx, jobs *river.Client[pgx.Tx], d document[T], id int64, next T, in Plan) error {
	was, err := d.schedule(ctx, tx, id)
	if err != nil {
		return err
	}
	if was != nil && was.Running {
		return rest.Conflict(msg.ScheduleIsRunning())
	}
	if err := renew(ctx, tx, d.parts(&next)); err != nil {
		return err
	}
	if err := d.check(ctx, tx, id, &next); err != nil {
		return err
	}
	var s Schedule
	if !in.StartsAt.Sent {
		return rest.Invalid("startsAt", msg.ChooseLaterTime())
	}
	if err := in.onto(&s); err != nil {
		return err
	}
	if err := d.dropDraft(ctx, tx, id); err != nil {
		return err
	}
	return arrange(ctx, tx, jobs, d, id, &next, was, s, in.StartsAt.Null)
}

// replan changes the version that waits, its times or both.
func replan[T any](ctx context.Context, tx pgx.Tx, jobs *river.Client[pgx.Tx], d document[T], id int64, seen rest.Seen, with func(T) (T, error), in Plan) error {
	if err := d.lock(ctx, tx, id); err != nil {
		return err
	}
	was, err := d.schedule(ctx, tx, id)
	if err != nil {
		return err
	}
	if was == nil || was.Running != in.Running {
		return rest.NewProblem(http.StatusConflict, "seen", msg.ScheduleHasMovedOn())
	}
	var next *T
	if !was.Hides {
		if err := activity.Unchanged(ctx, tx, d.table, id, seen, d.waiting); err != nil {
			return err
		}
		now, err := d.waiting(ctx, tx, id)
		if err != nil {
			return err
		}
		changed, err := with(now)
		if err != nil {
			return err
		}
		if err := renew(ctx, tx, d.parts(&changed)); err != nil {
			return err
		}
		// Other times don't wait for someone to mend what was deleted.
		if !reflect.DeepEqual(changed, now) {
			if err := d.check(ctx, tx, id, &changed); err != nil {
				return err
			}
		}
		next = &changed
	}
	s := *was
	if err := in.onto(&s); err != nil {
		return err
	}
	return arrange(ctx, tx, jobs, d, id, next, was, s, in.StartsAt.Null && !was.Running)
}

// arrange keeps a version for its time, or shows it at once.
func arrange[T any](ctx context.Context, tx pgx.Tx, jobs *river.Client[pgx.Tx], d document[T], id int64, next *T, was *Schedule, s Schedule, atOnce bool) error {
	if s.Running && s.EndsAt == nil {
		if err := d.forget(ctx, tx, id); err != nil {
			return err
		}
	} else {
		if err := d.wait(ctx, tx, id, next, s); err != nil {
			return err
		}
		for _, at := range []*time.Time{&s.StartsAt, s.EndsAt} {
			if at == nil || !at.After(time.Now()) {
				continue
			}
			if _, err := jobs.InsertTx(ctx, tx, TurnArgs{}, &river.InsertOpts{ScheduledAt: *at}); err != nil {
				return err
			}
		}
	}
	if err := d.logTimes(ctx, tx, id, was, &s); err != nil || !atOnce {
		return err
	}
	return d.turn(ctx, tx, id, s)
}

// logTimes says when it was going to be, and when it is now. nil: never.
func (d document[T]) logTimes(ctx context.Context, tx pgx.Tx, id int64, was, is *Schedule) error {
	now, err := d.live(ctx, tx, id)
	if err != nil {
		return err
	}
	of := func(s *Schedule) (out state) {
		if s != nil {
			if out.ReturnAt = s.EndsAt; !s.Running && s.StartsAt.After(time.Now()) {
				out.PublishAt = &s.StartsAt
			}
		}
		return out
	}
	return activity.Changed(ctx, tx, d.subject, id, d.logged(now, of(was)), d.logged(now, of(is)))
}

// callOff ends it at once if it's running. Otherwise customers never see the version: staff find it in the draft,
// unless there is another one.
func (d document[T]) callOff(ctx context.Context, tx pgx.Tx, id int64, savedAt time.Time) error {
	if err := d.lock(ctx, tx, id); err != nil {
		return err
	}
	s, err := d.schedule(ctx, tx, id)
	if err != nil {
		return err
	}
	if s == nil || !s.SavedAt.Equal(savedAt) {
		return rest.NewProblem(http.StatusConflict, "seen", msg.ScheduleHasMovedOn())
	}
	if err := d.logTimes(ctx, tx, id, s, nil); err != nil {
		return err
	}
	if s.Running {
		return d.turn(ctx, tx, id, *s)
	}
	return d.putBack(ctx, tx, id)
}

func (d document[T]) putBack(ctx context.Context, tx pgx.Tx, id int64) error {
	next, err := d.waiting(ctx, tx, id)
	if err != nil {
		return err
	}
	if err := d.forget(ctx, tx, id); err != nil {
		return err
	}
	var drafted bool
	if err := tx.QueryRow(ctx, `SELECT draft IS NOT NULL FROM `+d.table+` WHERE id = $1`, id).Scan(&drafted); err != nil || drafted {
		return err
	}
	return d.saveDraft(ctx, tx, id, next)
}

// advance does what is due by now, if anything still is.
func (d document[T]) advance(ctx context.Context, tx pgx.Tx, id int64) error {
	if err := d.lock(ctx, tx, id); err != nil {
		return err
	}
	var due, over bool
	if err := tx.QueryRow(ctx, `SELECT `+isDue+`, coalesce(NOT running AND ends_at <= now(), false) FROM website_schedule WHERE page_id IS NOT DISTINCT FROM $1`, d.pageID(id)).Scan(&due, &over); err != nil || !due {
		return err
	}
	if over { // Nobody was there to start it, and nobody should see it anymore.
		return d.putBack(ctx, tx, id)
	}
	s, err := d.schedule(ctx, tx, id)
	if err != nil {
		return err
	}
	return d.turn(ctx, tx, id, *s)
}

const isDue = `CASE WHEN running THEN ends_at ELSE starts_at END <= now()`

// TurnArgs is the job that shows customers what is scheduled, when it's time.
type TurnArgs struct{}

// Kind names the job in the queue.
func (TurnArgs) Kind() string { return "website_schedule" }

// TurnWorker runs TurnArgs jobs.
type TurnWorker struct {
	river.WorkerDefaults[TurnArgs]
	pool *pgxpool.Pool
}

// NewTurnWorker returns a worker that uses pool.
func NewTurnWorker(pool *pgxpool.Pool) *TurnWorker { return &TurnWorker{pool: pool} }

// Work does everything that is due, in the name of who scheduled it. What fails is logged and left for the next run,
// a minute later: River would try again for weeks.
func (w *TurnWorker) Work(ctx context.Context, _ *river.Job[TurnArgs]) error {
	type due struct {
		PageID  *int64
		StaffID int64
		SavedBy string
	}
	list, err := rest.Rows[due](ctx, w.pool, `SELECT page_id, coalesce(staff_id, 0) AS staff_id, saved_by FROM website_schedule WHERE `+isDue)
	if err != nil {
		return err
	}
	for _, one := range list {
		ctx := auth.As(ctx, auth.Person{ID: one.StaffID, Name: one.SavedBy})
		err := pgx.BeginFunc(ctx, w.pool, func(tx pgx.Tx) error {
			if one.PageID == nil {
				return look.advance(ctx, tx, only)
			}
			return page.advance(ctx, tx, *one.PageID)
		})
		if err != nil && !errors.Is(err, pgx.ErrNoRows) { // Someone deleted the page, or called it off.
			slog.ErrorContext(ctx, "scheduled page can't be shown", "page", one.PageID, "err", err)
		}
	}
	return nil
}

// readWaiting is like read, with the version that waits.
func (s *service) readWaiting(ctx context.Context, db rest.DB, id int64) (out Settings, err error) {
	out.WebURL = s.webURL
	if out.Look, err = look.waiting(ctx, db, id); err != nil {
		return out, err
	}
	out.Schedule, err = look.schedule(ctx, db, id)
	return out, err
}

// readWaitingPage is like readPage, with the version that waits.
func (s *service) readWaitingPage(ctx context.Context, db rest.DB, id int64) (out PageSettings, err error) {
	next, err := page.waiting(ctx, db, id)
	if err != nil {
		return out, err
	}
	out, err = s.readPage(ctx, db, id)
	out.Page, out.Draft = next, nil
	return out, err
}

func (s *service) registerSchedule(api huma.API) {
	edit := auth.Needs(auth.SettingsEdit)
	rest.Handle(api, http.MethodGet, "/v1/website-schedule", "Get what customers see next", func(ctx context.Context, _ *struct{}) (*rest.Output[Settings], error) {
		return rest.Reply(s.readWaiting(ctx, s.pool, only))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPut, "/v1/website-schedule", "Show customers what is in the draft, with the changes, at a time", func(ctx context.Context, in *rest.Input[PlannedLook]) (*rest.Output[Settings], error) {
		return rest.Save(ctx, s.pool, func(tx pgx.Tx) (int64, error) {
			next, err := change(ctx, tx, in.Body.Fields)
			if err != nil {
				return 0, err
			}
			return only, plan(ctx, tx, s.jobs, look, only, next, in.Body.Plan)
		}, s.read)
	}, edit, large)
	rest.Handle(api, http.MethodPatch, "/v1/website-schedule", "Change what customers see next, or when", func(ctx context.Context, in *rest.Input[PlannedLook]) (*rest.Output[Settings], error) {
		return rest.Save(ctx, s.pool, func(tx pgx.Tx) (int64, error) {
			return only, replan(ctx, tx, s.jobs, look, only, in.Body.Seen, func(l Look) (Look, error) { return l.with(in.Body.Fields) }, in.Body.Plan)
		}, s.read)
	}, edit, large)
	rest.Handle(api, http.MethodDelete, "/v1/website-schedule", "Call it off, or end it if it's running", func(ctx context.Context, in *Discard) (*struct{}, error) {
		return nil, pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error { return look.callOff(ctx, tx, only, in.SavedAt) })
	}, edit)

	const path = "/v1/website-pages/{id}/schedule"
	rest.Handle(api, http.MethodGet, path, "Get what customers see next of a page", func(ctx context.Context, in *rest.ID) (*rest.Output[PageSettings], error) {
		return rest.Reply(s.readWaitingPage(ctx, s.pool, in.ID))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPut, path, "Show customers a page, with what is in the draft, at a time", func(ctx context.Context, in *rest.Change[PlannedPage]) (*rest.Output[PageSettings], error) {
		return rest.Save(ctx, s.pool, func(tx pgx.Tx) (int64, error) {
			next, err := changePage(ctx, tx, in.ID, in.Body.PageFields)
			if err != nil {
				return 0, err
			}
			return in.ID, plan(ctx, tx, s.jobs, page, in.ID, next, in.Body.Plan)
		}, s.readPage)
	}, edit, large)
	rest.Handle(api, http.MethodPatch, path, "Change what customers see next of a page, or when", func(ctx context.Context, in *rest.Change[PlannedPage]) (*rest.Output[PageSettings], error) {
		return rest.Save(ctx, s.pool, func(tx pgx.Tx) (int64, error) {
			return in.ID, replan(ctx, tx, s.jobs, page, in.ID, in.Body.Seen, func(p Page) (Page, error) { return p.with(in.Body.PageFields) }, in.Body.Plan)
		}, s.readPage)
	}, edit, large)
	rest.Handle(api, http.MethodDelete, path, "Call it off for a page, or end it if it's running", func(ctx context.Context, in *struct {
		rest.ID
		Discard
	}) (*struct{}, error) {
		return nil, pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error { return page.callOff(ctx, tx, in.ID.ID, in.SavedAt) })
	}, edit)
}
