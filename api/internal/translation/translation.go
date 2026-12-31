// Package translation puts what staff typed into the language that a customer reads, on the website and in emails.
// Package catalog is where staff translate it.
package translation

import (
	"context"
	"strings"

	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Other refuses the shop's own language: there's nothing to translate into it. It returns that one.
func Other(ctx context.Context, db rest.DB, language text.Language) (shop text.Language, err error) {
	if err := db.QueryRow(ctx, `SELECT language FROM regional_setting`).Scan(&shop); err != nil {
		return shop, err
	}
	if language == shop {
		return shop, rest.Invalid("language", msg.TranslateIntoAnotherLanguage())
	}
	return shop, nil
}

// Names collects where the names are, to look them all up at once. A nil one leaves everything in the shop's
// language.
type Names struct {
	language text.Language

	kinds, names []string
	words        []*string
	variants     []variant

	ids         []int64
	titles      []*string
	described   int64
	description *string

	articles []int64
	htmls    []*string
}

type variant struct {
	title *string
	parts []string
}

// between is what stands between the option values in the title of a variant.
const between = " / "

// Into another language than the shop's. In that one there is nothing to look up, and the result is nil.
func Into(language, shop text.Language) *Names {
	if language == shop {
		return nil
	}
	return &Names{language: language}
}

// Word is a name of one of the kinds in package catalog.
func (n *Names) Word(kind string, name *string) {
	if n != nil && name != nil && *name != "" {
		n.kinds, n.names, n.words = append(n.kinds, kind), append(n.names, *name), append(n.words, name)
	}
}

// Variant is the title of one, such as "Đen / M".
func (n *Names) Variant(title *string) {
	if n == nil {
		return
	}
	v := variant{title, strings.Split(*title, between)}
	for i := range v.parts {
		n.Word("option", &v.parts[i])
	}
	n.variants = append(n.variants, v)
}

// Product is the title of one, also in an order: there it stays when the product has another name by now.
func (n *Names) Product(id int64, title *string) {
	if n != nil && id != 0 {
		n.ids, n.titles = append(n.ids, id), append(n.titles, title)
	}
}

// Description is the one of a product whose title is wanted too. There can be only one.
func (n *Names) Description(id int64, html *string) {
	if n != nil {
		n.described, n.description = id, html
	}
}

// Article is a block of the website.
func (n *Names) Article(block int64, html *string) {
	if n != nil {
		n.articles, n.htmls = append(n.articles, block), append(n.htmls, html)
	}
}

// Apply looks everything up. What has no translation stays as it is.
func (n *Names) Apply(ctx context.Context, db rest.DB) error {
	if n == nil {
		return nil
	}
	type found struct{ Kind, Name, Text string }
	words, err := rest.Rows[found](ctx, db, `SELECT t.kind, t.name, t.text FROM (SELECT DISTINCT kind, name FROM unnest($2::text[], $3::text[]) u (kind, name)) w
		JOIN word_translation t ON t.language = $1 AND t.kind = w.kind AND md5(t.name) = md5(w.name)`, n.language, n.kinds, n.names)
	if err != nil {
		return err
	}
	say := make(map[[2]string]string, len(words))
	for _, w := range words {
		say[[2]string{w.Kind, w.Name}] = w.Text
	}
	for i, word := range n.words {
		if own, ok := say[[2]string{n.kinds[i], n.names[i]}]; ok {
			*word = own
		}
	}
	for _, v := range n.variants {
		*v.title = strings.Join(v.parts, between)
	}

	type product struct {
		ID                         int64
		Original, Title, Described string
	}
	products, err := rest.Rows[product](ctx, db, `SELECT p.id, p.title AS original, t.title, CASE WHEN p.id = $3 THEN t.description ELSE '' END AS described
		FROM product_translation t JOIN product p ON p.id = t.product_id WHERE t.language = $1 AND t.product_id = ANY ($2)`, n.language, n.ids, n.described)
	if err != nil {
		return err
	}
	own := make(map[int64]product, len(products))
	for _, p := range products {
		own[p.ID] = p
	}
	for i, title := range n.titles {
		if p := own[n.ids[i]]; p.Title != "" && p.Original == *title {
			*title = p.Title
		}
	}
	if p := own[n.described]; p.Described != "" {
		*n.description = p.Described
	}
	return n.applyArticles(ctx, db)
}

func (n *Names) applyArticles(ctx context.Context, db rest.DB) error {
	if len(n.articles) == 0 {
		return nil
	}
	type article struct {
		BlockID int64
		HTML    string `db:"html"`
	}
	found, err := rest.Rows[article](ctx, db, `SELECT block_id, html FROM article_translation WHERE language = $1 AND block_id = ANY ($2)`, n.language, n.articles)
	for _, a := range found {
		for i, id := range n.articles {
			if id == a.BlockID {
				*n.htmls[i] = a.HTML
			}
		}
	}
	return err
}
