package media

import (
	"bytes"
	"context"
	"errors"
	"image"
	"image/jpeg"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// MaxPhotoBytes is far above what the website sends: it makes photos smaller first.
const MaxPhotoBytes = 4 << 20

// ErrNotAPhoto is for a file that can't be opened as a photo, or is larger than the website makes them.
var ErrNotAPhoto = errors.New("not a photo")

// photosAtOnce is how many photos of customers are unpacked at the same time, because each takes some memory.
var photosAtOnce = make(chan struct{}, 2)

// Photos are the ones that customers add to their reviews. They are kept and served like the images of the library,
// which doesn't have them.
type Photos struct{ library *Library }

// NewPhotos returns the photos of customers in these files.
func NewPhotos(files *Files, jobs *river.Client[pgx.Tx]) *Photos {
	return &Photos{&Library{files, files.pool, jobs}}
}

// Add keeps a photo. It's deleted again when no review has it a day later.
func (p *Photos) Add(ctx context.Context, data []byte) (uuid.UUID, error) {
	data, err := redraw(ctx, data)
	if err != nil {
		return uuid.UUID{}, err
	}
	f, err := check(data)
	if err != nil {
		return uuid.UUID{}, err
	}
	return p.library.store(ctx, f, 0, func(pgx.Tx, uuid.UUID) error { return nil })
}

// redraw makes a new file with nothing but the picture. Phones note in a photo where it was taken, and anyone can read
// that in a file from the website.
func redraw(ctx context.Context, data []byte) ([]byte, error) {
	select {
	case photosAtOnce <- struct{}{}:
		defer func() { <-photosAtOnce }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	size, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || size.Width*size.Height > maxPreviewSource {
		return nil, ErrNotAPhoto
	}
	ctx, cancel := context.WithTimeout(ctx, maxPreviewTime)
	defer cancel()
	img, _, err := image.Decode(timedReader{ctx, bytes.NewReader(data)})
	if err != nil {
		return nil, ErrNotAPhoto
	}
	var out bytes.Buffer
	if err := jpeg.Encode(&out, img, &jpeg.Options{Quality: 88}); err != nil {
		return nil, ErrNotAPhoto
	}
	return out.Bytes(), nil
}

// LeftPhotosArgs is the job that deletes the photos that customers uploaded and then didn't send, or took out of their
// review again.
type LeftPhotosArgs struct{}

// Kind names the job in the queue.
func (LeftPhotosArgs) Kind() string { return "image_left_photos" }

// InsertOpts puts the job in its queue.
func (LeftPhotosArgs) InsertOpts() river.InsertOpts { return river.InsertOpts{Queue: FilesQueue} }

// LeftPhotosWorker runs LeftPhotosArgs jobs.
type LeftPhotosWorker struct {
	river.WorkerDefaults[LeftPhotosArgs]
	files *Files
}

// NewLeftPhotosWorker returns a worker for these files.
func NewLeftPhotosWorker(files *Files) *LeftPhotosWorker { return &LeftPhotosWorker{files: files} }

// Work gives customers a day to finish their review.
func (w *LeftPhotosWorker) Work(ctx context.Context, _ *river.Job[LeftPhotosArgs]) error {
	return pgx.BeginFunc(ctx, w.files.pool, func(tx pgx.Tx) error {
		gone, err := rest.Rows[struct {
			ID    uuid.UUID
			Store string
		}](ctx, tx, `DELETE FROM image i WHERE from_customer AND created_at < $1 AND NOT EXISTS (SELECT 1 FROM review_image r WHERE r.image_id = i.id) RETURNING id, store`,
			time.Now().Add(-24*time.Hour))
		if err != nil {
			return err
		}
		files := map[string][]uuid.UUID{}
		for _, one := range gone {
			files[one.Store] = append(files[one.Store], one.ID)
		}
		for store, ids := range files {
			if err := deleteFiles(ctx, tx, river.ClientFromContext[pgx.Tx](ctx), store, ids...); err != nil {
				return err
			}
		}
		return nil
	})
}
