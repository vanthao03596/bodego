package storefront

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"unicode/utf8"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/media"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/review"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
	"github.com/vanthao03596/bodego/api/internal/translation"
)

// Reviews are what customers say about a product. Only what staff published counts.
type Reviews struct {
	Count   int64    `json:"count"`
	Average float64  `json:"average" doc:"Stars, to one decimal. 0 when there are no reviews."`
	Stars   []int64  `json:"stars" nullable:"false" doc:"How many gave one star, two, and so on up to five."`
	Tight   int64    `json:"tight" doc:"How many say that it's too small for them."`
	Right   int64    `json:"right"`
	Loose   int64    `json:"loose"`
	Photos  int64    `json:"photos" doc:"How many have photos."`
	Items   []Review `json:"items" nullable:"false" db:"-" doc:"The first page of them, the newest first."`
}

// Review is one of them.
type Review struct {
	ID       int64          `json:"id"`
	Rating   int64          `json:"rating"`
	Fit      string         `json:"fit" enum:",tight,right,loose"`
	Body     string         `json:"body" doc:"Plain text with line breaks. Empty when they only gave stars."`
	Author   string         `json:"author" doc:"Empty when they didn't say."`
	Variants []string       `json:"variants" nullable:"false" doc:"What they bought, in the language of the page."`
	Photos   []review.Photo `json:"photos" nullable:"false"`
	Reply    string         `json:"reply" doc:"Of the shop."`
	At       time.Time      `json:"at"`
}

// ReviewPage is one page of them.
type ReviewPage struct {
	Items []Review `json:"items" nullable:"false"`
	Total int      `json:"total" doc:"Of the ones that were asked for."`
}

// Reviewable is a product that the customer of an order has, and what they said about it.
type Reviewable struct {
	ProductID int64      `json:"productId"`
	Title     string     `json:"title"`
	Variants  []string   `json:"variants" nullable:"false"`
	ImageID   *uuid.UUID `json:"imageId"`
	AskFit    bool       `json:"askFit" doc:"Whether it comes in sizes to wear."`
	Review    *OwnReview `json:"review" doc:"Null until they write one."`
}

// OwnReview is a review as the customer who wrote it sees it.
type OwnReview struct {
	Rating int64          `json:"rating"`
	Fit    string         `json:"fit" enum:",tight,right,loose"`
	Body   string         `json:"body"`
	Author string         `json:"author"`
	Photos []review.Photo `json:"photos" nullable:"false"`
	Status string         `json:"status" enum:"waiting,published,declined"`
	Reason string         `json:"reason" enum:",spam,rude,obscene,private,illegal" doc:"Why the shop doesn't publish it."`
	Reply  string         `json:"reply" doc:"Of the shop, once it's published."`
}

// ReviewRequest is what a customer says about a product that they bought. It takes the place of what they said before.
type ReviewRequest struct {
	ProductID int64       `json:"productId" minimum:"1"`
	Rating    int64       `json:"rating" minimum:"1" maximum:"5"`
	Fit       string      `json:"fit" enum:",tight,right,loose" required:"false"`
	Body      string      `json:"body" maxLength:"2000" required:"false"`
	Author    string      `json:"author" maxLength:"50" required:"false" doc:"What to call them on the website."`
	PhotoIDs  []uuid.UUID `json:"photoIds" maxItems:"5" uniqueItems:"true" required:"false"`
}

type lookupReview struct {
	Lookup
	ReviewRequest
}

// PhotoRequest is a photo for a review.
type PhotoRequest struct {
	Photo []byte `json:"photo" doc:"The file, in Base64."`
}

type lookupPhoto struct {
	Lookup
	PhotoRequest
}

// UploadedPhoto is one that the customer can add to their review within a day.
type UploadedPhoto struct {
	ID uuid.UUID `json:"id"`
}

const (
	// reviewsShown is how many reviews a page has.
	reviewsShown = 6
	// Someone with an order can't fill the shop with them: for one order, in lookupWindow.
	maxReviewTries = 30
	maxPhotoTries  = 60
)

// stars are what a Card says about the reviews of product "card".
const stars = `(SELECT count(*) FROM product_review WHERE product_id = card.id AND status = 'published') AS review_count,
	(SELECT coalesce(round(avg(rating), 1), 0)::float8 FROM product_review WHERE product_id = card.id AND status = 'published') AS rating`

// wearable is whether product "p" comes in sizes to wear. The names of options are up to the shop, so it goes by the
// values: letters such as XL are always sizes, and numbers such as 39 are when the option is called so.
const wearable = `EXISTS (SELECT 1 FROM product_option o JOIN product_option_value x ON x.option_id = o.id WHERE o.product_id = p.id
	AND (x.name ~* '^([2-9]?x{0,4}[sl]|m|free ?size)$' OR x.name ~ '^[1-9][0-9]([.,]5)?$' AND search_text(o.name) ~ '\m(size|co|kich co|kich thuoc)\M'))`

// which are the reviews that customers can choose to read.
var which = map[string]string{
	"all": "true", "photos": "EXISTS (SELECT 1 FROM review_image WHERE review_id = r.id)", "5": "r.rating = 5", "4": "r.rating = 4", "low": "r.rating <= 3",
}

func (s *service) registerReviews(api huma.API) {
	type input struct {
		Handle string `path:"handle" maxLength:"200"`
		Only   string `query:"only" enum:"all,photos,5,4,low" default:"all" doc:"low: three stars and fewer."`
		Page   int    `query:"page" minimum:"1" maximum:"1000" default:"1"`
	}
	handle(s, api, http.MethodGet, "/products/{handle}/reviews", "List what customers say about a product", func(ctx context.Context, in *input) (*rest.Output[ReviewPage], error) {
		var id int64
		if err := s.pool.QueryRow(ctx, `SELECT p.id FROM product p, channel c WHERE c.website AND p.handle = $1 AND p.status = 'active' AND on_channel(p.id, c.id)`, in.Handle).Scan(&id); err != nil {
			return nil, err
		}
		page, err := s.reviews(ctx, id, in.Only, in.Page)
		if err != nil {
			return nil, err
		}
		names, err := s.names(ctx)
		if err != nil {
			return nil, err
		}
		translateReviews(names, page.Items)
		return rest.Reply(page, names.Apply(ctx, s.pool))
	})

	large := func(op *huma.Operation) {
		op.MaxBodyBytes = media.MaxPhotoBytes/3*4 + 1<<10 // In Base64.
		op.BodyReadTimeout = 14 * time.Second             // Just under the server's own limit.
	}
	handle(s, api, http.MethodPost, "/carts/{id}/order/reviews", "Say something about a product of the order a cart became", func(ctx context.Context, in *cartInput[ReviewRequest]) (*rest.Output[Order], error) {
		return rest.Reply(s.writeReview(ctx, in.Body, func() (Order, error) { return s.orderOf(ctx, in.ID) }))
	})
	handle(s, api, http.MethodPost, "/orders/lookup/reviews", "Say something about a product of an order found by its number and phone number", func(ctx context.Context, in *lookupInput[lookupReview]) (*rest.Output[Order], error) {
		return rest.Reply(s.writeReview(ctx, in.Body.ReviewRequest, func() (Order, error) { return s.lookup(ctx, in.visitor(), in.Body.Lookup) }))
	})
	handle(s, api, http.MethodPost, "/carts/{id}/order/photos", "Upload a photo for a review of the order a cart became", func(ctx context.Context, in *cartInput[PhotoRequest]) (*rest.Output[UploadedPhoto], error) {
		order, err := s.orderOf(ctx, in.ID)
		if err != nil {
			return nil, err
		}
		return rest.Reply(s.addPhoto(ctx, order, in.Body.Photo))
	}, large)
	handle(s, api, http.MethodPost, "/orders/lookup/photos", "Upload a photo for a review of an order found by its number and phone number", func(ctx context.Context, in *lookupInput[lookupPhoto]) (*rest.Output[UploadedPhoto], error) {
		order, err := s.lookup(ctx, in.visitor(), in.Body.Lookup)
		if err != nil {
			return nil, err
		}
		return rest.Reply(s.addPhoto(ctx, order, in.Body.Photo))
	}, large)
}

func (s *service) reviews(ctx context.Context, product int64, only string, page int) (ReviewPage, error) {
	rows, err := rest.Rows[struct {
		Total int
		Review
	}](ctx, s.pool, `SELECT count(*) OVER () AS total, r.id, r.rating, coalesce(r.fit, '') AS fit, r.body, r.author, `+review.Bought+` AS variants, `+review.Photos+` AS photos, r.reply, r.written_at AS at
		FROM product_review r WHERE r.product_id = $1 AND r.status = 'published' AND `+which[only]+` ORDER BY r.written_at DESC, r.id DESC LIMIT $2 OFFSET $3`,
		product, reviewsShown, (page-1)*reviewsShown)
	out := ReviewPage{Items: make([]Review, len(rows))}
	for i, row := range rows {
		out.Total, out.Items[i] = row.Total, row.Review
	}
	return out, err
}

// readReviews is for the product's own page.
func (s *service) readReviews(ctx context.Context, product int64) (out Reviews, err error) {
	if out, err = rest.Row[Reviews](ctx, s.pool, `SELECT count(*) AS count, coalesce(round(avg(rating), 1), 0)::float8 AS average,
		  ARRAY[count(*) FILTER (WHERE rating = 1), count(*) FILTER (WHERE rating = 2), count(*) FILTER (WHERE rating = 3), count(*) FILTER (WHERE rating = 4), count(*) FILTER (WHERE rating = 5)] AS stars,
		  count(*) FILTER (WHERE fit = 'tight') AS tight, count(*) FILTER (WHERE fit = 'right') AS right, count(*) FILTER (WHERE fit = 'loose') AS loose,
		  (SELECT count(DISTINCT p.review_id) FROM review_image p JOIN product_review r ON r.id = p.review_id WHERE r.product_id = $1 AND r.status = 'published') AS photos
		FROM product_review WHERE product_id = $1 AND status = 'published'`, product); err != nil {
		return out, err
	}
	page, err := s.reviews(ctx, product, "all", 1)
	out.Items = page.Items
	return out, err
}

func translateReviews(names *translation.Names, list []Review) {
	for i := range list {
		for j := range list[i].Variants {
			names.Variant(&list[i].Variants[j])
		}
	}
}

// addReviews fills in what the customer can say something about: what has arrived.
func (s *service) addReviews(ctx context.Context, o *Order) (err error) {
	o.ReviewAs = shortName(o.ShipTo)
	o.Reviewable, err = rest.Rows[Reviewable](ctx, s.pool, `
		SELECT r.product_id, r.title, `+review.Bought+` AS variants, `+wearable+` AS ask_fit,
		  coalesce((SELECT image_id FROM product_variant WHERE id = r.variant_id), `+photoOf("p.id")+`) AS image_id,
		  (SELECT json_build_object('rating', r.rating, 'fit', coalesce(r.fit, ''), 'body', r.body, 'author', r.author, 'photos', `+review.Photos+`,
		     'status', r.status, 'reason', coalesce(r.reason, ''), 'reply', CASE r.status WHEN 'published' THEN r.reply ELSE '' END)
		   FROM product_review r WHERE r.order_id = $1 AND r.product_id = p.id) AS review
		FROM (SELECT l.order_id, l.product_id, (array_agg(l.title ORDER BY l.id))[1] AS title, (array_agg(l.variant_id ORDER BY l.id))[1] AS variant_id, min(l.id) AS line
		      FROM order_line l WHERE l.order_id = $1 AND EXISTS (SELECT 1 FROM fulfillment_order_line w JOIN fulfillment_line x ON x.fulfillment_order_line_id = w.id
		        JOIN fulfillment f ON f.id = x.fulfillment_id WHERE w.order_line_id = l.id AND f.delivery_status = 'delivered')
		      GROUP BY l.order_id, l.product_id) r
		JOIN product p ON p.id = r.product_id ORDER BY r.line`, o.ID)
	return err
}

// shortName is what to call a customer on the website, such as "Thu H.": they know that it's them, and nobody else does.
func shortName(a address.Address) string {
	name, family := strings.TrimSpace(a.FirstName), strings.TrimSpace(a.LastName)
	if name == "" {
		name, family = family, ""
	}
	if strings.ContainsAny(name+family, "@0123456789") || utf8.RuneCountInString(name) > 40 {
		return ""
	}
	if family != "" {
		_, size := utf8.DecodeRuneInString(family)
		name += " " + family[:size] + "."
	}
	return name
}

// addPhoto keeps a photo for a review that isn't sent yet.
func (s *service) addPhoto(ctx context.Context, order Order, data []byte) (UploadedPhoto, error) {
	if len(order.Reviewable) == 0 {
		return UploadedPhoto{}, conflict(msg.ReviewAfterDelivery())
	}
	if !s.lookups.allow("photo "+order.Number, maxPhotoTries, time.Now()) {
		return UploadedPhoto{}, refuse(http.StatusTooManyRequests, msg.TooManyReturnRequests())
	}
	id, err := s.photos.Add(ctx, data)
	if errors.Is(err, media.ErrNotAPhoto) {
		err = invalid("photo", msg.NotAPhoto())
	}
	return UploadedPhoto{id}, err
}

// writeReview records what a customer says about a product of the order that find gets. Staff read it before anyone else
// does, also when it was published before.
func (s *service) writeReview(ctx context.Context, in ReviewRequest, find func() (Order, error)) (Order, error) {
	order, err := find()
	if err != nil {
		return Order{}, err
	}
	at := slices.IndexFunc(order.Reviewable, func(r Reviewable) bool { return r.ProductID == in.ProductID })
	if at < 0 {
		return Order{}, conflict(msg.ReviewAfterDelivery())
	}
	if !s.lookups.allow("review "+order.Number, maxReviewTries, time.Now()) {
		return Order{}, refuse(http.StatusTooManyRequests, msg.TooManyReturnRequests())
	}
	if !order.Reviewable[at].AskFit {
		in.Fit = ""
	}
	in.Body, in.Author = review.Tidy(in.Body), strings.Join(strings.Fields(review.Tidy(in.Author)), " ")
	if in.PhotoIDs == nil {
		in.PhotoIDs = []uuid.UUID{}
	}
	if err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error { return saveReview(ctx, tx, order.ID, in) }); err != nil {
		return Order{}, err
	}
	return find()
}

func saveReview(ctx context.Context, tx pgx.Tx, order int64, in ReviewRequest) error {
	var id int64
	// The first one of two at once adds it, and the other waits here and then changes it.
	err := tx.QueryRow(ctx, `INSERT INTO product_review (order_id, product_id, rating, fit, body, author) VALUES ($1, $2, $3, nullif($4, ''), $5, $6)
		ON CONFLICT (order_id, product_id) DO NOTHING RETURNING id`, order, in.ProductID, in.Rating, in.Fit, in.Body, in.Author).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		var same bool
		if err := tx.QueryRow(ctx, `SELECT id, (rating, coalesce(fit, ''), body, author) = ($3, $4, $5, $6)
			  AND ARRAY(SELECT image_id FROM review_image WHERE review_id = r.id ORDER BY position) = $7::uuid[]
			FROM product_review r WHERE order_id = $1 AND product_id = $2 FOR UPDATE`, order, in.ProductID, in.Rating, in.Fit, in.Body, in.Author, in.PhotoIDs).Scan(&id, &same); err != nil {
			return err
		}
		if same { // Sent again after the answer got lost, or saved without a change.
			return nil
		}
		_, err = tx.Exec(ctx, `UPDATE product_review SET rating = $2, fit = nullif($3, ''), body = $4, author = $5, status = 'waiting', reason = NULL, written_at = now() WHERE id = $1`,
			id, in.Rating, in.Fit, in.Body, in.Author)
	}
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM review_image WHERE review_id = $1`, id); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `INSERT INTO review_image (review_id, position, image_id) SELECT $1, x.position, i.id FROM unnest($2::uuid[]) WITH ORDINALITY x (id, position)
		JOIN image i ON i.id = x.id WHERE i.from_customer AND NOT EXISTS (SELECT 1 FROM review_image WHERE image_id = i.id)`, id, in.PhotoIDs)
	if err == nil && int(tag.RowsAffected()) < len(in.PhotoIDs) {
		err = invalid("photoIds", msg.ReviewPhotoGone())
	}
	return err
}
