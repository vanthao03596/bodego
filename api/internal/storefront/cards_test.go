package storefront

import (
	"context"
	"fmt"
	"slices"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/demo"
	"github.com/vanthao03596/bodego/api/internal/postgres/pgtest"
	"github.com/vanthao03596/bodego/api/internal/store"
)

func exec(t *testing.T, pool *pgxpool.Pool, sql string, args ...any) {
	t.Helper()
	if _, err := pool.Exec(t.Context(), sql, args...); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
}

// cardsNow are all cards, as text.
func cardsNow(t *testing.T, pool *pgxpool.Pool) []string {
	t.Helper()
	rows, err := pool.Query(t.Context(), `SELECT c::text FROM website_card c ORDER BY product_id`)
	if err != nil {
		t.Fatal(err)
	}
	out, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func newCards(t *testing.T) (*pgxpool.Pool, *service) {
	t.Helper()
	pool := pgtest.New(t)
	shop := &store.Store{DB: pool}
	if err := demo.Fill(t.Context(), pool, shop); err != nil {
		t.Fatal(err)
	}
	return pool, &service{Config: Config{Channel: "Website"}, pool: pool, shop: shop, cards: newCatchUp()}
}

// same fails unless the cards that changed are what working out all of them gives.
func same(t *testing.T, s *service, what string) []string {
	t.Helper()
	m, err := s.catalog(t.Context())
	if err != nil {
		t.Fatalf("%s: %v", what, err)
	}
	got := cardsNow(t, s.pool)
	if err := refreshCards(t.Context(), s.pool, m, true); err != nil {
		t.Fatalf("%s: %v", what, err)
	}
	if want := cardsNow(t, s.pool); !slices.Equal(got, want) {
		for i := range max(len(got), len(want)) {
			if i >= len(got) || i >= len(want) || got[i] != want[i] {
				t.Errorf("%s: %d cards, want %d. The first that differs:\n%s\n%s", what, len(got), len(want), got[min(i, len(got)-1)], want[min(i, len(want)-1)])
				break
			}
		}
	}
	return got
}

// The parts share the example shop, because filling it takes longer than all of them.
func TestCards(t *testing.T) {
	t.Parallel()
	pool, s := newCards(t)
	for _, part := range []struct {
		name string
		test func(*testing.T, *pgxpool.Pool, *service)
	}{
		{"keep up", cardsKeepUp},
		{"stay as they are", cardsStayAsTheyAre},
		{"while orders come in", cardsWhileOrdersComeIn},
		{"job", cardsJob},
		{"in another currency", cardsInAnotherCurrency},
	} {
		t.Run(part.name, func(t *testing.T) { part.test(t, pool, s) })
	}
}

func cardsKeepUp(t *testing.T, pool *pgxpool.Pool, s *service) {
	before := same(t, s, "the first time")
	if len(before) != 15 {
		t.Fatalf("%d cards, want 15", len(before))
	}
	const stockOf = `inventory_item_id IN (SELECT inventory_item_id FROM product_variant WHERE product_id = 2)`
	for _, change := range []struct{ what, sql string }{
		{"a price", `UPDATE product_variant SET price = price - 1000 WHERE product_id = 2 AND position = 2`},
		{"a price before the sale", `UPDATE product_variant SET compare_at_price = price * 2 WHERE product_id = 2`},
		{"the last ones are sold", `UPDATE stock_level SET available = 0 WHERE ` + stockOf},
		{"sold without stock", `UPDATE product_variant SET oversell = true WHERE product_id = 2`},
		{"not any more", `UPDATE product_variant SET oversell = false WHERE product_id = 2`},
		{"stock isn't counted", `UPDATE inventory_item SET tracked = false WHERE id IN (SELECT inventory_item_id FROM product_variant WHERE product_id = 2)`},
		{"it is again", `UPDATE inventory_item SET tracked = true WHERE id IN (SELECT inventory_item_id FROM product_variant WHERE product_id = 2)`},
		{"new stock", `UPDATE stock_level SET available = 3 WHERE ` + stockOf},
		{"no stock at all", `WITH m AS (DELETE FROM stock_movement WHERE ` + stockOf + `) UPDATE stock_level SET available = 0 WHERE ` + stockOf},
		{"stock at a new location", `WITH l AS (INSERT INTO location (name) VALUES ('Mới') RETURNING id) INSERT INTO stock_level (location_id, inventory_item_id, available) SELECT l.id, inventory_item_id, 5 FROM l, product_variant WHERE product_id = 2`},
		{"that is gone", `DELETE FROM stock_level WHERE location_id = (SELECT id FROM location WHERE name = 'Mới')`},
		{"a title", `UPDATE product SET title = 'Áo đũi' WHERE id = 2`},
		{"a category", `UPDATE product SET category_id = 3 WHERE id = 2`},
		{"no category", `UPDATE product SET category_id = NULL WHERE id = 2`},
		{"a draft", `UPDATE product SET status = 'draft' WHERE id = 2`},
		{"on sale again", `UPDATE product SET status = 'active' WHERE id = 2`},
		{"not on the website", `DELETE FROM product_publication WHERE product_id = 2`},
		{"there again", `INSERT INTO product_publication (channel_id, product_id) VALUES (1, 2)`},
		{"from tomorrow", `UPDATE product_publication SET publish_at = now() + interval '1 day' WHERE product_id = 2`},
		{"no translation", `DELETE FROM product_translation WHERE product_id = 2`},
		{"a translation", `INSERT INTO product_translation (product_id, language, title) VALUES (2, 'en', 'Silk shirt')`},
		{"another one", `UPDATE product_translation SET title = 'Linen shirt' WHERE product_id = 2`},
		{"an order", `INSERT INTO order_line (order_id, product_id, title, unit_price, quantity, requires_shipping) SELECT id, 2, 'Áo', 1, 40, true FROM orders WHERE cancelled_at IS NULL ORDER BY created_at DESC LIMIT 1`},
		{"it's cancelled", `UPDATE orders SET cancelled_at = now() WHERE id = (SELECT order_id FROM order_line WHERE quantity = 40)`},
		{"it isn't", `UPDATE orders SET cancelled_at = NULL WHERE id = (SELECT order_id FROM order_line WHERE quantity = 40)`},
		{"it's old", `UPDATE orders SET created_at = now() - interval '61 days' WHERE id = (SELECT order_id FROM order_line WHERE quantity = 40)`},
		{"prices of the website", `INSERT INTO price_list_assignment (price_list_id, channel_id, priority) SELECT id, 1, 1 FROM price_list ORDER BY id LIMIT 1`},
		{"they change", `UPDATE price_list SET adjustment_bps = -2000`},
		{"one of its own", `INSERT INTO price_list_price (price_list_id, variant_id, price) SELECT l.id, v.id, 7000 FROM (SELECT id FROM price_list ORDER BY id LIMIT 1) l, product_variant v WHERE v.product_id = 3`},
		{"another", `UPDATE price_list_price SET price = 8000 WHERE price = 7000`},
		{"without it", `DELETE FROM price_list_price WHERE price = 8000`},
		{"without the list", `DELETE FROM price_list_assignment WHERE channel_id = 1`},
		{"a new product", `WITH p AS (INSERT INTO product (title, handle, status) VALUES ('Mũ', 'mu', 'active') RETURNING id), i AS (INSERT INTO inventory_item (tracked) VALUES (false) RETURNING id),
			b AS (INSERT INTO product_publication (channel_id, product_id) SELECT 1, id FROM p)
			INSERT INTO product_variant (product_id, inventory_item_id, price) SELECT p.id, i.id, 5000 FROM p, i`},
		{"without variants", `DELETE FROM product_variant WHERE product_id = (SELECT id FROM product WHERE handle = 'mu')`},
		{"deleted", `DELETE FROM product WHERE handle = 'mu'`},
	} {
		exec(t, pool, change.sql)
		after := same(t, s, change.what)
		if slices.Equal(before, after) {
			t.Errorf("%s: no card changed, so this tests nothing", change.what)
		}
		before = after
	}
}

func cardsInAnotherCurrency(t *testing.T, pool *pgxpool.Pool, s *service) {
	same(t, s, "the first time")
	exec(t, pool, `INSERT INTO price_list (name, currency, adjustment_bps) VALUES ('USD', 'USD', 1000)`)
	exec(t, pool, `INSERT INTO price_list_assignment (price_list_id) SELECT id FROM price_list WHERE currency = 'USD'`)
	before := same(t, s, "prices in another currency")
	exec(t, pool, `UPDATE regional_setting SET currency = 'USD'`)
	if after := same(t, s, "that is the shop's now"); slices.Equal(before, after) {
		t.Error("the prices stayed the same")
	}
}

// Most changes that lists don't show leave the cards alone: an order would make the next visitor work something out.
func cardsStayAsTheyAre(t *testing.T, pool *pgxpool.Pool, s *service) {
	same(t, s, "the first time")
	for _, sql := range []string{
		`UPDATE product SET description = 'Mới'`,
		`UPDATE stock_level SET available = available + 1, committed = committed + 1 WHERE available > 0`,
		`UPDATE product_variant SET taxable = NOT taxable`,
		`UPDATE inventory_item SET weight_g = 100`,
		`UPDATE orders SET note = 'Gọi trước'`,
	} {
		exec(t, pool, sql)
		if m, err := s.market(t.Context()); err != nil || m.changed {
			t.Errorf("%s: changed %v, %v", sql, m.changed, err)
		}
	}
}

// Orders and visitors come at the same time, to two servers.
func cardsWhileOrdersComeIn(t *testing.T, pool *pgxpool.Pool, s *service) {
	other := &service{Config: s.Config, pool: pool, cards: newCatchUp()}
	exec(t, pool, `UPDATE stock_level SET available = 1000`)
	var all sync.WaitGroup
	fails := make(chan error, 100)
	run := func(f func(ctx context.Context) error) {
		all.Go(func() {
			for range 15 {
				if err := f(t.Context()); err != nil {
					fails <- err
					return
				}
			}
		})
	}
	for i := range 4 {
		run(func(ctx context.Context) error {
			_, err := pool.Exec(ctx, `WITH o AS (INSERT INTO orders (number, currency, subtotal) VALUES (gen_random_uuid(), 'VND', 0) RETURNING id)
				INSERT INTO order_line (order_id, product_id, title, unit_price, quantity, requires_shipping) SELECT id, $1, 'Áo', 1, 1, true FROM o`, i+1)
			return err
		})
		run(func(ctx context.Context) error {
			_, err := pool.Exec(ctx, `UPDATE product_variant SET price = price + 1000 WHERE product_id = $1`, i+1)
			return err
		})
		for _, server := range []*service{s, other} {
			run(func(ctx context.Context) error {
				var price, want int64
				if _, err := server.catalog(ctx); err != nil {
					return err
				}
				if err := pool.QueryRow(ctx, `SELECT price, (SELECT min(price) FROM product_variant WHERE product_id = c.product_id) FROM website_card c WHERE product_id = 9`).Scan(&price, &want); err != nil {
					return err
				}
				if price != want {
					return fmt.Errorf("a product that nobody changes costs %d, want %d", price, want)
				}
				return nil
			})
		}
	}
	all.Wait()
	close(fails)
	for err := range fails {
		t.Error(err)
	}
	same(t, s, "after 60 orders")
	if left := len(changesNow(t, pool)); left > 0 {
		t.Errorf("%d changes are left", left)
	}
}

func changesNow(t *testing.T, pool *pgxpool.Pool) (ids []int64) {
	t.Helper()
	if err := pool.QueryRow(t.Context(), `SELECT coalesce(array_agg(id), '{}') FROM website_card_change`).Scan(&ids); err != nil {
		t.Fatal(err)
	}
	return ids
}

// Nothing in the database changes when an order gets too old, so only the job sees that.
func cardsJob(t *testing.T, pool *pgxpool.Pool, s *service) {
	before := same(t, s, "the first time")
	exec(t, pool, `UPDATE website_card SET sold = sold + 5`)
	worker := NewCardsWorker(pool, "Website")
	if err := worker.Work(t.Context(), &river.Job[CardsArgs]{}); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(before, cardsNow(t, pool)) {
		t.Error("the sales are still wrong")
	}
	if err := NewCardsWorker(pool, "Không có").Work(t.Context(), &river.Job[CardsArgs]{}); err != nil {
		t.Errorf("a shop without a website: %v", err)
	}
}
