package richtext

import (
	"testing"
	"uuid"
)

const one, two, gone = "11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333"

func image(id string) string { return `<img src="/images/` + id + `" alt="Vải"/>` }

func TestWithImages(t *testing.T) {
	now := map[uuid.UUID]uuid.UUID{uuid.MustParse(one): uuid.MustParse(two), uuid.MustParse(two): uuid.MustParse(two)}
	for text, want := range map[string]string{
		`<p>Một</p>`: `<p>Một</p>`,
		`<p>A</p><figure data-width="50">` + image(one) + `<figcaption>Kho</figcaption></figure><p>B</p>`: `<p>A</p><figure data-width="50">` + image(two) + `<figcaption>Kho</figcaption></figure><p>B</p>`,
		`<p>A</p><figure>` + image(gone) + `<figcaption>Kho</figcaption></figure><p>B</p>` + image(two):   `<p>A</p><p>B</p>` + image(two),
		image(gone): ``,
	} {
		if got := WithImages(text, now); got != want {
			t.Errorf("%s\n got %s\nwant %s", text, got, want)
		}
	}
}

func TestLinks(t *testing.T) {
	for address, stays := range map[string]bool{
		"https://a.vn/b?c=1": true, "mailto:a@b.vn": true, "tel:0901": true, "/": true, "/trang/chon-co#nguc": true,
		"//a.vn": false, `/\a.vn`: false, "javascript:x()": false, "data:text/html,x": false, "trang": false,
	} {
		want := "x"
		if stays {
			want = `<a href="` + address + `" rel="nofollow">x</a>`
		}
		if got := Clean(`<a href="` + address + `">x</a>`); got != want {
			t.Errorf("%s: %s", address, got)
		}
	}
}

func TestTables(t *testing.T) {
	for text, want := range map[string]string{
		`<table><tbody><tr><th><p>Cỡ</p></th></tr><tr><td colspan="2"><p>S</p></td></tr></tbody></table>`:                                                                                              `<table><tbody><tr><th><p>Cỡ</p></th></tr><tr><td colspan="2"><p>S</p></td></tr></tbody></table>`,
		`<table border="1" style="width:9px"><colgroup><col width="9"></colgroup><thead><tr><th scope="col" onclick="x()">Cỡ</th></tr></thead><tr><td colspan="1" rowspan="65000">S</td></tr></table>`: `<table><tbody><tr><th>Cỡ</th></tr><tr><td>S</td></tr></tbody></table>`,
		// Without the end of the table, or of anything.
		`<p>A</p><table><tr><td><strong>S`:   `<p>A</p><table><tbody><tr><td><strong>S</strong></td></tr></tbody></table>`,
		`<td>S</td></table><p>A &amp; B</p>`: `S<p>A &amp; B</p>`,
	} {
		if got := Clean(text); got != want {
			t.Errorf("%s\n got %s\nwant %s", text, got, want)
		}
		if got := Clean(Clean(text)); got != Clean(text) {
			t.Errorf("%s changes when it's saved again: %s", text, got)
		}
	}
}

func TestIsEmpty(t *testing.T) {
	for text, want := range map[string]bool{
		``: true, `<p></p>`: true, `<p> &nbsp;<br/></p>`: true, `<p>&lt;</p>`: false, `<h2>Vải</h2>`: false, image(one): false,
	} {
		if got := IsEmpty(text); got != want {
			t.Errorf("%q: %v", text, got)
		}
	}
	if got, want := Plain(`<h2>Đổi &amp; trả</h2><p>Trong <strong>7</strong> ngày</p><figure data-w`), "Đổi & trả Trong 7 ngày"; got != want {
		t.Errorf("got %q, want %q", got, want)
	}
}
