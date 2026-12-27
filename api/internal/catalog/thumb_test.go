package catalog

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/color"
	"image/draw"
	"image/gif"
	"image/jpeg"
	"image/png"
	"testing"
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

func TestMakeThumb(t *testing.T) {
	green, glass := color.NRGBA{0, 200, 0, 255}, color.NRGBA{0, 200, 0, 100}
	for name, c := range map[string]struct {
		data   []byte
		format string
		alpha  uint32
	}{
		"wide":            {asPNG(t, stripes(1200, 600, green)), "jpeg", 255},
		"tall":            {asJPEG(t, stripes(600, 1200, green)), "jpeg", 255},
		"see-through":     {asPNG(t, stripes(900, 600, glass)), "png", 100},
		"upright, noted":  {withOrientation(asJPEG(t, stripes(1200, 600, green)), 1), "jpeg", 255},
		"the largest one": {asPNG(t, stripes(2000, 2000, green)), "jpeg", 255},
	} {
		thumb := makeThumb(c.data)
		img, format, err := image.Decode(bytes.NewReader(thumb))
		if err != nil || format != c.format || img.Bounds() != image.Rect(0, 0, thumbSide, thumbSide) {
			t.Errorf("%s: %s, %v", name, format, err)
			continue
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
		if thumb := makeThumb(data); thumb == nil || len(thumb) > 0 {
			t.Errorf("%s: %d bytes, want the image itself", name, len(thumb))
		}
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
	fullRange(img)
	if r, g, b, _ := img.At(4, 8).RGBA(); max(r, g, b)>>8 > 2 {
		t.Errorf("black is %d %d %d", r>>8, g>>8, b>>8)
	}
	if r, g, b, _ := img.At(28, 8).RGBA(); min(r, g, b)>>8 < 253 {
		t.Errorf("white is %d %d %d", r>>8, g>>8, b>>8)
	}
}
