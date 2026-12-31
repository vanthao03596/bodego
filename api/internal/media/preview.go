package media

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"image"
	_ "image/gif" // For image.Decode, which reads the formats that are imported.
	"image/jpeg"
	"image/png"
	"io"
	"io/fs"
	"log/slog"
	"slices"
	"time"
	"uuid"

	"github.com/deepteams/webp" // For image.Decode as well. The one of golang.org/x/image makes black and white gray.
	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
	"golang.org/x/image/draw"
)

// copyWidths are how wide the copies are that a browser can choose from, in pixels: for a photo in the cart, for one of two
// beside each other on a phone, and for one as wide as the phone, which needs two or three times that on a sharp screen.
// For another width, images that have copies already need `widths = NULL`, and one that goes has to be deleted everywhere.
var copyWidths = []int16{160, 480, 800, 1200}

const (
	// copyType is what the copies are. It's half the size of a JPEG that looks the same, also when it's see-through.
	copyType = "image/webp"
	// thumbSide is enough for the panel's 40 pixels on the sharpest screens.
	thumbSide = 120
	// maxPreviewSource is the largest image, in pixels, that is unpacked in memory.
	// The panel never sends a larger one.
	maxPreviewSource = 2000 * 2000
	// maxPreviewTime is how long unpacking one image may take. A normal one takes
	// a tenth of a second.
	maxPreviewTime = 4 * time.Second
	// maxPreviewsTurn is how long one job goes on, so that it never holds up a
	// shutdown for long.
	maxPreviewsTurn = 4 * time.Second
)

// PreviewsQueue is a queue of its own, for PreviewsArgs jobs. It has room for one job
// at a time, and photos that wait there don't hold up other jobs.
const PreviewsQueue = "thumbs"

// PreviewsArgs is the job that makes the small copies of images: a square for the panel's
// lists and for emails, and all of it in several widths. It does so for all images that
// have none yet.
type PreviewsArgs struct{}

// Kind names the job in the queue.
func (PreviewsArgs) Kind() string { return "image_thumbs" }

// InsertOpts puts the job in its queue.
func (PreviewsArgs) InsertOpts() river.InsertOpts { return river.InsertOpts{Queue: PreviewsQueue} }

// PreviewsWorker runs PreviewsArgs jobs.
type PreviewsWorker struct {
	river.WorkerDefaults[PreviewsArgs]
	files *Files
}

// NewPreviewsWorker returns a worker for these files.
func NewPreviewsWorker(files *Files) *PreviewsWorker { return &PreviewsWorker{files: files} }

// Work starts with the newest image: someone may be about to look at it.
func (w *PreviewsWorker) Work(ctx context.Context, _ *river.Job[PreviewsArgs]) error {
	for start := time.Now(); time.Since(start) < maxPreviewsTurn; {
		found, err := w.next(ctx)
		if err != nil || !found {
			return err
		}
	}
	return river.JobSnooze(0) // There may be more.
}

func (w *PreviewsWorker) next(ctx context.Context) (found bool, err error) {
	pool := w.files.pool
	var id uuid.UUID
	var store string
	var data []byte
	// It counts as having no small copies from here on. So an image that takes
	// down the whole API is tried once, not again at every start.
	err = pool.QueryRow(ctx, `UPDATE image SET widths = '{}', thumb = coalesce(thumb, '') WHERE id = (
		SELECT id FROM image WHERE widths IS NULL AND store = ANY ($1) ORDER BY created_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED
		) RETURNING id, store, data`, w.files.known()).Scan(&id, &store, &data)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	again := func() error {
		_, err := pool.Exec(context.WithoutCancel(ctx), `UPDATE image SET widths = NULL WHERE id = $1`, id)
		return err
	}
	if store != inDatabase {
		if data, err = w.files.get(ctx, store, id.String()); errors.Is(err, fs.ErrNotExist) {
			// It was moved or deleted just now, or someone took the file away.
			var moved bool
			if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM image WHERE id = $1 AND store <> $2)`, id, store).Scan(&moved); err != nil || !moved {
				slog.WarnContext(ctx, "the file of this image is gone", "id", id, "err", err)
				return true, err
			}
			return true, again()
		} else if err != nil {
			return true, errors.Join(err, again())
		}
	}

	width, height := measure(data)
	hash := sha256.Sum256(data)
	thumb, copies, err := makeSmall(ctx, data)
	if err != nil {
		slog.WarnContext(ctx, "no small copies of this image", "id", id, "err", err)
		thumb = []byte{}
	}
	widths := []int16{}
	for _, one := range copies {
		widths = append(widths, one.Width)
		if store == inDatabase {
			continue
		}
		if err := w.files.places[store].put(ctx, fileOf(id, one.Width), copyType, one.Data); err != nil {
			return true, errors.Join(err, again())
		}
	}
	return true, pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE image SET thumb = $3, widths = $4, size = $5, hash = $6, width = nullif($7, 0), height = nullif($8, 0)
			WHERE id = $1 AND store = $2`, id, store, thumb, widths, len(data), hash[:], width, height)
		if err != nil {
			return err
		}
		if tag.RowsAffected() > 0 {
			if store == inDatabase {
				return keepCopies(ctx, tx, id, copies)
			}
			return nil
		}
		// Moved or deleted meanwhile, without the copies: their files may have come after the others there were deleted.
		if _, err := tx.Exec(ctx, `UPDATE image SET widths = NULL WHERE id = $1`, id); err != nil || len(copies) == 0 {
			return err
		}
		return deleteFiles(ctx, tx, river.ClientFromContext[pgx.Tx](ctx), store, id)
	})
}

// timedReader stops an image.Decode that takes too long: some files make it do
// much work for every byte.
type timedReader struct {
	ctx context.Context //nolint:containedctx // A reader can't be given one another way.
	r   io.Reader
}

func (t timedReader) Read(p []byte) (int, error) {
	if err := t.ctx.Err(); err != nil {
		return 0, err
	}
	return t.r.Read(p[:min(len(p), 512)]) // A few bytes at a time, to look at the clock often.
}

// makeSmall makes the small copies: the middle square, which is what lists show,
// and all of the image. Those are missing for which the image itself should be used.
func makeSmall(ctx context.Context, data []byte) (thumb []byte, copies []copied, err error) {
	ctx, cancel := context.WithTimeout(ctx, maxPreviewTime)
	defer cancel()
	defer func() {
		if cause := recover(); cause != nil { // A mistake in a decoder, or in the encoder.
			thumb, copies, err = nil, nil, fmt.Errorf("make small copies: %v", cause)
		}
	}()
	size, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, nil, err
	}
	if size.Width*size.Height > maxPreviewSource || turned(data) {
		return []byte{}, nil, nil
	}
	img, _, err := image.Decode(timedReader{ctx, bytes.NewReader(data)})
	if err != nil {
		return nil, nil, err
	}
	// The first frame of an animation can be smaller than the whole picture.
	if img.Bounds() != image.Rect(0, 0, size.Width, size.Height) {
		return []byte{}, nil, nil
	}
	side := min(size.Width, size.Height)
	middle := image.Rect(0, 0, side, side).Add(image.Pt((size.Width-side)/2, (size.Height-side)/2))
	square := shrink(img, middle, min(side, thumbSide), min(side, thumbSide))
	var out bytes.Buffer
	if square.Opaque() { // For emails: not every mail program shows WebP.
		err = jpeg.Encode(&out, square, &jpeg.Options{Quality: 85})
	} else {
		err = png.Encode(&out, square)
	}
	if err != nil {
		return nil, nil, err
	}
	thumb = []byte{}
	if out.Len() < len(data) {
		thumb = out.Bytes()
	}
	options := webp.DefaultOptions()
	options.Quality = 75
	// Above 2, it takes all processors for more than twice the work, and photos are hardly better.
	options.Method = 2
	// Each one is made from the one before it, which is quicker than from the image.
	for _, width := range slices.Backward(copyWidths) {
		if int(width) >= size.Width {
			continue
		}
		img = shrink(img, img.Bounds(), int(width), max(1, size.Height*int(width)/size.Width))
		var out bytes.Buffer
		if err := webp.Encode(&out, img, options); err != nil {
			return nil, nil, err
		}
		if out.Len() < len(data) {
			copies = append([]copied{{width, out.Bytes()}}, copies...)
		}
	}
	return thumb, copies, nil
}

func shrink(img image.Image, from image.Rectangle, width, height int) *image.RGBA {
	small := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.CatmullRom.Scale(small, small.Bounds(), img, from, draw.Src, nil)
	return small
}

// turned reports whether the camera noted in the file that the photo has to be
// turned to show it. Browsers do that, image.Decode doesn't. The panel turns
// photos before it sends them.
func turned(data []byte) bool {
	// The start of the Exif field "orientation", in both byte orders. 1 is upright.
	for _, field := range []string{"\x01\x12\x00\x03\x00\x00\x00\x01\x00", "\x12\x01\x03\x00\x01\x00\x00\x00"} {
		if _, value, found := bytes.Cut(data, []byte(field)); found && len(value) > 0 && value[0] >= 2 && value[0] <= 8 {
			return true
		}
	}
	return false
}

// measure is how large an image is in pixels, or zero if that is hard to say.
func measure(data []byte) (width, height int) {
	size, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || turned(data) {
		return 0, 0
	}
	return size.Width, size.Height
}
