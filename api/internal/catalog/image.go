package catalog

import (
	"context"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/microcosm-cc/bluemonday"
)

// ProductImage is an image of a product. Its file is at /images/{id}, and a small
// square of it for lists at /images/{id}?size=thumb.
type ProductImage struct {
	ID  uuid.UUID `json:"id"`
	Alt string    `json:"alt" maxLength:"200" required:"false" doc:"What the image shows, for people who can't see it."`
}

func saveImages(ctx context.Context, tx pgx.Tx, productID int64, images []ProductImage) error {
	if _, err := tx.Exec(ctx, `DELETE FROM product_image WHERE product_id = $1`, productID); err != nil {
		return err
	}
	batch := &pgx.Batch{}
	for i, image := range images {
		batch.Queue(`INSERT INTO product_image (product_id, image_id, alt, position) VALUES ($1, $2, $3, $4)`,
			productID, image.ID, image.Alt, i+1)
	}
	if err := tx.SendBatch(ctx, batch).Close(); err != nil {
		return err
	}
	// A variant can't keep an image that its product no longer has.
	_, err := tx.Exec(ctx, `UPDATE product_variant SET image_ids = ARRAY(SELECT x FROM unnest(image_ids) WITH ORDINALITY u (x, place)
		WHERE x IN (SELECT image_id FROM product_image WHERE product_id = $1) ORDER BY place) WHERE product_id = $1 AND image_ids <> '{}'`, productID)
	return err
}

var descriptionPolicy = func() *bluemonday.Policy {
	p := bluemonday.NewPolicy()
	p.AllowElements("p", "br", "strong", "em", "u", "s", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "hr")
	p.AllowAttrs("href").OnElements("a")
	p.AllowURLSchemes("http", "https", "mailto", "tel")
	p.RequireNoFollowOnLinks(true)
	return p
}()

// cleanHTML takes out everything but simple formatting: this text ends up on
// the shop's website.
func cleanHTML(html string) string { return descriptionPolicy.Sanitize(html) }
