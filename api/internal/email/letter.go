package email

import (
	"embed"
	htmltemplate "html/template"
	"strings"
	texttemplate "text/template"

	"github.com/vanthao03596/bodego/api/internal/text"
)

// letter is what an email says. The two templates only lay it out: one for mail apps that show HTML, one
// for the rest.
type letter struct {
	text.Language
	Subject     string   // Also the title of the letter itself.
	Text        []string // Paragraphs.
	OrderURL    string   // Of the page about the order. Empty when there's none.
	Lists       []list
	Sums        []row
	Total       string // Empty for an email without prices.
	TaxName     string
	TaxIncluded string // The tax in Total. Empty if there's none or it's in Sums.
	Facts       []row

	Shop     string
	WebURL   string
	CanReply bool
}

type list struct {
	Title string // Empty for the only one.
	Items []item
}

type item struct {
	Title    string
	Detail   string
	Amount   string
	ImageURL string
}

type row struct{ Name, Value string }

//go:embed letter.html letter.txt
var files embed.FS

var (
	asHTML = htmltemplate.Must(htmltemplate.ParseFS(files, "letter.html"))
	asText = texttemplate.Must(texttemplate.ParseFS(files, "letter.txt"))
)

func (l *letter) render() (html, text string, err error) {
	var h, t strings.Builder
	if err := asHTML.Execute(&h, l); err != nil {
		return "", "", err
	}
	err = asText.Execute(&t, l)
	return h.String(), t.String(), err
}
