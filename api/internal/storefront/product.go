package storefront

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// Place is somewhere products are listed: a category or a collection.
type Place struct {
	Slug    string     `json:"slug"`
	Title   string     `json:"title"`
	ImageID *uuid.UUID `json:"imageId" doc:"Of the product in it that sells best."`
}

// Delivery is a way to deliver, at the price for a small order.
type Delivery struct {
	Name     string `json:"name"`
	Price    int64  `json:"price"`
	FreeFrom *int64 `json:"freeFrom" doc:"Free for orders of this much."`
	MinDays  *int64 `json:"minDays"`
	MaxDays  *int64 `json:"maxDays"`
}

// Look is what staff chose for the website.
type Look struct {
	Logo        *Logo    `json:"logo" doc:"Null: the website writes the shop's name."`
	BrandColor  string   `json:"brandColor" doc:"Of buttons, bars and links, such as #2b3a63."`
	GroundColor string   `json:"groundColor" doc:"Behind everything: a light one."`
	Fonts       string   `json:"fonts" enum:"modern,plain,classic,elegant,soft"`
	Banners     []Banner `json:"banners" nullable:"false" doc:"At the top of the home page."`
}

// Logo is an image, at /images/{id}, with its size in pixels.
type Logo struct {
	ID     uuid.UUID `json:"id"`
	Width  *int      `json:"width"`
	Height *int      `json:"height"`
}

// Banner is a large picture that leads somewhere.
type Banner struct {
	Layout       string     `json:"layout" enum:"split,picture" doc:"split: the texts are beside the image. picture: they are in it already, and the title says what it shows."`
	ImageID      uuid.UUID  `json:"imageId"`
	PhoneImageID *uuid.UUID `json:"phoneImageId" doc:"For phones, if that's another one."`
	Title        string     `json:"title"`
	Body         string     `json:"body"`
	Button       string     `json:"button" doc:"Empty: the website says it its own way."`
	Link         string     `json:"link" enum:"none,all,newest,category,collection,product" doc:"none also if what it led to isn't on sale now."`
	Slug         string     `json:"slug" doc:"Of the category, collection or product."`
}

// Shop is what every page shows, such as the menu.
type Shop struct {
	Country        string        `json:"country" doc:"ISO 3166-1, where the shop is."`
	Language       text.Language `json:"language" doc:"What it talks to its customers in."`
	Locale         string        `json:"locale" doc:"How that country writes numbers, as a language tag."`
	Currency       string        `json:"currency"`
	CurrencyDigits int           `json:"currencyDigits" doc:"How many decimals an amount has. The API counts in the smallest unit."`
	TaxName        string        `json:"taxName" doc:"What the shop calls its tax, such as VAT."`
	TaxIncluded    bool          `json:"taxIncluded" doc:"Whether the prices include tax."`
	TaxAdded       bool          `json:"taxAdded" doc:"Whether tax is added to the prices at checkout. Neither: there is none."`
	Timezone       string        `json:"timezone" doc:"An IANA name: the website shows times in it, wherever the customer is."`
	DateFormat     string        `json:"dateFormat" enum:"dd/MM/yyyy,MM/dd/yyyy,dd.MM.yyyy,dd-MM-yyyy,yyyy-MM-dd"`
	TimeFormat     string        `json:"timeFormat" enum:"24h,12h"`
	PaymentMethods []string      `json:"paymentMethods" nullable:"false" enum:"cod,bank_transfer,online" doc:"How customers can pay. Empty if they can't order now."`
	PayWithin      int64         `json:"payWithin" doc:"Minutes to pay in advance before the order is cancelled. 0 if it never is."`
	ReturnDays     int64         `json:"returnDays" doc:"Whole days to return something after getting it. 0 if the shop promises nothing."`
	ReturnsOnline  bool          `json:"returnsOnline" doc:"Whether customers can ask for that on the page of their order."`
	Emails         bool          `json:"emails" doc:"Whether customers who leave an email address hear about their order there."`
	Categories     []Place       `json:"categories" nullable:"false"`
	Collections    []Place       `json:"collections" nullable:"false"`
	Deliveries     []Delivery    `json:"deliveries" nullable:"false" doc:"Within its country, the cheapest first."`
	Look           Look          `json:"look"`
}

// Swatch is a value of an option, with what it looks like if it's a color.
type Swatch struct {
	Name  string  `json:"name" doc:"The same in every language: what variants and filters call it."`
	Label string  `json:"label" doc:"In the language of the page."`
	Hex   *string `json:"hex"`
	Hex2  *string `json:"hex2" doc:"The other half of a two-colored one."`
}

// Color is one that a product comes in.
type Color struct {
	Swatch
	ImageID     *uuid.UUID `json:"imageId" doc:"Of the first variant in it that has one."`
	NextImageID *uuid.UUID `json:"nextImageId" doc:"The one after that, if the variant has several."`
	SoldOut     bool       `json:"soldOut"`
}

// ColorOption is the option that the colors of a card are the values of.
type ColorOption struct {
	Label   string `json:"label" doc:"In the language of the page."`
	Display string `json:"display" enum:"color,image" doc:"Whether customers know a value by its color or by its photo."`
}

// Card is a product in a list.
type Card struct {
	ID             int64        `json:"id"`
	Handle         string       `json:"handle"`
	Title          string       `json:"title"`
	Price          int64        `json:"price" doc:"Of the cheapest variant."`
	CompareAtPrice *int64       `json:"compareAtPrice"`
	Ranges         bool         `json:"ranges" doc:"Whether other variants cost more."`
	ImageID        *uuid.UUID   `json:"imageId"`
	NextImageID    *uuid.UUID   `json:"nextImageId" doc:"Another one of the same, for a product without colors: with them it could show the wrong one."`
	ImageAlt       string       `json:"imageAlt"`
	ColorOption    *ColorOption `json:"colorOption" doc:"Its first option that is a color, or else the first that is shown as photos."`
	Colors         []Color      `json:"colors" nullable:"false" doc:"The values of that option."`
	SoldOut        bool         `json:"soldOut"`
	Photos         int          `json:"photos" doc:"How many it has. With the options, it tells what its page will look like."`
	Options        int          `json:"options" doc:"How many options there are to choose from."`
}

// Facet is an option or a spec to filter by.
type Facet struct {
	Name    string   `json:"name" doc:"The same in every language."`
	Label   string   `json:"label" doc:"In the language of the page."`
	Spec    bool     `json:"spec" doc:"It describes the products, and isn't chosen when buying."`
	Display string   `json:"display" enum:"buttons,color,image,boolean" doc:"The values of a boolean are yes and no, in every language."`
	Values  []Swatch `json:"values" nullable:"false"`
	Useful  bool     `json:"useful" doc:"Whether choosing narrows the list down. A single value doesn't, unless it's a yes: the other products don't have it."`
}

// Listing is one page of products.
type Listing struct {
	Title     string  `json:"title" doc:"Of the category or collection. Empty for all products."`
	Items     []Card  `json:"items" nullable:"false"`
	Total     int     `json:"total"`
	PageCount int     `json:"pageCount"`
	Facets    []Facet `json:"facets" nullable:"false" doc:"The options and then the specs of everything listed here, whatever is chosen already."`
}

// Image is a picture of a product, at /images/{id}.
type Image struct {
	ID  uuid.UUID `json:"id"`
	Alt string    `json:"alt"`
}

// Option is something to choose, such as a size.
type Option struct {
	Name    string   `json:"name" doc:"The same in every language."`
	Label   string   `json:"label" doc:"In the language of the page."`
	Display string   `json:"display" enum:"buttons,dropdown,color,image"`
	Values  []Swatch `json:"values" nullable:"false"`
}

// Variant is one combination of option values.
type Variant struct {
	ID             int64       `json:"id"`
	OptionValues   []string    `json:"optionValues" nullable:"false" doc:"Their names, in the order of options."`
	Price          int64       `json:"price"`
	CompareAtPrice *int64      `json:"compareAtPrice"`
	ImageIDs       []uuid.UUID `json:"imageIds" nullable:"false" doc:"Of the product's images, the ones of this variant."`
	Available      int64       `json:"available" doc:"The most one order can have, up to 10. 0 when sold out."`
}

// SpecGroup is a part of the table of specs.
type SpecGroup struct {
	Name  string `json:"name" doc:"Empty for what isn't in the template of the category."`
	Specs []Spec `json:"specs" nullable:"false"`
}

// Spec is one line of the table. One of values, number and yes has what to show.
type Spec struct {
	Name      string   `json:"name"`
	Highlight bool     `json:"highlight" doc:"Among the most important ones."`
	Values    []string `json:"values" nullable:"false" doc:"What was chosen, or a text."`
	Number    *float64 `json:"number"`
	Unit      *string  `json:"unit"`
	Yes       *bool    `json:"yes"`
}

// Product is everything about a product.
type Product struct {
	ID           int64       `json:"id"`
	Handle       string      `json:"handle"`
	Title        string      `json:"title"`
	Description  string      `json:"description" doc:"HTML that is safe to show as is."`
	Category     *string     `json:"category"`
	CategorySlug *string     `json:"categorySlug"`
	Images       []Image     `json:"images" nullable:"false"`
	Options      []Option    `json:"options" nullable:"false"`
	Variants     []Variant   `json:"variants" nullable:"false"`
	Specs        []SpecGroup `json:"specs" nullable:"false" doc:"Only what is filled in."`
	Related      []Card      `json:"related" nullable:"false" db:"-" doc:"Popular ones from other categories."`
}

// categories are all of them, with their address: "Váy đầm" is vay-dam. Another one with the same letters, or one
// without any, such as 日本, has its ID in it.
const categories = `(SELECT id, name, own, CASE WHEN bare = '' OR row_number() OVER (PARTITION BY bare ORDER BY id) > 1 THEN own ELSE bare END AS slug
	FROM (SELECT id, name, bare, concat_ws('-', nullif(bare, ''), id) AS own
	      FROM (SELECT id, name, trim(both '-' from regexp_replace(search_text(name), '[^a-z0-9]+', '-', 'g')) AS bare FROM category) x) x)`

// specGroups are the specs of product "p", in the order of its category's template. What the
// template doesn't have comes last, and then what only this product has.
const specGroups = `(SELECT coalesce(json_agg(json_build_object('name', g.name, 'specs', g.specs) ORDER BY g.position), '[]') FROM (
	SELECT l.group_name AS name, min(l.position) AS position,
	       json_agg(json_build_object('name', l.name, 'highlight', l.highlight, 'values', l.values, 'number', l.number, 'unit', l.unit, 'yes', l.yes) ORDER BY l.position, l.name) AS specs
	FROM (
	  SELECT coalesce(t.group_name, '') AS group_name, coalesce(t.position, 1000000) AS position, s.name, coalesce(t.highlight, false) AS highlight, s.unit, min(x.number) AS number, bool_and(x.yes) AS yes,
	         coalesce(json_agg(coalesce(v.name, x.text) ORDER BY v.position, v.id) FILTER (WHERE coalesce(v.name, x.text) IS NOT NULL), '[]') AS values
	  FROM product_spec x JOIN spec s ON s.id = x.spec_id LEFT JOIN spec_value v ON v.id = x.value_id LEFT JOIN category_spec t ON t.category_id = p.category_id AND t.spec_id = s.id
	  WHERE x.product_id = p.id GROUP BY s.id, t.group_name, t.position, t.highlight
	  UNION ALL
	  SELECT '', 1000001, key, false, NULL, NULL, NULL, json_build_array(value) FROM jsonb_each_text(p.attributes) WHERE value <> '') l
	GROUP BY l.group_name) g)`

// specValues are the values of the specs that customers can filter by, of all products.
const specValues = `SELECT x.product_id, s.id AS spec_id, s.name, coalesce(v.name, CASE WHEN x.yes THEN 'yes' ELSE 'no' END) AS value, coalesce(v.position, CASE WHEN x.yes THEN 0 ELSE 1 END) AS rank, x.yes
	FROM product_spec x JOIN spec s ON s.id = x.spec_id LEFT JOIN spec_value v ON v.id = x.value_id WHERE s.filter AND s.type IN ('choice', 'choices', 'boolean')`

// available is the most of a variant "v" with item "i" that one location can send.
const available = `CASE WHEN i.tracked AND NOT v.oversell THEN
	greatest(0, (SELECT coalesce(max(s.available), 0) FROM stock_level s WHERE s.inventory_item_id = i.id)) END`

// cards selects every product on sale on @channel. It joins the prices, totals and sales of everything,
// which takes far less work than looking them up for each product.
const cards = `
	SELECT p.id, p.handle, p.title, p.category_id, v.price, CASE WHEN v.compare_at > v.price THEN v.compare_at END AS compare_at_price, v.ranges, m.image_id, coalesce(m.alt, '') AS image_alt,
	       v.sold_out, b.publish_at AS since,
	       coalesce(n.sold, 0) AS sold
	FROM product p
	JOIN product_publication b ON b.product_id = p.id AND b.channel_id = @channel AND b.publish_at <= now()
	JOIN (
	  SELECT x.product_id, (array_agg(x.price ORDER BY x.price, x.position, x.id))[1] AS price, (array_agg(x.compare_at_price ORDER BY x.price, x.position, x.id))[1] AS compare_at,
	         max(x.price) > min(x.price) AS ranges, bool_and(x.available = 0) IS TRUE AS sold_out
	  FROM (SELECT (v).product_id, (v).id, (v).position, (v).compare_at_price, price,
	               CASE WHEN i.tracked AND NOT (v).oversell THEN greatest(0, coalesce(s.available, 0)) ELSE 1 END AS available
	        FROM variant_prices(1, @currency, @channel, NULL) r (v, price) JOIN inventory_item i ON i.id = (v).inventory_item_id
	        LEFT JOIN (SELECT inventory_item_id, max(available) AS available FROM stock_level GROUP BY inventory_item_id) s ON s.inventory_item_id = i.id) x
	  GROUP BY x.product_id) v ON v.product_id = p.id
	LEFT JOIN LATERAL (SELECT image_id, alt FROM product_image WHERE product_id = p.id ORDER BY position LIMIT 1) m ON true
	LEFT JOIN (SELECT l.product_id, sum(l.quantity) AS sold FROM orders o JOIN order_line l ON l.order_id = o.id
	           WHERE o.cancelled_at IS NULL AND o.created_at > now() - interval '60 days' GROUP BY l.product_id) n ON n.product_id = p.id
	WHERE p.status = 'active' AND v.price IS NOT NULL`

// colorOption is the option of "card" that the card shows the values of.
const colorOption = `SELECT id, name, display FROM product_option WHERE product_id = card.id AND display IN ('color', 'image')
	ORDER BY display = 'image', position, id LIMIT 1`

// cardColumns are what a Card needs of "card", which has the products of cards. The colors are only looked up here,
// for the products that are shown.
const cardColumns = `card.id, handle, title, price, compare_at_price, ranges, image_id, image_alt, sold_out,
	(SELECT m.image_id FROM product_image m WHERE m.product_id = card.id AND m.image_id <> card.image_id
	   AND NOT EXISTS (` + colorOption + `)
	   AND NOT EXISTS (SELECT 1 FROM product_variant v WHERE v.product_id = card.id AND m.image_id = ANY (v.image_ids))
	 ORDER BY m.position LIMIT 1) AS next_image_id,
	(SELECT count(*) FROM product_image WHERE product_id = card.id) AS photos,
	(SELECT count(*) FROM product_option WHERE product_id = card.id) AS options,
	(SELECT json_build_object('label', name, 'display', display) FROM (` + colorOption + `) o) AS color_option,
	(SELECT coalesce(json_agg(json_build_object('name', x.name, 'label', x.name, 'hex', k.hex, 'hex2', k.hex2, 'imageId', s.image_id, 'nextImageId', s.next_image_id, 'soldOut', s.available IS NOT TRUE) ORDER BY x.position, x.id), '[]')
	 FROM (` + colorOption + `) o
	 JOIN product_option_value x ON x.option_id = o.id
	 LEFT JOIN color k ON color_key(k.name) = color_key(x.name)
	 LEFT JOIN (SELECT y.option_value_id, (array_agg(v.image_id ORDER BY v.position, v.id) FILTER (WHERE v.image_id IS NOT NULL))[1] AS image_id,
	                   (array_agg(v.image_ids[2] ORDER BY v.position, v.id) FILTER (WHERE v.image_id IS NOT NULL))[1] AS next_image_id, bool_or(coalesce(` + available + `, 1) > 0) AS available
	            FROM product_variant v JOIN inventory_item i ON i.id = v.inventory_item_id JOIN variant_option_value y ON y.variant_id = v.id
	            WHERE v.product_id = card.id GROUP BY y.option_value_id) s ON s.option_value_id = x.id) AS colors`

var sorts = map[string]string{
	"popular":    "sold_out, sold DESC, id",
	"newest":     "since DESC, id DESC",
	"price":      "price, id",
	"price-desc": "price DESC, id",
}

// lookOfShop has the visible banners, without the links to what customers can't buy.
const lookOfShop = `WITH card AS (` + cards + `)
	SELECT brand_color, ground_color, fonts,
	(SELECT json_build_object('id', id, 'width', width, 'height', height) FROM image WHERE id = logo_image_id) AS logo,
	(SELECT coalesce(json_agg(json_build_object('layout', b.layout, 'imageId', b.image_id, 'phoneImageId', b.phone_image_id, 'title', b.title, 'body', b.body, 'button', b.button,
	   'link', CASE WHEN b.link IN ('none', 'all', 'newest') OR b.slug IS NOT NULL THEN b.link ELSE 'none' END, 'slug', coalesce(b.slug, '')) ORDER BY b.position), '[]')
	 FROM (SELECT *, CASE link
	         WHEN 'category' THEN (SELECT slug FROM ` + categories + ` c WHERE c.id = w.category_id AND EXISTS (SELECT 1 FROM card WHERE category_id = c.id))
	         WHEN 'collection' THEN (SELECT handle FROM collection c WHERE c.id = w.collection_id AND EXISTS (SELECT 1 FROM card JOIN collection_product x ON x.product_id = card.id WHERE x.collection_id = c.id))
	         WHEN 'product' THEN (SELECT handle FROM card WHERE card.id = w.product_id) END AS slug
	       FROM website_banner w WHERE visible) b) AS banners
	FROM website_setting`

type listInput struct {
	Q          string   `query:"q" maxLength:"100"`
	Category   string   `query:"category" maxLength:"200"`
	Collection string   `query:"collection" maxLength:"200"`
	Values     []string `query:"values,explode" maxItems:"50" doc:"Chosen values of options and specs, such as \"Size:M\". One of each option or spec is enough."`
	Sort       string   `query:"sort" enum:"popular,newest,price,price-desc" default:"popular"`
	Page       int      `query:"page" minimum:"1" maximum:"1000" default:"1"`
	PageSize   int      `query:"pageSize" minimum:"1" maximum:"960" default:"24"`
}

func (s *service) registerProducts(api huma.API) {
	handle(s, api, http.MethodGet, "/shop", "Get the menu and the prices of delivery", func(ctx context.Context, _ *struct{}) (*rest.Output[Shop], error) {
		return rest.Reply(s.menu(ctx))
	})
	handle(s, api, http.MethodGet, "/products", "List what is on sale", func(ctx context.Context, in *listInput) (*rest.Output[Listing], error) {
		return rest.Reply(s.list(ctx, *in))
	})
	handle(s, api, http.MethodGet, "/products/{handle}", "Get a product", func(ctx context.Context, in *struct {
		Handle string `path:"handle" maxLength:"200"`
	}) (*rest.Output[Product], error) {
		return rest.Reply(s.product(ctx, in.Handle))
	})
}

func (s *service) menu(ctx context.Context) (Shop, error) {
	out := Shop{PayWithin: int64(s.PayWithin / time.Minute), Emails: s.Emails}
	m, err := s.market(ctx)
	if err != nil {
		return out, err
	}
	if err := s.pool.QueryRow(ctx, `SELECT name, rate_bps > 0 AND sales_included, rate_bps > 0 AND NOT sales_included, country, timezone, date_format, time_format, r.days, r.online AND r.days > 0
		FROM tax_setting, regional_setting, return_setting r`).Scan(&out.TaxName, &out.TaxIncluded, &out.TaxAdded, &out.Country, &out.Timezone, &out.DateFormat, &out.TimeFormat, &out.ReturnDays, &out.ReturnsOnline); err != nil {
		return out, err
	}
	if out.PaymentMethods, err = s.payments.Methods(ctx); err != nil {
		return out, err
	}
	here, _ := country.Get(out.Country)
	out.Language, out.Locale, out.Currency, out.CurrencyDigits = m.language, here.Locale, m.currency, country.Digits(m.currency)
	args := pgx.NamedArgs{"channel": m.channel, "currency": m.currency}
	if out.Categories, err = rest.Rows[Place](ctx, s.pool, `WITH card AS (`+cards+`)
		SELECT c.slug, c.name AS title, (SELECT image_id FROM card WHERE category_id = c.id ORDER BY sold DESC, id LIMIT 1) AS image_id
		FROM `+categories+` c WHERE EXISTS (SELECT 1 FROM card WHERE category_id = c.id) ORDER BY c.id`, args); err != nil {
		return out, err
	}
	if out.Collections, err = rest.Rows[Place](ctx, s.pool, `WITH card AS (`+cards+`)
		SELECT c.handle AS slug, c.title, (SELECT image_id FROM card JOIN collection_product x ON x.product_id = card.id WHERE x.collection_id = c.id ORDER BY sold DESC, id LIMIT 1) AS image_id
		FROM collection c WHERE EXISTS (SELECT 1 FROM card JOIN collection_product x ON x.product_id = card.id WHERE x.collection_id = c.id) ORDER BY c.id`, args); err != nil {
		return out, err
	}
	// The zone that covers all of the shop's country. One with only some cities says little about the rest.
	out.Deliveries, err = rest.Rows[Delivery](ctx, s.pool, `
		SELECT m.name, r.price, m.free_from, m.min_days, m.max_days
		FROM (SELECT zone_id FROM shipping_zone_region WHERE country IN ($1, '*') AND city = '*' ORDER BY country = '*' LIMIT 1) z
		JOIN shipping_method m ON m.zone_id = z.zone_id AND m.active
		JOIN shipping_rate r ON r.method_id = m.id AND r.from_value = 0 AND r.price IS NOT NULL ORDER BY r.price, m.id`, out.Country)
	if err != nil {
		return out, err
	}
	if out.Look, err = rest.Row[Look](ctx, s.pool, lookOfShop, args); err != nil {
		return out, err
	}
	names, err := s.names(ctx)
	if err != nil {
		return out, err
	}
	for i := range out.Look.Banners {
		b := &out.Look.Banners[i]
		names.Word("banner", &b.Title)
		names.Word("banner", &b.Body)
		names.Word("banner", &b.Button)
	}
	for i := range out.Categories {
		names.Word("category", &out.Categories[i].Title)
	}
	for i := range out.Collections {
		names.Word("collection", &out.Collections[i].Title)
	}
	for i := range out.Deliveries {
		names.Word("delivery", &out.Deliveries[i].Name)
	}
	return out, names.Apply(ctx, s.pool)
}

func (s *service) list(ctx context.Context, in listInput) (Listing, error) {
	out := Listing{}
	m, err := s.market(ctx)
	if err != nil {
		return out, err
	}
	var place int64
	names, err := s.names(ctx)
	if err != nil {
		return out, err
	}
	where := ` WHERE (@q = '' OR strpos(search_text(title), search_text(@q)) > 0 OR EXISTS (
		SELECT 1 FROM product_translation x WHERE x.product_id = t.id AND x.language = @language AND strpos(search_text(x.title), search_text(@q)) > 0))`
	switch {
	case in.Category != "":
		// Its address with the ID goes on working when it could do without.
		err = s.pool.QueryRow(ctx, `SELECT id, name FROM `+categories+` c WHERE $1 IN (slug, own) ORDER BY slug = $1 DESC, id LIMIT 1`, in.Category).Scan(&place, &out.Title)
		where += ` AND category_id = @place`
	case in.Collection != "":
		err = s.pool.QueryRow(ctx, `SELECT id, title FROM collection WHERE handle = $1`, in.Collection).Scan(&place, &out.Title)
		where += ` AND id IN (SELECT product_id FROM collection_product WHERE collection_id = @place)`
	}
	if err != nil {
		return out, err
	}
	switch {
	case in.Category != "":
		names.Word("category", &out.Title)
	case in.Collection != "":
		names.Word("collection", &out.Title)
	}
	options, values := []string{}, []string{}
	for _, chosen := range in.Values {
		if name, value, ok := strings.Cut(chosen, ":"); ok {
			options, values = append(options, name), append(values, value)
		}
	}
	args := pgx.NamedArgs{
		"channel": m.channel, "currency": m.currency, "q": strings.TrimSpace(in.Q), "language": text.Asked(ctx), "place": place, "names": options, "values": values,
		"limit": in.PageSize, "offset": (in.Page - 1) * in.PageSize,
	}
	all := `WITH card AS (SELECT * FROM (` + cards + `) t` + where + `)`
	if out.Facets, err = rest.Rows[Facet](ctx, s.pool, all+`
		SELECT name, name AS label, bool_and(spec) AS spec, coalesce(min(display), CASE WHEN count(yes) > 0 THEN 'boolean' ELSE 'buttons' END) AS display,
		       json_agg(json_build_object('name', value, 'label', value, 'hex', hex, 'hex2', hex2) ORDER BY size, rank, value) AS values, count(*) > 1 OR bool_or(yes) IS TRUE AS useful
		FROM (SELECT name, value, avg(rank) AS rank,
		             -- 29, 30, 31 come from fewer products than S, M, L and would end up between them.
		             CASE WHEN value ~ '^[0-9]{1,6}$' THEN value::int ELSE 0 END AS size, min(position) AS position, min(display) FILTER (WHERE display IN ('color', 'image')) AS display, min(hex) AS hex, min(hex2) AS hex2, bool_and(spec) AS spec, bool_or(yes) AS yes
		      FROM (SELECT o.name, x.name AS value, x.position AS rank, o.position, o.display, k.hex, k.hex2, false AS spec, NULL::boolean AS yes
		            FROM card JOIN product_option o ON o.product_id = card.id JOIN product_option_value x ON x.option_id = o.id
		            -- Other products can show the same option as colors.
		            LEFT JOIN color k ON color_key(k.name) = color_key(x.name)
		            UNION ALL
		            SELECT s.name, s.value, s.rank, 1000 + coalesce(t.position, 1000), NULL, NULL, NULL, true, s.yes
		            FROM card JOIN (`+specValues+`) s ON s.product_id = card.id LEFT JOIN category_spec t ON t.category_id = card.category_id AND t.spec_id = s.spec_id) l
		      GROUP BY name, value) f
		GROUP BY name ORDER BY min(position), name`, args); err != nil {
		return out, err
	}
	// The product has a chosen value of every spec chosen from, and one variant that can be bought has
	// one of every option. Without options, it can be sold out as in the whole list.
	all += `, hit AS (SELECT s.product_id, array_agg(DISTINCT s.name) AS names FROM (` + specValues + `) s
		JOIN unnest(@names::text[], @values::text[]) AS c (name, value) USING (name, value) GROUP BY s.product_id)`
	from := ` FROM card LEFT JOIN hit ON hit.product_id = card.id WHERE (@names::text[] <@ coalesce(hit.names, '{}') OR EXISTS (
		SELECT 1 FROM product_variant v JOIN inventory_item i ON i.id = v.inventory_item_id
		WHERE v.product_id = card.id AND coalesce(` + available + `, 1) > 0 AND NOT EXISTS (
		  SELECT 1 FROM unnest(@names::text[]) AS w (name) WHERE w.name <> ALL (coalesce(hit.names, '{}')) AND NOT EXISTS (
		    SELECT 1 FROM variant_option_value y JOIN product_option o ON o.id = y.option_id JOIN product_option_value x ON x.id = y.option_value_id
		    JOIN unnest(@names::text[], @values::text[]) AS c (name, value) ON c.name = o.name AND c.value = x.name
		    WHERE y.variant_id = v.id AND o.name = w.name))))`
	if err := s.pool.QueryRow(ctx, all+` SELECT count(*)`+from, args).Scan(&out.Total); err != nil {
		return out, err
	}
	out.PageCount = (out.Total + in.PageSize - 1) / in.PageSize
	out.Items, err = rest.Rows[Card](ctx, s.pool, all+` SELECT `+cardColumns+from+` ORDER BY `+sorts[in.Sort]+` LIMIT @limit OFFSET @offset`, args)
	if err != nil {
		return out, err
	}
	for i := range out.Facets {
		facet, kind := &out.Facets[i], "option"
		if facet.Spec {
			kind = "spec"
		}
		names.Word(kind, &facet.Label)
		if facet.Display != "boolean" {
			translateSwatches(names, kind, facet.Values)
		}
	}
	translateCards(names, out.Items)
	return out, names.Apply(ctx, s.pool)
}

func (s *service) product(ctx context.Context, handle string) (Product, error) {
	m, err := s.market(ctx)
	if err != nil {
		return Product{}, err
	}
	args := pgx.NamedArgs{"channel": m.channel, "currency": m.currency, "handle": handle, "most": maxQuantity}
	out, err := rest.Row[Product](ctx, s.pool, `
		SELECT p.id, p.handle, p.title, p.description, c.name AS category, c.slug AS category_slug,
		  (SELECT coalesce(json_agg(json_build_object('id', image_id, 'alt', alt) ORDER BY position), '[]') FROM product_image WHERE product_id = p.id) AS images,
		  (SELECT coalesce(json_agg(json_build_object('name', o.name, 'label', o.name, 'display', o.display, 'values', (
		     SELECT json_agg(json_build_object('name', x.name, 'label', x.name, 'hex', k.hex, 'hex2', k.hex2) ORDER BY x.position, x.id)
		     FROM product_option_value x LEFT JOIN color k ON o.display = 'color' AND color_key(k.name) = color_key(x.name) WHERE x.option_id = o.id)) ORDER BY o.position, o.id), '[]')
		   FROM product_option o WHERE o.product_id = p.id) AS options,
		  (SELECT json_agg(json_build_object('id', v.id, 'price', v.price, 'compareAtPrice', CASE WHEN v.compare_at_price > v.price THEN v.compare_at_price END,
		     'imageIds', v.image_ids, 'available', least(v.available, @most), 'optionValues', (
		       SELECT coalesce(json_agg(x.name ORDER BY o.position, o.id), '[]') FROM variant_option_value y JOIN product_option o ON o.id = y.option_id
		       JOIN product_option_value x ON x.id = y.option_value_id WHERE y.variant_id = v.id)) ORDER BY v.position, v.id)
		   FROM (SELECT v.id, v.position, v.compare_at_price, v.image_ids, variant_price(v.id, 1, @currency, @channel, NULL) AS price, `+available+` AS available
		         FROM product_variant v JOIN inventory_item i ON i.id = v.inventory_item_id WHERE v.product_id = p.id) v WHERE v.price IS NOT NULL) AS variants,
		  `+specGroups+` AS specs
		FROM product p LEFT JOIN `+categories+` c ON c.id = p.category_id
		WHERE p.handle = @handle AND p.status = 'active' AND on_channel(p.id, @channel)`, args)
	if err != nil {
		return out, err
	}
	// The best seller of each other category first, so that they go together.
	args["id"] = out.ID
	out.Related, err = rest.Rows[Card](ctx, s.pool, `
		SELECT `+cardColumns+` FROM (
		  SELECT *, row_number() OVER (PARTITION BY category_id ORDER BY sold DESC, id) AS place FROM (`+cards+`) t
		  WHERE NOT sold_out AND id <> @id AND category_id IS DISTINCT FROM (SELECT category_id FROM product WHERE id = @id)) card
		ORDER BY place, sold DESC, id LIMIT 4`, args)
	if err != nil {
		return out, err
	}
	names, err := s.names(ctx)
	if err != nil {
		return out, err
	}
	translateProduct(names, &out)
	if err := names.Apply(ctx, s.pool); err != nil {
		return out, err
	}
	out.Description, err = s.measured(ctx, out.Description)
	return out, err
}

var describedImage = regexp.MustCompile(`<img [^>]*src="/images/([0-9a-f-]{36})"`)

// measured says how large the images in a description are, for a browser to keep their place while they load. Another
// image can take the place of one, so the description itself doesn't know.
func (s *service) measured(ctx context.Context, html string) (string, error) {
	found := describedImage.FindAllStringSubmatch(html, -1)
	if found == nil {
		return html, nil
	}
	ids := make([]string, len(found))
	for i, image := range found {
		ids[i] = image[1]
	}
	images, err := rest.Rows[struct {
		ID            string
		Width, Height int
	}](ctx, s.pool, `SELECT id::text, width, height FROM image WHERE id = ANY ($1::uuid[]) AND width > 0`, ids)
	if err != nil {
		return html, err
	}
	sizes := make(map[string]string, len(images))
	for _, image := range images {
		sizes[image.ID] = fmt.Sprintf(` width="%d" height="%d"`, image.Width, image.Height)
	}
	return describedImage.ReplaceAllStringFunc(html, func(tag string) string {
		id := describedImage.FindStringSubmatch(tag)[1]
		return `<img loading="lazy"` + sizes[id] + strings.TrimPrefix(tag, "<img")
	}), nil
}
