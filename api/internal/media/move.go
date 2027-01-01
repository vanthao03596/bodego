package media

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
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
	Widths      []int16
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
		rows, err := w.files.pool.Query(ctx, `SELECT id, store, content_type, widths, created_at FROM image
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

// copied is a copy of an image, and its place in image_copy.
type copied struct {
	Width int16
	Data  []byte
}

// move reports whether the file is in the new place now, so that the old one can go. Its copies come along.
func (w *MoveWorker) move(ctx context.Context, one movable) (done bool, err error) {
	f := w.files
	files := []copied{{}} // The image itself, and then its copies.
	for _, width := range one.Widths {
		files = append(files, copied{Width: width})
	}
	for i, file := range files {
		if _, files[i].Data, err = f.read(ctx, one.ID, file.Width); errors.Is(err, pgx.ErrNoRows) { // Deleted.
			return false, nil
		} else if err != nil {
			return false, err
		}
	}
	to := f.places[f.store]
	if to != nil {
		for _, file := range files {
			kind := copyType
			if file.Width == 0 {
				kind = one.ContentType
			}
			if err := to.put(ctx, fileOf(one.ID, file.Width), kind, file.Data); err != nil {
				return false, err
			}
		}
		files[0].Data = nil
	}
	again := false
	err = pgx.BeginFunc(ctx, f.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE image SET store = $3, data = $4 WHERE id = $1 AND store = $2 AND widths IS NOT DISTINCT FROM $5`,
			one.ID, one.Store, f.store, files[0].Data, one.Widths)
		if err != nil {
			return err
		}
		if done = tag.RowsAffected() > 0; done {
			if to == nil {
				return keepCopies(ctx, tx, one.ID, files[1:])
			}
			_, err := tx.Exec(ctx, `DELETE FROM image_copy WHERE image_id = $1`, one.ID)
			return err
		}
		// If it was deleted meanwhile, the files here go too. If its copies were made, they have to come along.
		var store string
		if err := tx.QueryRow(ctx, `SELECT store, widths FROM image WHERE id = $1`, one.ID).Scan(&store, &one.Widths); errors.Is(err, pgx.ErrNoRows) {
			return deleteFiles(ctx, tx, river.ClientFromContext[pgx.Tx](ctx), f.store, one.ID)
		} else if err != nil {
			return err
		}
		again = store == one.Store
		return nil
	})
	if err == nil && again { // At once: the next round is in ten minutes. Both jobs run when the API starts, so this is common then.
		return w.move(ctx, one)
	}
	return done && err == nil, err
}

// keepCopies puts the copies of an image in the database.
func keepCopies(ctx context.Context, tx pgx.Tx, id uuid.UUID, copies []copied) error {
	for _, one := range copies {
		if _, err := tx.Exec(ctx, `INSERT INTO image_copy (image_id, width, data) VALUES ($1, $2, $3) ON CONFLICT (image_id, width) DO UPDATE SET data = excluded.data`, id, one.Width, one.Data); err != nil {
			return err
		}
	}
	return nil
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
			err := from.remove(ctx, fileOf(id, 0))
			for _, width := range copyWidths {
				err = errors.Join(err, from.remove(ctx, fileOf(id, width)))
			}
			return err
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

// read returns the file of an image, or of its copy that is this wide. It may be moved between looking up where it is and
// reading it, so it looks twice.
func (f *Files) read(ctx context.Context, id uuid.UUID, width int16) (kind string, data []byte, err error) {
	for range 2 {
		var store string
		if err = f.pool.QueryRow(ctx, `SELECT store, content_type, CASE $2::smallint WHEN 0 THEN data ELSE
			(SELECT c.data FROM image_copy c WHERE c.image_id = i.id AND c.width = $2) END FROM image i WHERE id = $1`, id, width).Scan(&store, &kind, &data); err != nil || store == inDatabase {
			break
		}
		if data, err = f.get(ctx, store, fileOf(id, width)); !errors.Is(err, fs.ErrNotExist) {
			break
		}
	}
	if width != 0 {
		kind = copyType
	}
	return kind, data, err
}
