package storefront

import (
	"context"

	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/translation"
)

// names is for what staff typed, in the language of the page.
func (s *service) names(ctx context.Context) (*translation.Names, error) {
	asked := text.Asked(ctx)
	if asked == "" {
		return nil, nil
	}
	shop, err := s.shopLanguage(ctx)
	return translation.Into(asked, shop), err
}

func translateSwatches(names *translation.Names, kind string, list []Swatch) {
	for i := range list {
		names.Word(kind, &list[i].Label)
	}
}

func translateFacets(names *translation.Names, list []Facet) {
	for i := range list {
		facet, kind := &list[i], "option"
		if facet.Spec {
			kind = "spec"
		}
		names.Word(kind, &facet.Label)
		if facet.Display != "boolean" {
			translateSwatches(names, kind, facet.Values)
		}
	}
}

func translateBlocks(names *translation.Names, list []Block) {
	for i := range list {
		names.Word("banner", &list[i].Title)
		names.Word("banner", &list[i].Body)
		names.Word("banner", &list[i].Button)
		if list[i].HTML != nil {
			names.Article(list[i].ID, list[i].HTML)
		}
		for j := range list[i].Banners {
			b := &list[i].Banners[j]
			names.Word("banner", &b.Title)
			names.Word("banner", &b.Body)
			names.Word("banner", &b.Button)
		}
		for j := range list[i].Items {
			x := &list[i].Items[j]
			if list[i].Type == "questions" {
				names.Word("banner", &x.Title)
			}
			names.Word("banner", &x.Body)
			names.Word("banner", &x.Detail)
		}
		if shelf := list[i].Shelf; shelf != nil {
			if shelf.Place != nil {
				names.Word("collection", &shelf.Place.Title)
			}
			translateCards(names, shelf.Items)
		}
	}
}

func translateCards(names *translation.Names, list []Card) {
	if names == nil {
		return
	}
	for i := range list {
		card := &list[i]
		names.Product(card.ID, &card.Title)
		if card.ColorOption != nil {
			names.Word("option", &card.ColorOption.Label)
		}
		for j := range card.Colors {
			names.Word("option", &card.Colors[j].Label)
		}
		card.ImageAlt = "" // The website says the title instead.
	}
}

// translateProduct is for everything on its page.
func translateProduct(names *translation.Names, p *Product) {
	if names == nil {
		return
	}
	names.Product(p.ID, &p.Title)
	names.Description(p.ID, &p.Description)
	names.Word("category", p.Category)
	for i := range p.Images {
		p.Images[i].Alt = "" // As in cards.
	}
	for i := range p.Options {
		names.Word("option", &p.Options[i].Label)
		translateSwatches(names, "option", p.Options[i].Values)
	}
	for g := range p.Specs {
		group := &p.Specs[g]
		names.Word("spec", &group.Name)
		for i := range group.Specs {
			spec := &group.Specs[i]
			names.Word("spec", &spec.Name)
			names.Word("spec", spec.Unit)
			for j := range spec.Values {
				names.Word("spec", &spec.Values[j])
			}
		}
	}
	translateCards(names, p.Related)
	translateReviews(names, p.Reviews.Items)
}

// translateOrder is for everything on its page.
func translateOrder(names *translation.Names, o *Order) {
	names.Word("delivery", &o.ShippingName)
	for i := range o.Lines {
		names.Product(o.Lines[i].ProductID, &o.Lines[i].Title)
		names.Variant(&o.Lines[i].VariantTitle)
	}
	for i := range o.Returnable {
		item := &o.Returnable[i]
		names.Product(item.ProductID, &item.Title)
		names.Variant(&item.VariantTitle)
		for j := range item.Swaps {
			names.Variant(&item.Swaps[j].Title)
		}
	}
	for i := range o.Reviewable {
		item := &o.Reviewable[i]
		names.Product(item.ProductID, &item.Title)
		for j := range item.Variants {
			names.Variant(&item.Variants[j])
		}
	}
	for _, r := range o.Returns {
		for _, items := range [][]ReturnedItem{r.Items, r.Exchange} {
			for i := range items {
				names.Product(items[i].ProductID, &items[i].Title)
				names.Variant(&items[i].VariantTitle)
			}
		}
	}
}
