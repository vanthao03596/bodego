package catalog

import (
	"context"
	"regexp"
	"strings"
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
	p.AllowAttrs("href").Matching(regexp.MustCompile(`(?i)^(https?|mailto|tel):`)).OnElements("a")
	p.AllowURLSchemes("http", "https", "mailto", "tel")
	p.RequireNoFollowOnLinks(true)
	// Only images of the library. Others would be gone one day, or tell another website who reads this one.
	p.AllowRelativeURLs(true)
	p.AllowAttrs("src").Matching(regexp.MustCompile(`^/images/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)).OnElements("img")
	p.AllowAttrs("alt").OnElements("img")
	// Its caption, and how it stands in the text. The stylesheets of the panel and the website know these values.
	p.AllowElements("figure", "figcaption")
	p.AllowAttrs("data-align").Matching(regexp.MustCompile(`^(left|right)$`)).OnElements("figure")
	p.AllowAttrs("data-width").Matching(regexp.MustCompile(`^(25|50|75)$`)).OnElements("figure")
	return p
}()

var imageTag = regexp.MustCompile(`<img\b[^>]*>`)

// cleanHTML takes out everything but simple formatting and images of the library: this
// text ends up on the shop's website.
func cleanHTML(html string) string {
	return imageTag.ReplaceAllStringFunc(descriptionPolicy.Sanitize(html), func(tag string) string {
		if !strings.Contains(tag, ` src="/images/`) {
			return ""
		}
		return tag
	})
}

// saveDescribed remembers which images the descriptions of products show, in any language, for the library to keep them.
func saveDescribed(ctx context.Context, tx pgx.Tx, products ...int64) error {
	_, err := tx.Exec(ctx, `WITH shown AS (
		  SELECT DISTINCT d.id AS product_id, found[1]::uuid AS image_id
		  FROM (SELECT id, description FROM product WHERE id = ANY ($1) UNION ALL SELECT product_id, description FROM product_translation WHERE product_id = ANY ($1)) d,
		    regexp_matches(d.description, '<img [^>]*src="/images/([0-9a-f-]{36})"', 'g') found),
		gone AS (DELETE FROM description_image o WHERE product_id = ANY ($1)
		  AND NOT EXISTS (SELECT 1 FROM shown s WHERE s.product_id = o.product_id AND s.image_id = o.image_id))
		INSERT INTO description_image (product_id, image_id) SELECT product_id, image_id FROM shown ON CONFLICT DO NOTHING`, products)
	return err
}
