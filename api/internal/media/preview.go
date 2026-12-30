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
	"net/http"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp" // For image.Decode.
)

const (
	// thumbSide is enough for the panel's 40 pixels on the sharpest screens.
	thumbSide = 120
	// previewSide is enough for the largest tiles of the library on most of them.
	previewSide = 400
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

// PreviewsArgs is the job that makes the small copies of images: a square for lists,
// and all of it for the library. It does so for all images that have none yet.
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
	err = pool.QueryRow(ctx, `UPDATE image SET has_preview = false, thumb = coalesce(thumb, '') WHERE id = (
		SELECT id FROM image WHERE has_preview IS NULL AND store = ANY ($1) ORDER BY created_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED
		) RETURNING id, store, data`, w.files.known()).Scan(&id, &store, &data)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	again := func() error {
		_, err := pool.Exec(context.WithoutCancel(ctx), `UPDATE image SET has_preview = NULL WHERE id = $1`, id)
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
	thumb, preview, err := makeSmall(ctx, data)
	if err != nil {
		slog.WarnContext(ctx, "no small copies of this image", "id", id, "err", err)
		thumb = []byte{}
	}
	if len(preview) > 0 && store != inDatabase {
		if err := w.files.places[store].put(ctx, previewOf(id), http.DetectContentType(preview), preview); err != nil {
			return true, errors.Join(err, again())
		}
	}
	return true, pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE image SET thumb = $3, has_preview = $4, preview = CASE WHEN store = 'database' AND $4 THEN $5::bytea END,
			size = $6, hash = $7, width = nullif($8, 0), height = nullif($9, 0) WHERE id = $1 AND store = $2`,
			id, store, thumb, len(preview) > 0, preview, len(data), hash[:], width, height)
		if err != nil || tag.RowsAffected() > 0 {
			return err
		}
		// Moved or deleted meanwhile, without the preview: its file may have come after the others there were deleted.
		if _, err := tx.Exec(ctx, `UPDATE image SET has_preview = NULL WHERE id = $1`, id); err != nil || len(preview) == 0 {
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

// makeSmall makes the two small copies: the middle square, which is what lists
// show, and all of the image. One is empty when the image itself should be used.
func makeSmall(ctx context.Context, data []byte) (thumb, preview []byte, err error) {
	ctx, cancel := context.WithTimeout(ctx, maxPreviewTime)
	defer cancel()
	defer func() {
		if cause := recover(); cause != nil { // A mistake in a decoder.
			thumb, preview, err = nil, nil, fmt.Errorf("unpack image: %v", cause)
		}
	}()
	size, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, nil, err
	}
	if size.Width*size.Height > maxPreviewSource || turned(data) {
		return []byte{}, []byte{}, nil
	}
	img, format, err := image.Decode(timedReader{ctx, bytes.NewReader(data)})
	if err != nil {
		return nil, nil, err
	}
	// The first frame of an animation can be smaller than the whole picture.
	if img.Bounds() != image.Rect(0, 0, size.Width, size.Height) {
		return []byte{}, []byte{}, nil
	}
	if format == "webp" {
		fullRange(img)
	}
	side := min(size.Width, size.Height)
	middle := image.Rect(0, 0, side, side).Add(image.Pt((size.Width-side)/2, (size.Height-side)/2))
	square := min(side, thumbSide)
	if thumb, err = shrink(img, middle, square, square, len(data)); err != nil {
		return nil, nil, err
	}
	longest := max(size.Width, size.Height)
	if longest <= previewSide {
		return thumb, []byte{}, nil
	}
	preview, err = shrink(img, img.Bounds(), max(1, size.Width*previewSide/longest), max(1, size.Height*previewSide/longest), len(data))
	return thumb, preview, err
}

// shrink is empty if the result isn't smaller than the file it's from.
func shrink(img image.Image, from image.Rectangle, width, height, fileSize int) ([]byte, error) {
	small := image.NewRGBA(image.Rect(0, 0, width, height))
	draw.CatmullRom.Scale(small, small.Bounds(), img, from, draw.Src, nil)
	var out bytes.Buffer
	var err error
	if small.Opaque() {
		err = jpeg.Encode(&out, small, &jpeg.Options{Quality: 85})
	} else {
		err = png.Encode(&out, small)
	}
	if err != nil {
		return nil, err
	}
	if out.Len() >= fileSize {
		return []byte{}, nil
	}
	return out.Bytes(), nil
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

// fullRange corrects the colors of a WebP photo. Its brightness goes from 16 to
// 235 and its colors from 16 to 240, but package image takes both as 0 to 255,
// which makes black and white gray.
func fullRange(img image.Image) {
	var photo *image.YCbCr
	switch img := img.(type) {
	case *image.YCbCr:
		photo = img
	case *image.NYCbCrA:
		photo = &img.YCbCr
	default: // Without loss, it's RGB.
		return
	}
	stretch := func(plane []byte, from, to int) {
		var table [256]byte
		for i := range table {
			table[i] = byte(min(max((i-from)*255/(to-from), 0), 255)) //nolint:gosec // Between 0 and 255.
		}
		for i, v := range plane {
			plane[i] = table[v]
		}
	}
	stretch(photo.Y, 16, 235)
	stretch(photo.Cb, 16, 240)
	stretch(photo.Cr, 16, 240)
}
