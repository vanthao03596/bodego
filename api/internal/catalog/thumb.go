package catalog

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	_ "image/gif" // For image.Decode, which reads the formats that are imported.
	"image/jpeg"
	"image/png"
	"io"
	"log/slog"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp" // For image.Decode.
)

const (
	// thumbSide is enough for the panel's 40 pixels on the sharpest screens.
	thumbSide = 120
	// maxThumbSource is the largest image, in pixels, that is unpacked in memory.
	// The panel never sends a larger one.
	maxThumbSource = 2000 * 2000
	// maxThumbTime is how long unpacking one image may take. A normal one takes
	// a tenth of a second.
	maxThumbTime = 4 * time.Second
	// maxThumbsTurn is how long one job goes on, so that it never holds up a
	// shutdown for long.
	maxThumbsTurn = 4 * time.Second
)

// ThumbsQueue is a queue of its own, for ThumbsArgs jobs. It has room for one job
// at a time, and photos that wait there don't hold up other jobs.
const ThumbsQueue = "thumbs"

// ThumbsArgs is the job that makes the small copies of images that lists show,
// for all images that have none yet.
type ThumbsArgs struct{}

// Kind names the job in the queue.
func (ThumbsArgs) Kind() string { return "image_thumbs" }

// InsertOpts puts the job in its queue.
func (ThumbsArgs) InsertOpts() river.InsertOpts { return river.InsertOpts{Queue: ThumbsQueue} }

// ThumbsWorker runs ThumbsArgs jobs.
type ThumbsWorker struct {
	river.WorkerDefaults[ThumbsArgs]
	pool *pgxpool.Pool
}

// NewThumbsWorker returns a worker that uses pool.
func NewThumbsWorker(pool *pgxpool.Pool) *ThumbsWorker { return &ThumbsWorker{pool: pool} }

// Work starts with the newest image: someone may be about to look at it.
func (w *ThumbsWorker) Work(ctx context.Context, _ *river.Job[ThumbsArgs]) error {
	for start := time.Now(); time.Since(start) < maxThumbsTurn; {
		var id uuid.UUID
		var data []byte
		// It counts as having no small copy from here on. So an image that takes
		// down the whole API is tried once, not again at every start.
		err := w.pool.QueryRow(ctx, `UPDATE image SET thumb = '' WHERE id = (
			SELECT id FROM image WHERE thumb IS NULL ORDER BY created_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED
			) RETURNING id, data`).Scan(&id, &data)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		thumb, err := makeThumb(ctx, data)
		if err != nil {
			slog.WarnContext(ctx, "no thumbnail for this image", "id", id, "err", err)
			continue
		}
		if _, err := w.pool.Exec(ctx, `UPDATE image SET thumb = $2 WHERE id = $1`, id, thumb); err != nil {
			return err
		}
	}
	return river.JobSnooze(0) // There may be more.
}

// ThumbsSchedule looks for images without a small copy at the start, for those
// from before there were any, and then every ten minutes, for those that the
// previous version of the API took in during a release.
func ThumbsSchedule() *river.PeriodicJob {
	return river.NewPeriodicJob(river.PeriodicInterval(10*time.Minute),
		func() (river.JobArgs, *river.InsertOpts) { return ThumbsArgs{}, nil },
		&river.PeriodicJobOpts{RunOnStart: true})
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

// makeThumb cuts the middle square out of an image, which is what lists show,
// and makes it small. The result is empty when the image itself should be used.
func makeThumb(ctx context.Context, data []byte) (thumb []byte, err error) {
	ctx, cancel := context.WithTimeout(ctx, maxThumbTime)
	defer cancel()
	defer func() {
		if cause := recover(); cause != nil { // A mistake in a decoder.
			thumb, err = nil, fmt.Errorf("unpack image: %v", cause)
		}
	}()
	size, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, err
	}
	if size.Width*size.Height > maxThumbSource || turned(data) {
		return []byte{}, nil
	}
	img, format, err := image.Decode(timedReader{ctx, bytes.NewReader(data)})
	if err != nil {
		return nil, err
	}
	// The first frame of an animation can be smaller than the whole picture.
	if img.Bounds() != image.Rect(0, 0, size.Width, size.Height) {
		return []byte{}, nil
	}
	if format == "webp" {
		fullRange(img)
	}
	side := min(size.Width, size.Height)
	from := image.Rect(0, 0, side, side).Add(image.Pt((size.Width-side)/2, (size.Height-side)/2))
	small := image.NewRGBA(image.Rect(0, 0, min(side, thumbSide), min(side, thumbSide)))
	draw.CatmullRom.Scale(small, small.Bounds(), img, from, draw.Src, nil)

	var out bytes.Buffer
	if small.Opaque() {
		err = jpeg.Encode(&out, small, &jpeg.Options{Quality: 85})
	} else {
		err = png.Encode(&out, small)
	}
	if err != nil {
		return nil, err
	}
	if out.Len() >= len(data) {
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
