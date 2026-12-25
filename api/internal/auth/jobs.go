package auth

import (
	"context"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/tanstack-admin/api/internal/dbgen"
)

// CleanupArgs is the job that deletes expired sessions.
type CleanupArgs struct{}

// Kind names the job in the queue.
func (CleanupArgs) Kind() string { return "session_cleanup" }

// CleanupWorker runs CleanupArgs jobs.
type CleanupWorker struct {
	river.WorkerDefaults[CleanupArgs]
	q *dbgen.Queries
}

// NewCleanupWorker returns a worker that uses pool.
func NewCleanupWorker(pool *pgxpool.Pool) *CleanupWorker {
	return &CleanupWorker{q: dbgen.New(pool)}
}

// Work deletes every expired session.
func (w *CleanupWorker) Work(ctx context.Context, _ *river.Job[CleanupArgs]) error {
	n, err := w.q.DeleteExpiredSessions(ctx)
	if err == nil && n > 0 {
		slog.InfoContext(ctx, "deleted expired sessions", "count", n)
	}
	return err
}

// CleanupSchedule runs the cleanup every hour.
func CleanupSchedule() *river.PeriodicJob {
	return river.NewPeriodicJob(river.PeriodicInterval(time.Hour),
		func() (river.JobArgs, *river.InsertOpts) { return CleanupArgs{}, nil },
		&river.PeriodicJobOpts{RunOnStart: true})
}
