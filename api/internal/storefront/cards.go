package storefront

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
)

// Lists find products in website_card, which has what they sort and choose by. Working that out takes longer the more
// products and orders there are, so a job does it every minute. What customers read of the few products that are shown,
// such as the price, is worked out for them right then (shown), so it's never late.

// cards selects every product on sale.
const cards = `SELECT product_id AS id, category_id, price, sold_out, sold, since, search, translations FROM website_card WHERE since <= now()`

// offers works out what products cost on @channel, by their cheapest variant, and whether they are sold out. "where" is
// a condition on "v", their variants, or empty for all of them.
func offers(where string) string {
	return `SELECT v.product_id, (array_agg(r.price ORDER BY r.price, v.position, v.id))[1] AS price,
	    (array_agg(CASE WHEN v.compare_at_price > r.price THEN v.compare_at_price END ORDER BY r.price, v.position, v.id))[1] AS compare_at_price,
	    max(r.price) > min(r.price) AS ranges, bool_and(coalesce(` + available + `, 1) = 0) AS sold_out
	  FROM variant_prices(1, @currency, @channel, NULL) r (variant, price) CROSS JOIN LATERAL (SELECT (r.variant).*) v JOIN inventory_item i ON i.id = v.inventory_item_id
	  ` + where + ` GROUP BY v.product_id`
}

// recount works out website_card again, and writes only what changed. "search" is what customers search: the title, a
// new line, and the colors and sizes. In the other languages it has the translations too, in front.
var recount = `
	WITH value AS (SELECT o.product_id, x.name FROM product_option o JOIN product_option_value x ON x.option_id = o.id),
	  choice AS (SELECT product_id, string_agg(name, ' ' ORDER BY name) AS names FROM value GROUP BY product_id),
	  translated AS (
	    SELECT product_id, jsonb_object_agg(language, search_text(concat_ws(' ', t.title, p.title, E'\n', w.names, c.names))) AS translations
	    FROM (SELECT product_id, language, title FROM product_translation WHERE title <> '') t
	    FULL JOIN (SELECT v.product_id, t.language, string_agg(t.text, ' ' ORDER BY t.text) AS names
	               FROM value v JOIN word_translation t ON t.kind = 'option' AND md5(t.name) = md5(v.name) GROUP BY v.product_id, t.language) w USING (product_id, language)
	    JOIN product p ON p.id = product_id LEFT JOIN choice c USING (product_id) GROUP BY product_id)
	MERGE INTO website_card c USING (
	  SELECT p.id AS product_id, p.category_id, b.publish_at AS since, o.price, o.sold_out, coalesce(s.sold, 0)::bigint AS sold,
	         search_text(concat_ws(' ', p.title, E'\n', c.names)) AS search, coalesce(t.translations, '{}') AS translations
	  FROM product p JOIN product_publication b ON b.product_id = p.id AND b.channel_id = @channel JOIN (` + offers("") + `) o ON o.product_id = p.id
	  LEFT JOIN choice c ON c.product_id = p.id LEFT JOIN translated t ON t.product_id = p.id
	  LEFT JOIN (SELECT l.product_id, sum(l.quantity) AS sold FROM orders o JOIN order_line l ON l.order_id = o.id
	             WHERE o.cancelled_at IS NULL AND o.created_at > now() - interval '60 days' GROUP BY l.product_id) s ON s.product_id = p.id
	  WHERE p.status = 'active') n ON n.product_id = c.product_id
	WHEN NOT MATCHED THEN INSERT VALUES (n.*)
	WHEN MATCHED AND ROW(c.*) IS DISTINCT FROM ROW(n.*) THEN UPDATE SET (category_id, since, price, sold_out, sold, search, translations) =
	  ROW(n.category_id, n.since, n.price, n.sold_out, n.sold, n.search, n.translations)
	WHEN NOT MATCHED BY SOURCE THEN DELETE`

// CardsArgs is the job that runs recount.
type CardsArgs struct{}

// Kind names the job in the queue.
func (CardsArgs) Kind() string { return "website_cards" }

// CardsWorker runs CardsArgs jobs.
type CardsWorker struct {
	river.WorkerDefaults[CardsArgs]
	service *service
}

// NewCardsWorker returns a worker for the shop's website.
func NewCardsWorker(pool *pgxpool.Pool) *CardsWorker {
	return &CardsWorker{service: &service{pool: pool}}
}

// Timeout is long enough for a million products.
func (*CardsWorker) Timeout(*river.Job[CardsArgs]) time.Duration { return 5 * time.Minute }

// Work does nothing while another one is at it.
func (w *CardsWorker) Work(ctx context.Context, _ *river.Job[CardsArgs]) error {
	m, err := w.service.market(ctx)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, w.service.pool, func(tx pgx.Tx) error {
		var free bool
		if err := tx.QueryRow(ctx, `SELECT pg_try_advisory_xact_lock(hashtext('website_card'))`).Scan(&free); err != nil || !free {
			return err
		}
		_, err := tx.Exec(ctx, recount, m.args())
		return err
	})
}
