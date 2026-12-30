package media

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"slices"
	"sync/atomic"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
	"golang.org/x/sync/errgroup"
)

const (
	// maxMoveTurn is how long one job goes on, so that it never holds up a shutdown for long.
	maxMoveTurn = 4 * time.Second
	// How many files are moved or deleted at once, and how many a job deletes.
	filesAtOnce  = 8
	filesPerTask = 250
)

// FilesQueue is for MoveArgs and DeleteFilesArgs jobs, so that they don't hold up others.
const FilesQueue = "image_files"

// MoveArgs is the job that moves files to the place that the settings say, if they are elsewhere.
type MoveArgs struct {
	// Where the job before it stopped, or nothing to start with the newest image.
	Before *time.Time `json:"before,omitempty"`
	ID     uuid.UUID  `json:"id"`
}

// Kind names the job in the queue.
func (MoveArgs) Kind() string { return "image_move" }

// InsertOpts puts the job in its queue.
func (MoveArgs) InsertOpts() river.InsertOpts { return river.InsertOpts{Queue: FilesQueue} }

// MoveWorker runs MoveArgs jobs.
type MoveWorker struct {
	river.WorkerDefaults[MoveArgs]
	files *Files
}

// NewMoveWorker returns a worker for these files.
func NewMoveWorker(files *Files) *MoveWorker { return &MoveWorker{files: files} }

type movable struct {
	ID          uuid.UUID
	Store       string
	ContentType string
	HasPreview  bool
	CreatedAt   time.Time
}

// Work moves what it can. A file that it can't move stays where it is until the next round, in ten minutes.
func (w *MoveWorker) Work(ctx context.Context, job *river.Job[MoveArgs]) error {
	at := job.Args
	var moved, failed atomic.Int64
	old := map[string][]uuid.UUID{}
	// Together, because each job waits a moment for its turn. If the server crashes before this, files are left
	// that nothing shows.
	defer func() {
		ctx := context.WithoutCancel(ctx)
		if err := pgx.BeginFunc(ctx, w.files.pool, func(tx pgx.Tx) error {
			for store, ids := range old {
				if err := deleteFiles(ctx, tx, river.ClientFromContext[pgx.Tx](ctx), store, ids...); err != nil {
					return err
				}
			}
			return nil
		}); err != nil {
			slog.ErrorContext(ctx, "delete the files of images that were moved", "err", err)
		}
	}()
	for start := time.Now(); ; {
		rows, err := w.files.pool.Query(ctx, `SELECT id, store, content_type, coalesce(has_preview, false) AS has_preview, created_at FROM image
			WHERE store = ANY ($1) AND ($2::timestamptz IS NULL OR (created_at, id) < ($2, $3)) ORDER BY created_at DESC, id DESC LIMIT 32`,
			slices.DeleteFunc(w.files.known(), func(one string) bool { return one == w.files.store }), at.Before, at.ID)
		if err != nil {
			return err
		}
		images, err := pgx.CollectRows(rows, pgx.RowToStructByName[movable])
		if err != nil {
			return err
		}
		var group errgroup.Group
		group.SetLimit(filesAtOnce)
		done := make([]bool, len(images))
		for i, one := range images {
			group.Go(func() error {
				var err error
				if done[i], err = w.move(ctx, one); err != nil {
					failed.Add(1)
					slog.WarnContext(ctx, "move the file of an image", "id", one.ID, "from", one.Store, "to", w.files.store, "err", err)
				} else {
					moved.Add(1)
				}
				return nil
			})
		}
		_ = group.Wait()
		for i, one := range images {
			if done[i] {
				old[one.Store] = append(old[one.Store], one.ID)
			}
		}
		if len(images) == 0 || failed.Load() >= filesAtOnce { // Probably none can be moved now.
			break
		}
		last := images[len(images)-1]
		at = MoveArgs{Before: &last.CreatedAt, ID: last.ID}
		if time.Since(start) >= maxMoveTurn {
			_, err := river.ClientFromContext[pgx.Tx](ctx).Insert(ctx, at, nil)
			return err
		}
	}
	if moved.Load() > 0 {
		slog.InfoContext(ctx, "moved the last files of images", "to", w.files.store, "failed", failed.Load())
	}
	return nil
}

// move reports whether the file is in the new place now, so that the old one can go.
func (w *MoveWorker) move(ctx context.Context, one movable) (done bool, err error) {
	f := w.files
	var data, preview []byte
	if one.Store == inDatabase {
		err = f.pool.QueryRow(ctx, `SELECT data, preview FROM image WHERE id = $1 AND store = $2`, one.ID, one.Store).Scan(&data, &preview)
	} else {
		data, err = f.get(ctx, one.Store, one.ID.String())
		if err == nil && one.HasPreview {
			preview, err = f.get(ctx, one.Store, previewOf(one.ID))
		}
	}
	if errors.Is(err, pgx.ErrNoRows) { // Deleted, or moved by another server.
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if to := f.places[f.store]; to != nil {
		if err := to.put(ctx, one.ID.String(), one.ContentType, data); err != nil {
			return false, err
		}
		if one.HasPreview {
			if err := to.put(ctx, previewOf(one.ID), http.DetectContentType(preview), preview); err != nil {
				return false, err
			}
		}
		data, preview = nil, nil
	}
	err = pgx.BeginFunc(ctx, f.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE image SET store = $3, data = $4, preview = $5 WHERE id = $1 AND store = $2 AND coalesce(has_preview, false) = $6`,
			one.ID, one.Store, f.store, data, preview, one.HasPreview)
		if err != nil {
			return err
		}
		if done = tag.RowsAffected() > 0; done {
			return nil
		}
		// If its preview was made meanwhile, it's for the next round. If it was deleted, the copy goes too.
		var there bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM image WHERE id = $1)`, one.ID).Scan(&there); err != nil || there {
			return err
		}
		return deleteFiles(ctx, tx, river.ClientFromContext[pgx.Tx](ctx), f.store, one.ID)
	})
	return done && err == nil, err
}

// DeleteFilesArgs is the job that deletes the files of images that are gone from a place.
type DeleteFilesArgs struct {
	Store string      `json:"store"`
	IDs   []uuid.UUID `json:"ids"`
}

// Kind names the job in the queue.
func (DeleteFilesArgs) Kind() string { return "image_delete_files" }

// InsertOpts puts the job in its queue.
func (DeleteFilesArgs) InsertOpts() river.InsertOpts { return river.InsertOpts{Queue: FilesQueue} }

// deleteFiles leaves it to a job, which runs once the transaction is done and tries again when a file can't be deleted.
func deleteFiles(ctx context.Context, tx pgx.Tx, jobs *river.Client[pgx.Tx], store string, ids ...uuid.UUID) error {
	if store == inDatabase || len(ids) == 0 {
		return nil
	}
	var all []river.InsertManyParams
	for some := range slices.Chunk(ids, filesPerTask) {
		all = append(all, river.InsertManyParams{Args: DeleteFilesArgs{Store: store, IDs: some}})
	}
	_, err := jobs.InsertManyTx(ctx, tx, all)
	return err
}

// DeleteFilesWorker runs DeleteFilesArgs jobs.
type DeleteFilesWorker struct {
	river.WorkerDefaults[DeleteFilesArgs]
	files *Files
}

// NewDeleteFilesWorker returns a worker for these files.
func NewDeleteFilesWorker(files *Files) *DeleteFilesWorker { return &DeleteFilesWorker{files: files} }

// Work leaves alone what came back meanwhile.
func (w *DeleteFilesWorker) Work(ctx context.Context, job *river.Job[DeleteFilesArgs]) error {
	from := w.files.places[job.Args.Store]
	if from == nil {
		return errNoPlace
	}
	rows, err := w.files.pool.Query(ctx, `SELECT x FROM unnest($1::uuid[]) x WHERE NOT EXISTS (SELECT 1 FROM image WHERE id = x AND store = $2)`, job.Args.IDs, job.Args.Store)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return err
	}
	var group errgroup.Group
	group.SetLimit(filesAtOnce)
	for _, id := range ids {
		group.Go(func() error {
			return errors.Join(from.remove(ctx, id.String()), from.remove(ctx, previewOf(id)))
		})
	}
	return group.Wait()
}

// waiting counts the images whose file isn't where it should be yet, and those of them that can't be moved: the
// settings don't say how to get at the place they are in.
func (f *Files) waiting(ctx context.Context) (waiting, stuck int, err error) {
	err = f.pool.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE store <> ALL ($2)) FROM image WHERE store <> $1`, f.store, f.known()).Scan(&waiting, &stuck)
	return waiting, stuck, err
}

// read returns a file of an image. It may be moved between looking up where it is and reading it, so it looks twice.
func (f *Files) read(ctx context.Context, id uuid.UUID, column, name string) (kind string, data []byte, err error) {
	for range 2 {
		var store string
		// column comes from the code, never from the request.
		if err = f.pool.QueryRow(ctx, `SELECT store, content_type, `+column+` FROM image WHERE id = $1`, id).Scan(&store, &kind, &data); err != nil || store == inDatabase {
			return kind, data, err
		}
		if data, err = f.get(ctx, store, name); !errors.Is(err, fs.ErrNotExist) {
			return kind, data, err
		}
	}
	return kind, data, err
}
