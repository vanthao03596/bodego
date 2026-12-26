package demo

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"strings"
)

type point struct{ x, y float64 }

// shapes are the outlines of the products, on a 100 by 100 field.
var shapes = map[string][]point{
	"shirt":    {{36, 20}, {43, 26}, {57, 26}, {64, 20}, {86, 34}, {77, 50}, {69, 45}, {69, 82}, {31, 82}, {31, 45}, {23, 50}, {14, 34}},
	"trousers": {{34, 16}, {66, 16}, {72, 86}, {56, 86}, {50, 38}, {44, 86}, {28, 86}},
	"shorts":   {{32, 28}, {68, 28}, {76, 72}, {54, 72}, {50, 50}, {46, 72}, {24, 72}},
	"dress":    {{40, 14}, {45, 21}, {55, 21}, {60, 14}, {64, 38}, {60, 46}, {78, 86}, {22, 86}, {40, 46}, {36, 38}},
	"bag":      {{24, 40}, {37, 40}, {39, 18}, {61, 18}, {63, 40}, {76, 40}, {80, 84}, {20, 84}},
	"cap":      {{24, 58}, {28, 40}, {40, 30}, {56, 30}, {68, 40}, {72, 54}, {90, 62}, {88, 67}, {70, 63}, {24, 63}},
	"belt":     {{10, 44}, {78, 44}, {90, 50}, {78, 56}, {10, 56}},
	"socks":    {{42, 14}, {62, 14}, {62, 58}, {58, 68}, {36, 84}, {24, 80}, {24, 70}, {42, 54}},
}

var paints = map[string]color.RGBA{
	"Trắng": {250, 250, 248, 255}, "Đen": {38, 40, 46, 255}, "Xám": {140, 146, 155, 255}, "Be": {205, 183, 148, 255},
	"Navy": {38, 56, 96, 255}, "Xanh đậm": {45, 72, 112, 255}, "Rêu": {92, 106, 70, 255}, "Kem": {240, 226, 196, 255}, "Nâu": {118, 76, 46, 255},
}

func shape(title string) string {
	for _, s := range []struct{ prefix, name string }{
		{"Quần short", "shorts"}, {"Quần", "trousers"}, {"Váy", "dress"}, {"Đầm", "dress"}, {"Mũ", "cap"}, {"Túi", "bag"}, {"Tất", "socks"}, {"Thắt", "belt"},
	} {
		if strings.HasPrefix(title, s.prefix) {
			return s.name
		}
	}
	return "shirt"
}

// picture draws a product, so the demo shop needs no photos.
func picture(title, paint string) ([]byte, error) {
	const size, samples = 480, 3
	fill, ok := paints[paint]
	if !ok {
		fill = color.RGBA{96, 128, 160, 255}
	}
	back := color.RGBA{226, 230, 236, 255}
	outline := shapes[shape(title)]
	img := image.NewRGBA(image.Rect(0, 0, size, size))
	for y := range size {
		for x := range size {
			// The share of the pixel inside the outline gives smooth edges.
			hits := 0
			for i := range samples * samples {
				px := (float64(x) + (float64(i%samples)+.5)/samples) * 100 / size
				py := (float64(y) + (float64(i/samples)+.5)/samples) * 100 / size
				if inside(outline, px, py) {
					hits++
				}
			}
			mix := func(from, to uint8) uint8 {
				return uint8((int(from)*(samples*samples-hits) + int(to)*hits) / (samples * samples)) //nolint:gosec // Between two uint8.
			}
			img.SetRGBA(x, y, color.RGBA{mix(back.R, fill.R), mix(back.G, fill.G), mix(back.B, fill.B), 255})
		}
	}
	var out bytes.Buffer
	err := png.Encode(&out, img)
	return out.Bytes(), err
}

func inside(outline []point, x, y float64) bool {
	in := false
	for i, a := range outline {
		b := outline[(i+1)%len(outline)]
		if (a.y > y) != (b.y > y) && x < (b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x {
			in = !in
		}
	}
	return in
}
