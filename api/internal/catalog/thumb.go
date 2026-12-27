package catalog

import (
	"bytes"
	"context"
	"errors"
	"image"
	_ "image/gif" // For image.Decode, which reads the formats that are imported.
	"image/jpeg"
	"image/png"
	"log/slog"
	"net/http"
	"runtime"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp" // For image.Decode.
)

const (
	// thumbSide is enough for the panel's 40 pixels on the sharpest screens.
	thumbSide = 120
	// maxThumbSource is the largest image, in pixels, that is unpacked in memory.
	// The panel never sends a larger one.
	maxThumbSource = 2000 * 2000
	// maxThumbWait is how long a request waits for its turn to make one.
	maxThumbWait = 10 * time.Second
)

var errThumbsBusy = errors.New("too many thumbnails to make")

// thumbs makes the small copies of images that lists show, each one once.
type thumbs struct {
	pool *pgxpool.Pool
	// turns keeps a page full of new images from taking all processors and
	// memory. Requests that wait for one hold no connection and no image.
	turns chan struct{}
}

func newThumbs(pool *pgxpool.Pool) *thumbs {
	return &thumbs{pool: pool, turns: make(chan struct{}, max(1, runtime.GOMAXPROCS(0)/2))}
}

// read returns the small copy of an image, or the image itself if it has none.
func (t *thumbs) read(ctx context.Context, id uuid.UUID) (kind string, data []byte, err error) {
	var thumb []byte
	if err := t.pool.QueryRow(ctx, `SELECT thumb FROM image WHERE id = $1`, id).Scan(&thumb); err != nil {
		return "", nil, err
	}
	if thumb == nil {
		if thumb, err = t.add(ctx, id); err != nil {
			return "", nil, err
		}
	}
	if len(thumb) == 0 {
		return readImage(ctx, t.pool, id)
	}
	return http.DetectContentType(thumb), thumb, nil
}

func (t *thumbs) add(ctx context.Context, id uuid.UUID) ([]byte, error) {
	select {
	case t.turns <- struct{}{}:
		defer func() { <-t.turns }()
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-time.After(maxThumbWait):
		return nil, errThumbsBusy
	}
	// Another request may have made it in the meantime.
	var thumb, data []byte
	if err := t.pool.QueryRow(ctx, `SELECT thumb, CASE WHEN thumb IS NULL THEN data END FROM image WHERE id = $1`, id).Scan(&thumb, &data); err != nil {
		return nil, err
	}
	if thumb != nil {
		return thumb, nil
	}
	thumb = makeThumb(data)
	// Also when the client has left: the work is done.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if _, err := t.pool.Exec(ctx, `UPDATE image SET thumb = $2 WHERE id = $1`, id, thumb); err != nil {
		slog.ErrorContext(ctx, "save thumbnail", "err", err)
	}
	return thumb, nil
}

// makeThumb cuts the middle square out of an image, which is what lists show,
// and makes it small. The result is empty when the image itself should be used.
func makeThumb(data []byte) []byte {
	none := []byte{}
	size, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || size.Width*size.Height > maxThumbSource || turned(data) {
		return none
	}
	img, format, err := image.Decode(bytes.NewReader(data))
	// The first frame of an animation can be smaller than the whole picture.
	if err != nil || img.Bounds() != image.Rect(0, 0, size.Width, size.Height) {
		return none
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
	if err != nil || out.Len() >= len(data) {
		return none
	}
	return out.Bytes()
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
