package media

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"image"
	"image/color"
	"image/draw"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"slices"
	"strings"
	"testing"
	"time"
)

// stripes is green in the middle square and red outside of it.
func stripes(w, h int, green color.NRGBA) *image.NRGBA {
	side := min(w, h)
	middle := image.Rect(0, 0, side, side).Add(image.Pt((w-side)/2, (h-side)/2))
	img := image.NewNRGBA(image.Rect(0, 0, w, h))
	draw.Draw(img, img.Rect, image.NewUniform(color.NRGBA{255, 0, 0, 255}), image.Point{}, draw.Src)
	draw.Draw(img, middle, image.NewUniform(green), image.Point{}, draw.Src)
	return img
}

// withPalette is the same as stripes, but quick to pack and unpack: the race
// detector makes work on every pixel 20 times slower.
func withPalette(w, h int, green color.NRGBA) *image.Paletted {
	side := min(w, h)
	middle := image.Rect(0, 0, side, side).Add(image.Pt((w-side)/2, (h-side)/2))
	img := image.NewPaletted(image.Rect(0, 0, w, h), color.Palette{color.NRGBA{255, 0, 0, 255}, green})
	for y := range h {
		copy(img.Pix[img.PixOffset(middle.Min.X, y):], bytes.Repeat([]byte{1}, side))
	}
	return img
}

func asPNG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var out bytes.Buffer
	encoder := png.Encoder{CompressionLevel: png.BestSpeed}
	if err := encoder.Encode(&out, img); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func asJPEG(t *testing.T, img image.Image) []byte {
	t.Helper()
	var out bytes.Buffer
	if err := jpeg.Encode(&out, img, &jpeg.Options{Quality: 100}); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

// withOrientation puts what a camera writes about the photo into a JPEG.
func withOrientation(photo []byte, value byte) []byte {
	exif := []byte("\xff\xe1\x00\x22Exif\x00\x00MM\x00\x2a\x00\x00\x00\x08\x00\x01\x01\x12\x00\x03\x00\x00\x00\x01\x00" + string(rune(value)) + "\x00\x00\x00\x00\x00\x00")
	return append(append(append([]byte{}, photo[:2]...), exif...), photo[2:]...)
}

func TestMakeSmall(t *testing.T) {
	green, glass := color.NRGBA{0, 200, 0, 255}, color.NRGBA{0, 200, 0, 100}
	for name, c := range map[string]struct {
		data   []byte
		format string
		alpha  uint32
		widths []int16 // Smaller than the image, all of them.
	}{
		"wide":            {asPNG(t, stripes(1250, 600, green)), "jpeg", 255, []int16{160, 480, 800, 1200}},
		"tall":            {asJPEG(t, stripes(600, 1200, green)), "jpeg", 255, []int16{160, 480}},
		"see-through":     {asPNG(t, stripes(900, 600, glass)), "png", 100, []int16{160, 480, 800}},
		"upright, noted":  {withOrientation(asJPEG(t, stripes(480, 240, green)), 1), "jpeg", 255, []int16{160}},
		"the largest one": {asPNG(t, withPalette(8000, 500, green)), "jpeg", 255, []int16{160, 480, 800, 1200}},
	} {
		thumb, copies, _ := makeSmall(t.Context(), c.data)
		img, format, err := image.Decode(bytes.NewReader(thumb))
		if err != nil || format != c.format || img.Bounds() != image.Rect(0, 0, thumbSide, thumbSide) {
			t.Errorf("%s: %s, %v", name, format, err)
			continue
		}
		size, _, _ := image.DecodeConfig(bytes.NewReader(c.data))
		var widths []int16
		for _, one := range copies {
			widths = append(widths, one.Width)
			whole, format, err := image.Decode(bytes.NewReader(one.Data))
			if err != nil || format != "webp" {
				t.Fatalf("%s: %d is %s, %v", name, one.Width, format, err)
			}
			width, height := int(one.Width), whole.Bounds().Dy()
			if whole.Bounds().Dx() != width || max(height*size.Width-width*size.Height, width*size.Height-height*size.Width) > 2*size.Width {
				t.Errorf("%s: %d is %v", name, one.Width, whole.Bounds())
			}
			if r, g, _, _ := whole.At(2, 2).RGBA(); r < g { // Red, outside of the square.
				t.Errorf("%s: %d has only the middle", name, one.Width)
			}
			if _, _, _, a := whole.At(width/2, height/2).RGBA(); a>>8 != c.alpha {
				t.Errorf("%s: %d is see-through by %d", name, one.Width, a>>8)
			}
		}
		if !slices.Equal(widths, c.widths) {
			t.Errorf("%s: copies of %v pixels, want %v", name, widths, c.widths)
		}
		for _, at := range []image.Point{{2, 2}, {60, 60}, {117, 117}} {
			r, g, b, a := img.At(at.X, at.Y).RGBA()
			if want := 200 * c.alpha / 255; r>>8 > 3 || g>>8+3 < want || g>>8 > want+3 || b>>8 > 3 || a>>8 != c.alpha {
				t.Errorf("%s: %v is %d %d %d %d", name, at, r>>8, g>>8, b>>8, a>>8)
			}
		}
	}

	var animation bytes.Buffer // Its first frame covers only a part.
	part := image.NewPaletted(image.Rect(300, 300, 600, 600), color.Palette{color.Black, color.White})
	if err := gif.EncodeAll(&animation, &gif.GIF{Image: []*image.Paletted{part}, Delay: []int{0}, Config: image.Config{Width: 600, Height: 600}}); err != nil {
		t.Fatal(err)
	}
	whole := asPNG(t, stripes(1200, 600, green))
	for name, data := range map[string][]byte{
		"tiny already":    asPNG(t, image.NewGray(image.Rect(0, 0, 2, 2))),
		"cut off":         whole[:len(whole)/2],
		"only a start":    whole[:16],
		"too many pixels": asPNG(t, image.NewGray(image.Rect(0, 0, 2001, 2000))),
		"turned photo":    withOrientation(asJPEG(t, stripes(1200, 600, green)), 6),
		"part of a GIF":   animation.Bytes(),
	} {
		if thumb, copies, _ := makeSmall(t.Context(), data); len(thumb)+len(copies) > 0 {
			t.Errorf("%s: %d bytes and %d copies, want the image itself", name, len(thumb), len(copies))
		}
	}
}

// slowPhoto is a small JPEG that takes minutes to unpack: a photo of 4 million
// pixels that claims to be made sharper thousands of times.
func slowPhoto() []byte {
	photo := []byte("\xff\xd8" +
		"\xff\xc2\x00\x0b\x08\x07\xd0\x07\xd0\x01\x01\x11\x00" + // Progressive, 2000 x 2000, gray.
		"\xff\xc4\x00\x14\x10\x01" + strings.Repeat("\x00", 15) + "\xe0") // The code 0 is: skip 16384 blocks and more.
	pass := "\xff\xda\x00\x08\x01\x01\x00\x01\x3f\x10" + "\x7f\xfe\xff\x00\xfc" // Skips all, twice 32767 blocks.
	return append(append(photo, strings.Repeat(pass, 100_000)...), "\xff\xd9"...)
}

func TestSmallCopiesOfHostileFile(t *testing.T) {
	t.Parallel() // It waits until makeSmall gives up.
	start := time.Now()
	if thumb, _, err := makeSmall(t.Context(), slowPhoto()); !errors.Is(err, context.DeadlineExceeded) || thumb != nil {
		t.Errorf("slow photo: %d bytes, %v", len(thumb), err)
	}
	if took := time.Since(start); took > 3*maxPreviewTime { // Room for a busy machine.
		t.Errorf("slow photo took %v", took)
	}

	image.RegisterFormat("mistake", "mistake", func(io.Reader) (image.Image, error) {
		panic("out of range")
	}, func(io.Reader) (image.Config, error) {
		return image.Config{Width: 200, Height: 200}, nil
	})
	if thumb, _, err := makeSmall(t.Context(), []byte("mistake")); err == nil || thumb != nil {
		t.Errorf("panic in a decoder: %d bytes, %v", len(thumb), err)
	}
}

func TestWebPColors(t *testing.T) {
	// Black on the left, white on the right.
	data, err := base64.StdEncoding.DecodeString("UklGRjIAAABXRUJQVlA4ICYAAABwAgCdASogABAALk02m02hJCQkBABMS0gAB7KAAP79Ny3/sdAAAA==")
	if err != nil {
		t.Fatal(err)
	}
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	if r, g, b, _ := img.At(4, 8).RGBA(); max(r, g, b)>>8 > 2 {
		t.Errorf("black is %d %d %d", r>>8, g>>8, b>>8)
	}
	if r, g, b, _ := img.At(28, 8).RGBA(); min(r, g, b)>>8 < 253 {
		t.Errorf("white is %d %d %d", r>>8, g>>8, b>>8)
	}
}
