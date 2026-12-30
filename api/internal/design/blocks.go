package design

import (
	"context"
	"strings"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Block is a part of the home page.
type Block struct {
	ID int64 `json:"id"`
	BlockFields
	CollectionTitle string          `json:"collectionTitle"`
	Categories      []BlockCategory `json:"categories" nullable:"false" doc:"Of categories: the ones to show. Empty: all of them."`
	Banners         []Banner        `json:"banners" nullable:"false" doc:"Of banner. Customers go through several one by one."`
}

// BlockFields are the parts of a block that can be edited. Which of them count depends on its type.
type BlockFields struct {
	Type         string `json:"type" enum:"banner,collection,categories,products,promises"`
	Visible      bool   `json:"visible"`
	CollectionID *int64 `json:"collectionId" doc:"Of collection: null for the first one of the shop. Of products: the one that they're in, null once it's deleted."`
	Title        string `json:"title" maxLength:"100" doc:"Of products. Empty: the website has words for it."`
	Source       string `json:"source" enum:"popular,newest,collection" doc:"Of products: where they come from."`
	Look         string `json:"look" enum:"grid,band" doc:"Of products. band: three of them, on the brand's color."`
	Count        int    `json:"count" enum:"4,8,12" doc:"Of products in a grid: how many."`
}

// BlockCategory is a category that a block shows.
type BlockCategory struct {
	ID    int64  `json:"id"`
	Label string `json:"label"`
}

// SavedBlock is a block as the panel sends it. One without an ID is new.
type SavedBlock struct {
	ID int64 `json:"id" minimum:"0" required:"false"`
	BlockFields
	CategoryIDs []int64       `json:"categoryIds" nullable:"false" maxItems:"100"`
	Banners     []SavedBanner `json:"banners" nullable:"false" maxItems:"6"`
}

// Banner is a large picture that leads somewhere.
type Banner struct {
	ID int64 `json:"id"`
	BannerFields
	LinkTitle string `json:"linkTitle" doc:"What the category, collection or product is called."`
}

// BannerFields are the parts of a banner that can be edited.
type BannerFields struct {
	Visible      bool       `json:"visible"`
	Layout       string     `json:"layout" enum:"split,picture" doc:"split: the texts are beside the image. picture: they are in it already."`
	ImageID      uuid.UUID  `json:"imageId"`
	PhoneImageID *uuid.UUID `json:"phoneImageId" doc:"A taller one for phones. Null: the same."`
	Title        string     `json:"title" minLength:"1" maxLength:"100" doc:"Of a picture: what it says, for people who can't see it."`
	Body         string     `json:"body" maxLength:"300"`
	Button       string     `json:"button" maxLength:"40" doc:"Empty: the website has a word for it."`
	Link         string     `json:"link" enum:"none,all,newest,category,collection,product" doc:"Where it leads. all and newest are lists of all products."`
	LinkID       *int64     `json:"linkId" doc:"Of the category, collection or product. Null once that is deleted: the banner leads nowhere then."`
}

// SavedBanner is a banner as the panel sends it. One without an ID is new.
type SavedBanner struct {
	ID int64 `json:"id" minimum:"0" required:"false"`
	BannerFields
}

// blocks are all of them, as JSON.
const blocks = `(SELECT coalesce(json_agg(json_build_object('id', w.id, 'type', w.type, 'visible', w.visible, 'title', w.title, 'source', w.source, 'look', w.look, 'count', w.count,
	   'collectionId', w.collection_id, 'collectionTitle', coalesce((SELECT title FROM collection WHERE id = w.collection_id), ''),
	   'categories', (SELECT coalesce(json_agg(json_build_object('id', c.id, 'label', c.name) ORDER BY x.position), '[]')
	     FROM website_block_category x JOIN category c ON c.id = x.category_id WHERE x.block_id = w.id),
	   'banners', (SELECT coalesce(json_agg(json_build_object('id', b.id, 'visible', b.visible, 'layout', b.layout, 'imageId', b.image_id, 'phoneImageId', b.phone_image_id,
	       'title', b.title, 'body', b.body, 'button', b.button, 'link', b.link, 'linkId', coalesce(b.category_id, b.collection_id, b.product_id),
	       'linkTitle', coalesce(c.name, l.title, p.title, '')) ORDER BY b.position), '[]')
	     FROM website_banner b LEFT JOIN category c ON c.id = b.category_id LEFT JOIN collection l ON l.id = b.collection_id LEFT JOIN product p ON p.id = b.product_id WHERE b.block_id = w.id)
	 ) ORDER BY w.position), '[]') FROM website_block w)`

// saveBlocks keeps the ones that were there, so that the log says what changed about them.
func saveBlocks(ctx context.Context, tx pgx.Tx, list []SavedBlock) error {
	kept := []int64{}
	for _, b := range list {
		kept = append(kept, b.ID)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM website_block WHERE id <> ALL ($1)`, kept); err != nil {
		return err
	}
	for i, b := range list {
		if b.Type == "products" && b.Source == "collection" && b.CollectionID == nil {
			return rest.Invalid("blocks", msg.ChooseBlockCollection())
		}
		id := b.ID
		values := []any{id, i, b.Type, b.Visible, b.CollectionID, strings.TrimSpace(b.Title), b.Source, b.Look, b.Count}
		sql := `UPDATE website_block SET position = $2, visible = $4, collection_id = $5, title = $6, source = $7, look = $8, count = $9 WHERE id = $1 AND type = $3 RETURNING id`
		if id == 0 {
			sql = `INSERT INTO website_block (position, type, visible, collection_id, title, source, look, count) SELECT $2, $3, $4, $5, $6, $7, $8, $9 WHERE $1 = 0 RETURNING id`
		}
		if err := tx.QueryRow(ctx, sql, values...).Scan(&id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM website_block_category WHERE block_id = $1`, id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO website_block_category (block_id, category_id, position)
			SELECT $1, id, min(n) FROM unnest($2::bigint[]) WITH ORDINALITY x (id, n) GROUP BY id`, id, b.CategoryIDs); err != nil {
			return err
		}
		if err := saveBanners(ctx, tx, id, b.Banners); err != nil {
			return err
		}
	}
	return nil
}

func saveBanners(ctx context.Context, tx pgx.Tx, block int64, banners []SavedBanner) error {
	kept := []int64{}
	for _, b := range banners {
		kept = append(kept, b.ID)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM website_banner WHERE block_id = $1 AND id <> ALL ($2)`, block, kept); err != nil {
		return err
	}
	for i, b := range banners {
		var to *int64
		if b.Link == "category" || b.Link == "collection" || b.Link == "product" {
			if to = b.LinkID; to == nil {
				return rest.Invalid("blocks", msg.ChooseBannerLink())
			}
		}
		title := strings.TrimSpace(b.Title)
		if title == "" {
			return rest.Invalid("blocks", msg.CantBeEmpty())
		}
		values := []any{b.ID, i, b.Visible, b.Layout, b.ImageID, b.PhoneImageID, title, strings.TrimSpace(b.Body), strings.TrimSpace(b.Button), b.Link, to, block}
		const links = `CASE WHEN $10 = 'category' THEN $11::bigint END, CASE WHEN $10 = 'collection' THEN $11 END, CASE WHEN $10 = 'product' THEN $11 END`
		const columns = `(position, visible, layout, image_id, phone_image_id, title, body, button, link, category_id, collection_id, product_id, block_id)`
		sql := `UPDATE website_banner SET ` + columns + ` = ($2, $3, $4, $5, $6, $7, $8, $9, $10, ` + links + `, $12) WHERE id = $1 AND block_id = $12`
		if b.ID == 0 {
			sql = `INSERT INTO website_banner ` + columns + ` SELECT $2, $3, $4, $5, $6, $7, $8, $9, $10, ` + links + `, $12 WHERE $1 = 0`
		}
		if err := rest.Changed(tx.Exec(ctx, sql, values...)); err != nil {
			return err
		}
	}
	return nil
}
