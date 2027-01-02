// Package review is where staff read what customers say about products, and decide what the website shows.
package review

import (
	"context"
	"net/http"
	"strings"
	"time"
	"unicode"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Bought are the variants of its product that the customer of review "r" has, as JSON. What they sent back only counts
// when nothing else is left.
const Bought = `(SELECT coalesce(json_agg(DISTINCT l.variant_title) FILTER (WHERE l.variant_title <> ''), '[]') FROM (
	SELECT variant_title, kept, bool_or(kept) OVER () AS some FROM (
	  SELECT l.variant_title, l.quantity > coalesce((SELECT sum(quantity) FROM refund_line WHERE order_line_id = l.id), 0) AS kept
	  FROM order_line l WHERE l.order_id = r.order_id AND l.product_id = r.product_id) l) l WHERE l.kept = l.some)`

// Photos are those of review "r", as JSON.
const Photos = `(SELECT coalesce(json_agg(json_build_object('id', i.id, 'width', i.width, 'height', i.height) ORDER BY p.position), '[]')
	FROM review_image p JOIN image i ON i.id = p.image_id WHERE p.review_id = r.id)`

// Photo is one that the customer added, at /images/{id}.
type Photo struct {
	ID     uuid.UUID `json:"id"`
	Width  *int      `json:"width" doc:"In pixels."`
	Height *int      `json:"height"`
}

// Review is what a customer says about a product that they bought.
type Review struct {
	ID          int64      `json:"id"`
	ProductID   int64      `json:"productId"`
	Title       string     `json:"title" doc:"Of the product."`
	ImageID     *uuid.UUID `json:"imageId" doc:"Of the product."`
	Variants    []string   `json:"variants" nullable:"false" doc:"The ones they bought. Empty for a product without options."`
	OrderID     int64      `json:"orderId"`
	OrderNumber string     `json:"orderNumber"`
	Rating      int64      `json:"rating" doc:"One to five stars."`
	Fit         string     `json:"fit" enum:",tight,right,loose" doc:"Empty when they didn't say."`
	Body        string     `json:"body"`
	Author      string     `json:"author" doc:"What they want to be called on the website. Empty when they didn't say."`
	Photos      []Photo    `json:"photos" nullable:"false"`
	Status      string     `json:"status" enum:"waiting,published,declined"`
	Reason      string     `json:"reason" enum:",spam,rude,obscene,private,illegal" doc:"Why it was declined."`
	Reply       string     `json:"reply" doc:"What the shop says to it, below it on the website."`
	WrittenAt   time.Time  `json:"writtenAt" doc:"When the customer last changed it."`
}

// Counts are for the menu and the tabs.
type Counts struct {
	Waiting int64 `json:"waiting" doc:"Nobody has read these yet."`
}

const columns = `SELECT r.id, r.product_id, p.title, (SELECT image_id FROM product_image WHERE product_id = p.id ORDER BY position LIMIT 1) AS image_id, ` + Bought + ` AS variants,
	r.order_id, o.number AS order_number, r.rating, coalesce(r.fit, '') AS fit, r.body, r.author, ` + Photos + ` AS photos, r.status, coalesce(r.reason, '') AS reason, r.reply, r.written_at
	FROM product_review r JOIN product p ON p.id = r.product_id JOIN orders o ON o.id = r.order_id`

func read(ctx context.Context, db rest.DB, id int64) (Review, error) {
	return rest.Row[Review](ctx, db, columns+` WHERE r.id = $1`, id)
}

// hide masks the phone numbers in what customers wrote. Everyone can read what is published.
func hide(ctx context.Context, shop string, r *Review) {
	if r.Status != "published" {
		customer.HideContacts(ctx, shop, &r.Body)
		customer.HideContacts(ctx, shop, &r.Author)
	}
}

// Waiting counts the reviews that nobody has read yet.
func Waiting(ctx context.Context, db rest.DB) (count int64, err error) {
	err = db.QueryRow(ctx, `SELECT count(*) FROM product_review WHERE status = 'waiting'`).Scan(&count)
	return count, err
}

// Answer is what staff do with a review.
type Answer struct {
	Status    string    `json:"status" enum:"published,declined" required:"false" doc:"Left out: it stays as it is."`
	Reason    string    `json:"reason" enum:",spam,rude,obscene,private,illegal" required:"false" doc:"Needed to decline it. Few stars aren't one: the law only lets shops leave out what breaks it."`
	Reply     *string   `json:"reply" maxLength:"1000" required:"false" doc:"Left out: it stays as it is. Empty: none."`
	WrittenAt time.Time `json:"writtenAt" doc:"Of the review that they read. If the customer has changed it since, nothing is saved and the answer is a 409."`
}

// Register adds the routes of the panel.
func Register(api huma.API, pool *pgxpool.Pool) {
	type listInput struct {
		rest.ListQuery
		Status string `query:"status" enum:"waiting,published,declined"`
		Rating int64  `query:"rating" minimum:"0" maximum:"5" doc:"0: any."`
		Photos bool   `query:"photos" doc:"Only the ones with photos."`
	}
	activity.List(api, pool, "/v1/reviews", "List what customers say about products", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[Review]], error) {
		shop, err := country.OfShop(ctx, pool)
		if err != nil {
			return nil, err
		}
		page, err := rest.Find[Review](ctx, pool, in.ListQuery, rest.List{
			// Who can't see a phone number in it can't look for one either.
			SQL: columns + ` WHERE ` + rest.Found(`concat_ws(' ', o.number, p.title, CASE WHEN @contacts OR r.status = 'published' THEN r.author || ' ' || r.body END)`) + `
				AND (@status = '' OR r.status = @status) AND (@rating = 0 OR r.rating = @rating)
				AND (NOT @photos OR EXISTS (SELECT 1 FROM review_image WHERE review_id = r.id))`,
			Args:      pgx.NamedArgs{"status": in.Status, "rating": in.Rating, "photos": in.Photos, "contacts": auth.Can(ctx, auth.ContactsView)},
			Sorts:     map[string]string{"": "written_at", "writtenAt": "written_at"},
			PageFirst: true,
		})
		for i := range page.Items {
			hide(ctx, shop, &page.Items[i])
		}
		return rest.Reply(page, err)
	}, auth.Needs(auth.ProductsView))
	rest.Handle(api, http.MethodGet, "/v1/reviews/counts", "Count the reviews that wait for an answer", func(ctx context.Context, _ *struct{}) (*rest.Output[Counts], error) {
		count, err := Waiting(ctx, pool)
		return rest.Reply(Counts{count}, err)
	}, auth.Needs(auth.ProductsView))
	rest.Handle(api, http.MethodPatch, "/v1/reviews/{id}", "Publish a review, decline it or reply to it", func(ctx context.Context, in *rest.Change[Answer]) (*rest.Output[Review], error) {
		shop, err := country.OfShop(ctx, pool)
		if err != nil {
			return nil, err
		}
		out, err := activity.Save(ctx, pool, "reviews", in.ID, func(tx pgx.Tx) (int64, error) { return in.ID, save(ctx, tx, in.ID, in.Body) }, read)
		if err == nil {
			hide(ctx, shop, &out.Body)
		}
		return out, err
	}, auth.Needs(auth.ReviewsEdit))
}

func save(ctx context.Context, tx pgx.Tx, id int64, in Answer) error {
	var written time.Time
	if err := tx.QueryRow(ctx, `SELECT written_at FROM product_review WHERE id = $1 FOR UPDATE`, id).Scan(&written); err != nil {
		return err
	}
	// Nobody publishes what they haven't read.
	if !written.Equal(in.WrittenAt) {
		return rest.Conflict(msg.ReviewWasChanged())
	}
	if in.Status == "declined" && in.Reason == "" {
		return rest.Invalid("reason", msg.ChooseReasonToDecline())
	}
	if in.Reply != nil {
		if _, err := tx.Exec(ctx, `UPDATE product_review SET reply = $2 WHERE id = $1`, id, Tidy(*in.Reply)); err != nil {
			return err
		}
	}
	if in.Status == "" {
		return nil
	}
	_, err := tx.Exec(ctx, `UPDATE product_review SET status = $2, reason = CASE WHEN $2 = 'declined' THEN $3 END WHERE id = $1`, id, in.Status, in.Reason)
	return err
}

// Tidy is a text of several lines, without the signs that nobody sees and with no more than one space or empty line in a row.
func Tidy(text string) string {
	var out []string
	for line := range strings.Lines(text) {
		line = strings.Join(strings.Fields(strings.Map(visible, line)), " ")
		if line != "" || len(out) > 0 && out[len(out)-1] != "" {
			out = append(out, line)
		}
	}
	return strings.TrimSpace(strings.Join(out, "\n"))
}

func visible(r rune) rune {
	if unicode.IsControl(r) && !unicode.IsSpace(r) {
		return -1
	}
	return r
}
