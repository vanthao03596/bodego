package storefront

import (
	"context"
	"slices"
	"time"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/translation"
)

// Home is the first page.
type Home struct {
	Blocks []Block `json:"blocks" nullable:"false" doc:"From top to bottom, without the hidden ones."`
}

// Page is one of the shop's own, such as about us.
type Page struct {
	ID          int64   `json:"-"`
	Handle      string  `json:"handle" doc:"Its address now. Someone can ask for the one it had before."`
	Title       string  `json:"title"`
	Description string  `json:"description" doc:"For search engines, and where people share it."`
	ShowTitle   bool    `json:"showTitle" doc:"Above the blocks."`
	Blocks      []Block `json:"blocks" db:"-" nullable:"false" doc:"From top to bottom, without the hidden ones."`
}

// PageLink leads to a page of the shop's own.
type PageLink struct {
	Handle string `json:"handle"`
	Title  string `json:"title"`
	Policy string `json:"policy" enum:",delivery,returns,payment,privacy,terms" doc:"The page of the website that this one takes the place of. Empty: none."`
}

// Block is a part of the home page, or of a page of the shop's own. Which of its fields count depends on its type.
type Block struct {
	ID           int64      `json:"id"`
	Type         string     `json:"type" enum:"banner,collection,categories,products,promises,picture,text,article,questions,video,reviews,countdown"`
	Banners      []Banner   `json:"banners" nullable:"false"`
	CategoryIDs  []int64    `json:"categoryIds" nullable:"false" doc:"The ones to show, in this order. Empty: all of them."`
	CollectionID *int64     `json:"collectionId" doc:"Of collection: null for the first one."`
	Title        string     `json:"title" doc:"Of products, empty: the website says it its own way."`
	Source       string     `json:"source" enum:"popular,newest,collection" doc:"Of products: where they come from."`
	Look         string     `json:"look" enum:"grid,band"`
	Count        int        `json:"count" doc:"How many products there can be."`
	Image        *Picture   `json:"image" doc:"Of picture. Of video: what people see before they play it, null for the video's own picture."`
	Side         string     `json:"side" enum:"left,right" doc:"Of picture: where the image is, on a wide screen."`
	Body         string     `json:"body" doc:"Of picture, text and countdown."`
	Button       string     `json:"button" doc:"Empty: the website says it its own way."`
	Link         string     `json:"link" enum:"none,all,newest,category,collection,product,page" doc:"Of picture, text and countdown: where the button leads. none, and no button, also if that isn't on sale now."`
	Slug         string     `json:"slug" doc:"Of the category, collection, product or page."`
	HTML         *string    `json:"html" doc:"Of article. Safe to show as is. Null in the answer of /shop."`
	Images       []Picture  `json:"images" nullable:"false" doc:"How large the ones in the article are."`
	Items        []Item     `json:"items" doc:"Of questions and reviews. Null in the answer of /shop."`
	Video        string     `json:"video" doc:"Of video: its address on YouTube, Vimeo or TikTok."`
	EndsAt       *time.Time `json:"endsAt" doc:"Of countdown. Afterwards it isn't among the blocks anymore."`
	SecondsLeft  int        `json:"secondsLeft" doc:"Of countdown: until then, when this was answered."`
	Shelf        *Shelf     `json:"shelf" db:"-" doc:"Of collection and products. Null in the answer of /shop."`
}

// Banner is a large picture that leads somewhere.
type Banner struct {
	Layout       string     `json:"layout" enum:"split,picture" doc:"split: the texts are beside the image. picture: they are in it already, and the title says what it shows."`
	ImageID      uuid.UUID  `json:"imageId"`
	PhoneImageID *uuid.UUID `json:"phoneImageId" doc:"For phones, if that's another one."`
	Title        string     `json:"title"`
	Body         string     `json:"body"`
	Button       string     `json:"button" doc:"Empty: the website says it its own way."`
	Link         string     `json:"link" enum:"none,all,newest,category,collection,product,page" doc:"none also if what it led to isn't on sale now."`
	Slug         string     `json:"slug" doc:"Of the category, collection, product or page."`
}

// Item is a question, or what a customer says.
type Item struct {
	Title   string     `json:"title" doc:"The question, or the customer's name."`
	Body    string     `json:"body" doc:"The answer, or what the customer says. Plain text with line breaks."`
	Detail  string     `json:"detail" doc:"Of a review: more about the customer, such as what they bought."`
	Rating  int        `json:"rating" doc:"Of a review: how many of five stars. 0: none are shown."`
	ImageID *uuid.UUID `json:"imageId" doc:"Of a review: the customer, or what they bought."`
}

// Shelf is what a block shows of the products it's about.
type Shelf struct {
	Place *Place `json:"place" doc:"The collection, if they are from one that has any on sale."`
	Total int    `json:"total" doc:"How many there are, also the ones that aren't shown."`
	From  *int64 `json:"from" doc:"What the cheapest of all costs."`
	Items []Card `json:"items" nullable:"false"`
}

// Panel is where staff edit the home page.
type Panel struct {
	URL string `json:"url" doc:"Only a page from there may show the website's preview in a frame."`
}

const (
	inBand       = 3 // Products in a band.
	ofCollection = 2 // Photos of a collection.
)

// slugOf is the address of the category, collection, product or page that a row leads to, if customers can open it and
// buy what it's about.
// before is how the names of its columns start.
func slugOf(row, before string) string {
	column := row + "." + before
	return `CASE ` + row + `.link
		WHEN 'category' THEN (SELECT slug FROM ` + categories + ` c WHERE c.id = ` + column + `category_id AND EXISTS (SELECT 1 FROM card WHERE category_id = c.id))
		WHEN 'collection' THEN (SELECT handle FROM collection c WHERE c.id = ` + column + `collection_id AND EXISTS (SELECT 1 FROM card JOIN collection_product y ON y.product_id = card.id WHERE y.collection_id = c.id))
		WHEN 'product' THEN (SELECT p.handle FROM product p WHERE p.id = ` + column + `product_id AND EXISTS (SELECT 1 FROM card WHERE id = p.id))
		WHEN 'page' THEN (SELECT handle FROM website_page p WHERE p.id = ` + column + `page_id AND p.visible) END`
}

// linkOf is none for one that would lead nowhere.
const linkOf = `CASE WHEN link IN ('none', 'all', 'newest') OR slug IS NOT NULL THEN link ELSE 'none' END`

// blocks are the visible ones of a page, 0 for the home page, without their products, and without the links to what
// customers can't open. Articles and answers can be long: every page of the website would carry them, so the menu goes
// without.
func (s *service) blocks(ctx context.Context, m market, page int64, whole bool) ([]Block, error) {
	args := m.args()
	args["photos"], args["band"], args["page"], args["whole"] = ofCollection, inBand, page, whole
	return rest.Rows[Block](ctx, s.pool, `WITH card AS (`+cards+`)
		SELECT w.id, w.type, w.collection_id, w.title, w.source, w.look, CASE WHEN w.type = 'collection' THEN @photos WHEN w.look = 'band' THEN @band ELSE w.count END AS count,
		ARRAY(SELECT category_id FROM website_block_category WHERE block_id = w.id ORDER BY position) AS category_ids,
		(SELECT coalesce(json_agg(json_build_object('layout', b.layout, 'imageId', b.image_id, 'phoneImageId', b.phone_image_id, 'title', b.title, 'body', b.body, 'button', b.button,
		   'link', `+linkOf+`, 'slug', coalesce(slug, '')) ORDER BY b.position), '[]')
		 FROM (SELECT *, `+slugOf("x", "")+` AS slug FROM website_banner x WHERE block_id = w.id AND visible) b) AS banners,
		(SELECT json_build_object('id', i.id, 'width', i.width, 'height', i.height) FROM image i WHERE i.id = w.image_id) AS image,
		(SELECT coalesce(json_agg(json_build_object('id', i.id, 'width', i.width, 'height', i.height)), '[]') FROM article_image a JOIN image i ON i.id = a.image_id WHERE a.block_id = w.id AND @whole) AS images,
		CASE WHEN @whole THEN (SELECT coalesce(json_agg(json_build_object('title', title, 'body', body, 'detail', detail, 'rating', rating, 'imageId', image_id) ORDER BY position), '[]')
		  FROM website_item WHERE block_id = w.id) END AS items,
		w.video, w.ends_at, coalesce(ceil(extract(epoch FROM w.ends_at - now())), 0)::bigint AS seconds_left,
		w.side, w.body, CASE WHEN w.type = 'article' AND @whole THEN w.html END AS html, w.button, `+linkOf+` AS link, coalesce(slug, '') AS slug
		FROM (SELECT *, `+slugOf("x", "link_")+` AS slug FROM website_block x WHERE visible AND coalesce(page_id, 0) = @page AND (type <> 'countdown' OR ends_at > now())) w ORDER BY position`, args)
}

// home has everything that the page shows, so that the website asks only once.
func (s *service) home(ctx context.Context) (out Home, err error) {
	names, err := s.names(ctx)
	if err != nil {
		return out, err
	}
	if out.Blocks, err = s.filled(ctx, names, 0); err != nil {
		return out, err
	}
	return out, names.Apply(ctx, s.pool)
}

// ownPage finds one that customers can open by its address, or by one that it had before.
func (s *service) ownPage(ctx context.Context, handle string) (out Page, err error) {
	out, err = rest.Row[Page](ctx, s.pool, `SELECT id, handle, title, description, show_title FROM website_page WHERE visible AND id = coalesce(
		(SELECT id FROM website_page WHERE handle = $1 AND visible), (SELECT page_id FROM website_page_address WHERE handle = $1))`, handle)
	if err != nil {
		return out, err
	}
	names, err := s.names(ctx)
	if err != nil {
		return out, err
	}
	names.Word("banner", &out.Title)
	names.Word("banner", &out.Description)
	if out.Blocks, err = s.filled(ctx, names, out.ID); err != nil {
		return out, err
	}
	err = names.Apply(ctx, s.pool)
	return out, err
}

// ownPages are the ones that customers can open.
func (s *service) ownPages(ctx context.Context, names *translation.Names, footer bool) ([]PageLink, error) {
	out, err := rest.Rows[PageLink](ctx, s.pool, `SELECT handle, title, policy FROM website_page WHERE visible AND (in_footer OR policy <> '' OR NOT $1) ORDER BY id`, footer)
	for i := range out {
		names.Word("banner", &out[i].Title)
	}
	return out, err
}

// filled are the blocks of a page with their products. The names in them are still to be translated.
func (s *service) filled(ctx context.Context, names *translation.Names, page int64) ([]Block, error) {
	m, err := s.catalog(ctx)
	if err != nil {
		return nil, err
	}
	blocks, err := s.blocks(ctx, m, page, true)
	if err != nil {
		return nil, err
	}
	collections, err := s.collections(ctx)
	if err != nil {
		return nil, err
	}
	if err := s.fill(ctx, m, blocks, collections); err != nil {
		return nil, err
	}
	translateBlocks(names, blocks)
	return blocks, nil
}

// fill gives the blocks their products, with one query for all of them.
func (s *service) fill(ctx context.Context, m market, blocks []Block, collections []Place) error {
	var at, most []int
	var places []int64
	var newest []bool
	for i := range blocks {
		b := &blocks[i]
		if b.Type != "collection" && b.Type != "products" {
			continue
		}
		b.Shelf = &Shelf{Items: []Card{}}
		var from Place
		if b.Type == "collection" || b.Source == "collection" {
			found := slices.IndexFunc(collections, func(c Place) bool {
				return b.CollectionID != nil && *b.CollectionID == c.ID || b.CollectionID == nil && b.Type == "collection"
			})
			if found < 0 {
				continue
			}
			from = collections[found]
			b.Shelf.Place = &from
		}
		at, most, places = append(at, i), append(most, b.Count), append(places, from.ID)
		newest = append(newest, b.Type == "products" && b.Source == "newest")
	}
	if len(at) == 0 {
		return nil
	}
	type row struct {
		Block, Total int
		Lowest       int64
		Card
	}
	args := m.args()
	args["blocks"], args["most"], args["places"], args["newest"] = at, most, places, newest
	const place = `CASE WHEN newest THEN by_age ELSE by_sales END`
	// MATERIALIZED: Postgres would sort all products again for each block.
	rows, err := rest.Rows[row](ctx, s.pool, `WITH everything AS MATERIALIZED (
		  SELECT *, row_number() OVER (ORDER BY `+sorts["newest"]+`) AS by_age, row_number() OVER (ORDER BY `+sorts["popular"]+`) AS by_sales FROM (`+cards+`) card)
		SELECT block, total, lowest, `+cardColumns+`
		FROM (SELECT * FROM unnest(@blocks::int[], @most::int[], @places::bigint[], @newest::bool[]) w (block, most, place, newest)
		CROSS JOIN LATERAL (SELECT *, count(*) OVER () AS total, min(price) OVER () AS lowest FROM everything
		  WHERE w.place = 0 OR id IN (SELECT product_id FROM collection_product WHERE collection_id = w.place) ORDER BY `+place+` LIMIT w.most) c) card`+shown+`
		ORDER BY block, `+place, args)
	for _, r := range rows {
		shelf := blocks[r.Block].Shelf
		shelf.Total, shelf.From, shelf.Items = r.Total, new(r.Lowest), append(shelf.Items, r.Card)
	}
	return err
}
