package design

import (
	"context"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/richtext"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Block is a part of the home page, or of a page of the shop's own.
type Block struct {
	ID int64 `json:"id" doc:"0 for one that has only been in a draft."`
	BlockFields
	CollectionTitle string          `json:"collectionTitle"`
	Categories      []BlockCategory `json:"categories" nullable:"false" doc:"Of categories: the ones to show. Empty: all of them."`
	LinkTitle       string          `json:"linkTitle" doc:"What the category, collection, product or page that the button leads to is called."`
	Banners         []Banner        `json:"banners" nullable:"false" doc:"Of banner. Customers go through several one by one."`
	Items           []Item          `json:"items" nullable:"false" doc:"Of questions and reviews."`
}

// BlockFields are the parts of a block that can be edited. Which of them count depends on its type.
type BlockFields struct {
	Type         string     `json:"type" enum:"banner,collection,categories,products,promises,picture,text,article,questions,video,reviews,countdown"`
	Visible      bool       `json:"visible"`
	CollectionID *int64     `json:"collectionId" doc:"Of collection: null for the first one of the shop. Of products: the one that they're in, null once it's deleted."`
	Title        string     `json:"title" maxLength:"100" doc:"Of products, empty: the website has words for it. A picture, a text or a countdown has a title, a body or both."`
	Source       string     `json:"source" enum:"popular,newest,collection" doc:"Of products: where they come from."`
	Look         string     `json:"look" enum:"grid,band" doc:"Of products. band: three of them, on the brand's color."`
	Count        int        `json:"count" enum:"4,8,12" doc:"Of products in a grid: how many."`
	ImageID      *uuid.UUID `json:"imageId" doc:"Of picture: null only in a draft. Of video: what people see before they play it, if it isn't the video's own picture."`
	Side         string     `json:"side" enum:"left,right" doc:"Of picture: where the image is, on a wide screen."`
	Body         string     `json:"body" maxLength:"1000" doc:"Of picture, text and countdown."`
	Button       string     `json:"button" maxLength:"40" doc:"Of picture, text and countdown. Empty: the website has a word for it."`
	Link         string     `json:"link" enum:"none,all,newest,category,collection,product,page" doc:"Of picture, text and countdown: where the button leads. none: there is no button."`
	LinkID       *int64     `json:"linkId" doc:"Of the category, collection, product or page. Null once that is deleted: there is no button then."`
	HTML         string     `json:"html" maxLength:"50000" doc:"Of article. Anything but simple formatting and images of the library is taken out, so it's safe to show as is."`
	Video        string     `json:"video" maxLength:"2000" doc:"Of video: its address on YouTube, Vimeo or TikTok. The website shows nothing for any other."`
	EndsAt       *time.Time `json:"endsAt" doc:"Of countdown: customers don't see it afterwards. Null only in a draft."`
}

// BlockCategory is a category that a block shows.
type BlockCategory struct {
	ID    int64  `json:"id"`
	Label string `json:"label"`
}

// SavedBlock is a block as the panel sends it. One without an ID is new, and so is one whose ID isn't there anymore.
type SavedBlock struct {
	ID int64 `json:"id" minimum:"0" required:"false"`
	BlockFields
	CategoryIDs []int64       `json:"categoryIds" nullable:"false" maxItems:"100"`
	Banners     []SavedBanner `json:"banners" nullable:"false" maxItems:"6"`
	Items       []SavedItem   `json:"items" nullable:"false" maxItems:"30"`
}

// Banner is a large picture that leads somewhere.
type Banner struct {
	ID int64 `json:"id" doc:"0 for one that has only been in a draft."`
	BannerFields
	LinkTitle string `json:"linkTitle" doc:"What the category, collection, product or page is called."`
}

// BannerFields are the parts of a banner that can be edited.
type BannerFields struct {
	Visible      bool       `json:"visible"`
	Layout       string     `json:"layout" enum:"split,picture" doc:"split: the texts are beside the image. picture: they are in it already."`
	ImageID      *uuid.UUID `json:"imageId" doc:"Null only in a draft."`
	PhoneImageID *uuid.UUID `json:"phoneImageId" doc:"A taller one for phones. Null: the same."`
	Title        string     `json:"title" maxLength:"100" doc:"Empty only in a draft. Of a picture: what it says, for people who can't see it."`
	Body         string     `json:"body" maxLength:"300"`
	Button       string     `json:"button" maxLength:"40" doc:"Empty: the website has a word for it."`
	Link         string     `json:"link" enum:"none,all,newest,category,collection,product,page" doc:"Where it leads. all and newest are lists of all products."`
	LinkID       *int64     `json:"linkId" doc:"Of the category, collection, product or page. Null once that is deleted: the banner leads nowhere then."`
}

// SavedBanner is a banner as the panel sends it. One without an ID is new.
type SavedBanner struct {
	ID int64 `json:"id" minimum:"0" required:"false"`
	BannerFields
}

// Item is a question, or what a customer says.
type Item struct {
	ID int64 `json:"id" doc:"0 for one that has only been in a draft."`
	ItemFields
}

// ItemFields are the parts of an item that can be edited.
type ItemFields struct {
	Title   string     `json:"title" maxLength:"200" doc:"The question, or the customer's name. Empty only in a draft."`
	Body    string     `json:"body" maxLength:"2000" doc:"The answer, or what the customer says. Empty only in a draft."`
	Detail  string     `json:"detail" maxLength:"100" doc:"Of a review: more about the customer, such as what they bought."`
	Rating  int        `json:"rating" minimum:"0" maximum:"5" doc:"Of a review: how many stars. 0: none are shown."`
	ImageID *uuid.UUID `json:"imageId" doc:"Of a review: the customer, or what they bought."`
}

// SavedItem is an item as the panel sends it. One without an ID is new.
type SavedItem struct {
	ID int64 `json:"id" minimum:"0" required:"false"`
	ItemFields
}

// hasItems is whether blocks of this type are lists of items.
func hasItems(block string) bool { return block == "questions" || block == "reviews" }

// blocksWhere has the blocks of a page, as JSON. where is a condition on w.page_id.
func blocksWhere(where string) string {
	return `(SELECT coalesce(json_agg(json_build_object('id', w.id, 'type', w.type, 'visible', w.visible, 'title', w.title, 'source', w.source, 'look', w.look, 'count', w.count,
	   'imageId', w.image_id, 'side', w.side, 'body', w.body, 'button', w.button, 'html', w.html, 'video', w.video, 'endsAt', to_char(w.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'link', w.link, 'linkId', coalesce(w.link_category_id, w.link_collection_id, w.link_product_id, w.link_page_id),
	   'linkTitle', coalesce((SELECT name FROM category WHERE id = w.link_category_id), (SELECT title FROM collection WHERE id = w.link_collection_id), (SELECT title FROM product WHERE id = w.link_product_id), (SELECT title FROM website_page WHERE id = w.link_page_id), ''),
	   'collectionId', w.collection_id, 'collectionTitle', coalesce((SELECT title FROM collection WHERE id = w.collection_id), ''),
	   'categories', (SELECT coalesce(json_agg(json_build_object('id', c.id, 'label', c.name) ORDER BY x.position), '[]')
	     FROM website_block_category x JOIN category c ON c.id = x.category_id WHERE x.block_id = w.id),
	   'banners', (SELECT coalesce(json_agg(json_build_object('id', b.id, 'visible', b.visible, 'layout', b.layout, 'imageId', b.image_id, 'phoneImageId', b.phone_image_id,
	       'title', b.title, 'body', b.body, 'button', b.button, 'link', b.link, 'linkId', coalesce(b.category_id, b.collection_id, b.product_id, b.page_id),
	       'linkTitle', coalesce(c.name, l.title, p.title, s.title, '')) ORDER BY b.position), '[]')
	     FROM website_banner b LEFT JOIN category c ON c.id = b.category_id LEFT JOIN collection l ON l.id = b.collection_id LEFT JOIN product p ON p.id = b.product_id LEFT JOIN website_page s ON s.id = b.page_id
	       WHERE b.block_id = w.id),
	   'items', (SELECT coalesce(json_agg(json_build_object('id', id, 'title', title, 'body', body, 'detail', detail, 'rating', rating, 'imageId', image_id) ORDER BY position), '[]')
	     FROM website_item WHERE block_id = w.id)
	 ) ORDER BY w.position), '[]') FROM website_block w WHERE ` + where + `)`
}

// blocksOf are the ones that the panel sent, still without the names of what they're about.
func blocksOf(sent []SavedBlock) ([]Block, error) {
	list := make([]Block, len(sent))
	for i, b := range sent {
		b.Title, b.Body, b.Button = strings.TrimSpace(b.Title), strings.TrimSpace(b.Body), strings.TrimSpace(b.Button)
		if !pointsAtOne(b.Link) {
			b.LinkID = nil
		}
		if b.Type != "article" {
			b.HTML = ""
		}
		if b.Type != "countdown" {
			b.EndsAt = nil
		} else if b.EndsAt != nil {
			b.EndsAt = new(b.EndsAt.UTC().Truncate(time.Second)) // As the query above writes it, to compare them.
			// JSON has no years of five digits, and nobody means any of the others.
			if year := b.EndsAt.Year(); year < 2000 || year > 2100 {
				return nil, rest.Invalid("blocks", msg.CheckCountdownYear())
			}
		}
		if b.Video = strings.TrimSpace(b.Video); b.Type != "video" {
			b.Video = ""
		}
		if !hasItems(b.Type) {
			b.Items = nil
		}
		var err error
		if b.HTML, err = cleanArticle("blocks", b.HTML); err != nil {
			return nil, err
		}
		list[i] = Block{ID: b.ID, BlockFields: b.BlockFields, Categories: []BlockCategory{}, Banners: make([]Banner, len(b.Banners)), Items: make([]Item, len(b.Items))}
		for _, id := range b.CategoryIDs {
			list[i].Categories = append(list[i].Categories, BlockCategory{ID: id})
		}
		for j, x := range b.Banners {
			x.Title, x.Body, x.Button = strings.TrimSpace(x.Title), strings.TrimSpace(x.Body), strings.TrimSpace(x.Button)
			if !pointsAtOne(x.Link) {
				x.LinkID = nil
			}
			list[i].Banners[j] = Banner{ID: x.ID, BannerFields: x.BannerFields}
		}
		for j, x := range b.Items {
			x.Title, x.Body, x.Detail = strings.TrimSpace(x.Title), strings.TrimSpace(x.Body), strings.TrimSpace(x.Detail)
			list[i].Items[j] = Item(x)
		}
	}
	return list, nil
}

// checkBlocks finds what isn't finished. What was chosen can be deleted later: a block without it is kept, and
// customers don't see that part.
func checkBlocks(list []Block) error {
	wrong := func(m *text.Message) error { return rest.Invalid("blocks", m) }
	for _, b := range list {
		switch {
		case b.Type == "products" && b.Source == "collection" && b.CollectionID == nil:
			return wrong(msg.ChooseBlockCollection())
		case b.Type == "picture" && b.ImageID == nil:
			return wrong(msg.ChooseBlockImage())
		case (b.Type == "picture" || b.Type == "text" || b.Type == "countdown") && b.Title == "" && b.Body == "":
			return wrong(msg.EnterTitleOrText())
		case b.Type == "article" && richtext.IsEmpty(b.HTML):
			return wrong(msg.WriteArticle())
		case b.Type == "video" && !strings.HasPrefix(b.Video, "https://"):
			return wrong(msg.PasteVideoLink())
		case b.Type == "countdown" && b.EndsAt == nil:
			return wrong(msg.ChooseCountdownEnd())
		case pointsAtOne(b.Link) && b.LinkID == nil:
			return wrong(msg.ChooseLink())
		}
		for _, x := range b.Banners {
			switch {
			case x.ImageID == nil:
				return wrong(msg.ChooseBannerImage())
			case x.Title == "":
				return wrong(msg.CantBeEmpty())
			case pointsAtOne(x.Link) && x.LinkID == nil:
				return wrong(msg.ChooseLink())
			}
		}
		for _, x := range b.Items {
			if x.Title != "" && x.Body != "" {
				continue
			}
			if b.Type == "questions" {
				return wrong(msg.FinishQuestion())
			}
			return wrong(msg.FinishReview())
		}
	}
	return nil
}

// saveBlocks keeps the ones that are there already, so that the log says what changed about them.
func saveBlocks(ctx context.Context, tx pgx.Tx, page *int64, list []Block) error {
	kept := []int64{}
	for i, b := range list {
		to := targetOf(b.Link, b.LinkID)
		var id int64
		var added bool
		const columns = `position, visible, collection_id, title, source, look, count, image_id, side, body, button, link, link_category_id, link_collection_id, link_product_id, link_page_id, html, video, ends_at, page_id, type`
		const placed = `$3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $2`
		// An article that was away comes back under its ID: its translations are waiting there.
		if err := tx.QueryRow(ctx, `WITH there AS (UPDATE website_block SET (`+columns+`) = (`+placed+`) WHERE id = $1 AND type = $2 AND page_id IS NOT DISTINCT FROM $22 RETURNING id),
			  added AS (INSERT INTO website_block (id, `+columns+`) OVERRIDING SYSTEM VALUE
			    SELECT coalesce((SELECT block_id FROM article_translation WHERE block_id = $1 AND $2 = 'article' AND NOT EXISTS (SELECT 1 FROM website_block WHERE id = $1) LIMIT 1),
			      nextval(pg_get_serial_sequence('website_block', 'id'))), `+placed+` WHERE NOT EXISTS (SELECT 1 FROM there) RETURNING id)
			SELECT id, false FROM there UNION ALL SELECT id, true FROM added`,
			b.ID, b.Type, i, b.Visible, b.CollectionID, b.Title, b.Source, b.Look, b.Count, b.ImageID, b.Side, b.Body, b.Button, b.Link, to.category, to.collection, to.product, to.page, b.HTML, b.Video, b.EndsAt, page).Scan(&id, &added); err != nil {
			return err
		}
		if added && id == b.ID {
			if err := renewTranslations(ctx, tx, id); err != nil {
				return err
			}
		}
		kept = append(kept, id)
		categories := make([]int64, len(b.Categories))
		for j, c := range b.Categories {
			categories[j] = c.ID
		}
		if _, err := tx.Exec(ctx, `DELETE FROM website_block_category WHERE block_id = $1`, id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO website_block_category (block_id, category_id, position)
			SELECT $1, id, min(n) FROM unnest($2::bigint[]) WITH ORDINALITY x (id, n) GROUP BY id`, id, categories); err != nil {
			return err
		}
		if err := saveBanners(ctx, tx, id, b.Banners); err != nil {
			return err
		}
		if err := saveItems(ctx, tx, id, b); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM website_block WHERE page_id IS NOT DISTINCT FROM $1 AND id <> ALL ($2)`, page, kept); err != nil {
		return err
	}
	return saveArticleImages(ctx, tx, kept...)
}

// target is what a link leads to: one of them, or none.
type target struct{ category, collection, product, page *int64 }

// pointsAtOne tells links to one of many from links to a list of all products.
func pointsAtOne(link string) bool {
	return link == "category" || link == "collection" || link == "product" || link == "page"
}

func targetOf(link string, id *int64) (to target) {
	switch link {
	case "category":
		to.category = id
	case "collection":
		to.collection = id
	case "product":
		to.product = id
	case "page":
		to.page = id
	}
	return to
}

func saveBanners(ctx context.Context, tx pgx.Tx, block int64, banners []Banner) error {
	kept := []int64{}
	for i, b := range banners {
		to := targetOf(b.Link, b.LinkID)
		var id int64
		const columns = `(position, visible, layout, image_id, phone_image_id, title, body, button, link, category_id, collection_id, product_id, page_id, block_id)`
		const placed = `$3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $2`
		if err := tx.QueryRow(ctx, `WITH there AS (UPDATE website_banner SET `+columns+` = (`+placed+`) WHERE id = $1 AND block_id = $2 RETURNING id),
			  added AS (INSERT INTO website_banner `+columns+` SELECT `+placed+` WHERE NOT EXISTS (SELECT 1 FROM there) RETURNING id)
			SELECT id FROM there UNION ALL SELECT id FROM added`,
			b.ID, block, i, b.Visible, b.Layout, b.ImageID, b.PhoneImageID, b.Title, b.Body, b.Button, b.Link, to.category, to.collection, to.product, to.page).Scan(&id); err != nil {
			return err
		}
		kept = append(kept, id)
	}
	_, err := tx.Exec(ctx, `DELETE FROM website_banner WHERE block_id = $1 AND id <> ALL ($2)`, block, kept)
	return err
}

func saveItems(ctx context.Context, tx pgx.Tx, block int64, b Block) error {
	kept := []int64{}
	for i, x := range b.Items {
		var id int64
		const columns = `(position, title, body, detail, rating, image_id, block_id)`
		const placed = `$3, $4, $5, $6, $7, $8, $2`
		if err := tx.QueryRow(ctx, `WITH there AS (UPDATE website_item SET `+columns+` = (`+placed+`) WHERE id = $1 AND block_id = $2 RETURNING id),
			  added AS (INSERT INTO website_item `+columns+` SELECT `+placed+` WHERE NOT EXISTS (SELECT 1 FROM there) RETURNING id)
			SELECT id FROM there UNION ALL SELECT id FROM added`, x.ID, block, i, x.Title, x.Body, x.Detail, x.Rating, x.ImageID).Scan(&id); err != nil {
			return err
		}
		kept = append(kept, id)
	}
	_, err := tx.Exec(ctx, `DELETE FROM website_item WHERE block_id = $1 AND id <> ALL ($2)`, block, kept)
	return err
}
