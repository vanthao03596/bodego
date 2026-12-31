package storefront

import (
	"context"
	"errors"
	"log/slog"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
)

// cards selects every product on sale. website_card has what lists sort and choose by, worked out before anyone asks:
// from the prices, stock and orders of all products, it takes longer the more there are of them.
const cards = `SELECT product_id AS id, category_id, price, compare_at_price, ranges, sold_out, sold, since, search, translations
	FROM website_card WHERE since <= now()`

// changedCards are products whose cards are out of date. Triggers write them down: see migration 62.
const changedCards = `SELECT coalesce(array_agg(id), '{}'), coalesce(array_agg(DISTINCT product_id) FILTER (WHERE product_id IS NOT NULL), '{}'),
	coalesce(bool_or(product_id IS NULL), false) OR NOT EXISTS (SELECT 1 FROM website_card_basis WHERE channel_id = $1 AND currency = $2) FROM website_card_change`

// saveCards works out the cards of the products for which "which" holds, with "sold" from "sales". It takes them off
// website_card_change in the same statement, so that both see the same orders and none counts twice.
func saveCards(done, which, sales, sold string) string {
	return `WITH done AS (` + done + `), sales AS (` + sales + `), price AS (
	  SELECT x.product_id, (array_agg(x.price ORDER BY x.price, x.position, x.id))[1] AS price, (array_agg(x.compare_at_price ORDER BY x.price, x.position, x.id))[1] AS compare_at_price,
	         max(x.price) > min(x.price) AS ranges, bool_and(x.available = 0) IS TRUE AS sold_out
	  FROM (SELECT (v).product_id, (v).id, (v).position, (v).compare_at_price, price,
	               CASE WHEN i.tracked AND NOT (v).oversell THEN greatest(0, coalesce(s.available, 0)) ELSE 1 END AS available
	        FROM variant_prices(1, @currency, @channel, NULL) r (v, price) JOIN inventory_item i ON i.id = (v).inventory_item_id
	        LEFT JOIN (SELECT inventory_item_id, max(available) AS available FROM stock_level
	                   WHERE inventory_item_id IN (SELECT inventory_item_id FROM product_variant WHERE product_id ` + which + `) GROUP BY inventory_item_id) s ON s.inventory_item_id = i.id
	        WHERE (v).product_id ` + which + `) x
	  GROUP BY x.product_id)
	INSERT INTO website_card AS c (product_id, category_id, since, price, compare_at_price, ranges, sold_out, sold, search, translations)
	SELECT p.id, p.category_id, CASE WHEN p.status = 'active' AND price.price IS NOT NULL THEN b.publish_at END, price.price,
	       CASE WHEN price.compare_at_price > price.price THEN price.compare_at_price END, coalesce(price.ranges, false), coalesce(price.sold_out, true),
	       coalesce(sales.sold, 0), search_text(p.title),
	       (SELECT coalesce(jsonb_object_agg(language, search_text(title)), '{}') FROM product_translation WHERE product_id = p.id AND title <> '')
	FROM product p LEFT JOIN price ON price.product_id = p.id LEFT JOIN sales ON sales.product_id = p.id
	LEFT JOIN product_publication b ON b.product_id = p.id AND b.channel_id = @channel
	WHERE p.id ` + which + `
	ON CONFLICT (product_id) DO UPDATE SET category_id = EXCLUDED.category_id, since = EXCLUDED.since, price = EXCLUDED.price, compare_at_price = EXCLUDED.compare_at_price,
	  ranges = EXCLUDED.ranges, sold_out = EXCLUDED.sold_out, sold = ` + sold + `, search = EXCLUDED.search, translations = EXCLUDED.translations
	WHERE (c.category_id, c.since, c.price, c.compare_at_price, c.ranges, c.sold_out, c.sold, c.search, c.translations) IS DISTINCT FROM
	  (EXCLUDED.category_id, EXCLUDED.since, EXCLUDED.price, EXCLUDED.compare_at_price, EXCLUDED.ranges, EXCLUDED.sold_out, ` + sold + `, EXCLUDED.search, EXCLUDED.translations)`
}

var (
	saveChangedCards = saveCards(`DELETE FROM website_card_change WHERE id = ANY (@changes) RETURNING product_id, sold`, `= ANY (@products)`,
		`SELECT product_id, sum(sold)::bigint AS sold FROM done GROUP BY product_id`, `c.sold + EXCLUDED.sold`)
	saveAllCards = saveCards(`DELETE FROM website_card_change`, `IS NOT NULL`,
		`SELECT l.product_id, sum(l.quantity) AS sold FROM orders o JOIN order_line l ON l.order_id = o.id
		 WHERE o.cancelled_at IS NULL AND o.created_at > now() - interval '60 days' GROUP BY l.product_id`, `EXCLUDED.sold`)
)

// cardsLock makes sure that only one server works on the cards at a time.
const cardsLock = 7_263_549_811

// refreshCards works out the cards that changed, or all of them.
func refreshCards(ctx context.Context, pool *pgxpool.Pool, m market, all bool) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1)`, cardsLock); err != nil {
			return err
		}
		var changes, products []int64
		var everything bool
		if err := tx.QueryRow(ctx, changedCards, m.channel, m.currency).Scan(&changes, &products, &everything); err != nil {
			return err
		}
		args := m.args()
		if !all && !everything {
			if len(changes) == 0 {
				return nil
			}
			args["changes"], args["products"] = changes, products
			if _, err := tx.Exec(ctx, saveChangedCards, args); err != nil {
				return err
			}
			_, err := tx.Exec(ctx, `DELETE FROM website_card c WHERE product_id = ANY ($1) AND NOT EXISTS (SELECT 1 FROM product WHERE id = c.product_id)`, products)
			return err
		}
		if _, err := tx.Exec(ctx, saveAllCards, args); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM website_card c WHERE NOT EXISTS (SELECT 1 FROM product WHERE id = c.product_id)`); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO website_card_basis (channel_id, currency) VALUES ($1, $2)
			ON CONFLICT (id) DO UPDATE SET channel_id = EXCLUDED.channel_id, currency = EXCLUDED.currency`, m.channel, m.currency)
		return err
	})
}

// catchUp lets one visitor at a time refresh the cards. The others wait for that without a connection to the
// database, and don't do it again.
type catchUp struct {
	turn  chan struct{}
	begun atomic.Int64
	done  int64 // The last one that worked. Only for who has the turn.
}

const (
	// refreshTime is how long a refresh may take. One of 100,000 products takes 5 seconds.
	refreshTime = 20 * time.Second
	// patience is how long visitors wait for one before they see the cards as they were. Only a change of all
	// prices in a large shop takes that long.
	patience = 2 * time.Second
)

func newCatchUp() *catchUp { return &catchUp{turn: make(chan struct{}, 1)} }

// catalog is market for whoever reads cards. They are up to date then: nobody sees a price or a product that staff have
// changed already.
func (s *service) catalog(ctx context.Context) (market, error) {
	begun := s.cards.begun.Load()
	m, err := s.market(ctx)
	if err != nil || m.filled && !m.changed {
		return m, err
	}
	var late <-chan time.Time // Never, without any cards to show.
	if m.filled {
		late = time.After(patience)
	}
	select {
	case s.cards.turn <- struct{}{}:
	case <-late:
		return m, nil
	case <-ctx.Done():
		return m, ctx.Err()
	}
	if s.cards.done > begun { // It began after the look at what changed, so it had all of that.
		<-s.cards.turn
		return m, nil
	}
	finished := make(chan error, 1)
	go func() {
		defer func() { <-s.cards.turn }()
		// It goes on when this visitor leaves, or a slow one would never be done.
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), refreshTime)
		defer cancel()
		now := s.cards.begun.Add(1)
		err := refreshCards(ctx, s.pool, m, false)
		if err == nil {
			s.cards.done = now
		}
		finished <- err
	}()
	select {
	case err = <-finished:
	case <-late:
	case <-ctx.Done():
		err = ctx.Err()
	}
	if err != nil && m.filled && ctx.Err() == nil {
		slog.ErrorContext(ctx, "the website shows cards that are out of date", "err", err)
		err = nil
	}
	return m, err
}

// CardsArgs is the job that works out all cards again: orders get too old to count as sales, which changes nothing in
// the database. It also does so before the first visitor comes.
type CardsArgs struct{}

// Kind names the job in the queue.
func (CardsArgs) Kind() string { return "website_cards" }

// CardsWorker runs CardsArgs jobs.
type CardsWorker struct {
	river.WorkerDefaults[CardsArgs]
	service *service
}

// NewCardsWorker returns a worker for the sales channel with this name.
func NewCardsWorker(pool *pgxpool.Pool, channel string) *CardsWorker {
	return &CardsWorker{service: &service{Config: Config{Channel: channel}, pool: pool}}
}

// Timeout is long enough for a million products.
func (*CardsWorker) Timeout(*river.Job[CardsArgs]) time.Duration { return 5 * time.Minute }

// Work does nothing when there is no such channel.
func (w *CardsWorker) Work(ctx context.Context, _ *river.Job[CardsArgs]) error {
	m, err := w.service.market(ctx)
	if errors.As(err, new(refusal)) {
		return nil
	}
	if err != nil {
		return err
	}
	return refreshCards(ctx, w.service.pool, m, true)
}
