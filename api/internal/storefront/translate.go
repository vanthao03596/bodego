package storefront

import (
	"context"
	"strings"

	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// translation puts what staff typed into the language of the page: package catalog has where they translate it.
// It collects where the names are, to look them all up at once. A nil one leaves everything in the shop's language.
type translation struct {
	service  *service
	language text.Language

	kinds, names []string
	words        []*string
	variants     []variantName

	ids         []int64
	titles      []*string
	described   int64
	description *string
}

type variantName struct {
	title *string
	parts []string
}

// between is what stands between the option values in the title of a variant.
const between = " / "

// translation is nil when the page is in the shop's own language.
func (s *service) translation(ctx context.Context) (*translation, error) {
	asked := text.Asked(ctx)
	if asked == "" {
		return nil, nil
	}
	shop, err := s.shopLanguage(ctx)
	if err != nil || shop == asked {
		return nil, err
	}
	return &translation{service: s, language: asked}, nil
}

// word is a name of one of the kinds in package catalog.
func (t *translation) word(kind string, name *string) {
	if t != nil && name != nil && *name != "" {
		t.kinds, t.names, t.words = append(t.kinds, kind), append(t.names, *name), append(t.words, name)
	}
}

func (t *translation) swatches(kind string, list []Swatch) {
	for i := range list {
		t.word(kind, &list[i].Label)
	}
}

// variant is the title of one, such as "Đen / M".
func (t *translation) variant(title *string) {
	if t == nil {
		return
	}
	v := variantName{title, strings.Split(*title, between)}
	for i := range v.parts {
		t.word("option", &v.parts[i])
	}
	t.variants = append(t.variants, v)
}

// product is the title of one, also in an order: there it stays when the product has another name by now.
func (t *translation) product(id int64, title *string) {
	if t != nil && id != 0 {
		t.ids, t.titles = append(t.ids, id), append(t.titles, title)
	}
}

func (t *translation) cards(list []Card) {
	if t == nil {
		return
	}
	for i := range list {
		card := &list[i]
		t.product(card.ID, &card.Title)
		t.swatches("option", card.Colors)
		card.ImageAlt = "" // The website says the title instead.
	}
}

// whole is everything on the page of a product.
func (t *translation) whole(p *Product) {
	if t == nil {
		return
	}
	t.product(p.ID, &p.Title)
	t.described, t.description = p.ID, &p.Description
	t.word("category", p.Category)
	for i := range p.Images {
		p.Images[i].Alt = "" // As in cards.
	}
	for i := range p.Options {
		t.word("option", &p.Options[i].Label)
		t.swatches("option", p.Options[i].Values)
	}
	for g := range p.Specs {
		group := &p.Specs[g]
		t.word("spec", &group.Name)
		for i := range group.Specs {
			spec := &group.Specs[i]
			t.word("spec", &spec.Name)
			t.word("spec", spec.Unit)
			for j := range spec.Values {
				t.word("spec", &spec.Values[j])
			}
		}
	}
	t.cards(p.Related)
}

// order is everything on the page of an order.
func (t *translation) order(o *Order) {
	if t == nil {
		return
	}
	t.word("delivery", &o.ShippingName)
	for i := range o.Lines {
		t.product(o.Lines[i].ProductID, &o.Lines[i].Title)
		t.variant(&o.Lines[i].VariantTitle)
	}
	for i := range o.Returnable {
		item := &o.Returnable[i]
		t.product(item.ProductID, &item.Title)
		t.variant(&item.VariantTitle)
		for j := range item.Swaps {
			t.variant(&item.Swaps[j].Title)
		}
	}
	for _, r := range o.Returns {
		for _, items := range [][]ReturnedItem{r.Items, r.Exchange} {
			for i := range items {
				t.product(items[i].ProductID, &items[i].Title)
				t.variant(&items[i].VariantTitle)
			}
		}
	}
}

// apply looks everything up. What has no translation stays as it is.
func (t *translation) apply(ctx context.Context) error {
	if t == nil {
		return nil
	}
	type found struct{ Kind, Name, Text string }
	words, err := rest.Rows[found](ctx, t.service.pool, `SELECT t.kind, t.name, t.text FROM (SELECT DISTINCT kind, name FROM unnest($2::text[], $3::text[]) u (kind, name)) w
		JOIN word_translation t ON t.language = $1 AND t.kind = w.kind AND md5(t.name) = md5(w.name)`, t.language, t.kinds, t.names)
	if err != nil {
		return err
	}
	say := make(map[[2]string]string, len(words))
	for _, w := range words {
		say[[2]string{w.Kind, w.Name}] = w.Text
	}
	for i, word := range t.words {
		if own, ok := say[[2]string{t.kinds[i], t.names[i]}]; ok {
			*word = own
		}
	}
	for _, v := range t.variants {
		*v.title = strings.Join(v.parts, between)
	}

	type product struct {
		ID                         int64
		Original, Title, Described string
	}
	products, err := rest.Rows[product](ctx, t.service.pool, `SELECT p.id, p.title AS original, t.title, CASE WHEN p.id = $3 THEN t.description ELSE '' END AS described
		FROM product_translation t JOIN product p ON p.id = t.product_id WHERE t.language = $1 AND t.product_id = ANY ($2)`, t.language, t.ids, t.described)
	if err != nil {
		return err
	}
	own := make(map[int64]product, len(products))
	for _, p := range products {
		own[p.ID] = p
	}
	for i, title := range t.titles {
		if p := own[t.ids[i]]; p.Title != "" && p.Original == *title {
			*title = p.Title
		}
	}
	if p := own[t.described]; p.Described != "" {
		*t.description = p.Described
	}
	return nil
}
