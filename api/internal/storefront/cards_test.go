package storefront

import (
	"cmp"
	"reflect"
	"slices"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/demo"
	"github.com/vanthao03596/bodego/api/internal/postgres/pgtest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// cardShop is the example shop, with what a test does to it.
type cardShop struct {
	t       *testing.T
	pool    *pgxpool.Pool
	service *service
}

func newCardShop(t *testing.T) cardShop {
	t.Helper()
	t.Parallel()
	pool := pgtest.New(t)
	shop := &store.Store{DB: pool}
	if err := demo.Fill(t.Context(), pool, shop); err != nil {
		t.Fatal(err)
	}
	s := cardShop{t, pool, &service{pool: pool, shop: shop}}
	s.recount()
	return s
}

func (s cardShop) exec(sql string) {
	s.t.Helper()
	if _, err := s.pool.Exec(s.t.Context(), sql); err != nil {
		s.t.Fatalf("%s: %v", sql, err)
	}
}

func (s cardShop) recount() {
	s.t.Helper()
	if err := NewCardsWorker(s.pool).Work(s.t.Context(), nil); err != nil {
		s.t.Fatal(err)
	}
}

func (s cardShop) list(in Within) []Card {
	s.t.Helper()
	list, err := s.service.list(s.t.Context(), listInput{Within: in, Sort: "popular", Page: 1, PageSize: 960})
	if err != nil {
		s.t.Fatal(err)
	}
	return list.Items
}

// Customers never read an old price in a list, or see a product that isn't on sale anymore.
func TestListsShowWhatProductsAreNow(t *testing.T) {
	s := newCardShop(t)
	read := func() []Card {
		return slices.SortedFunc(slices.Values(s.list(Within{})), func(a, b Card) int { return cmp.Compare(a.ID, b.ID) })
	}
	before := read()
	if len(before) != 13 {
		t.Fatalf("%d products, want 13", len(before))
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
		{"a title", `UPDATE product SET title = 'Áo đũi' WHERE id = 2`},
		{"prices of the website", `INSERT INTO price_list_assignment (price_list_id, channel_id, priority) SELECT id, 1, 1 FROM price_list ORDER BY id LIMIT 1`},
		{"they change", `UPDATE price_list SET adjustment_bps = -2000`},
		{"one of its own", `INSERT INTO price_list_price (price_list_id, variant_id, price) SELECT l.id, v.id, 7000 FROM (SELECT id FROM price_list ORDER BY id LIMIT 1) l, product_variant v WHERE v.product_id = 3`},
		{"without the list", `DELETE FROM price_list_assignment WHERE channel_id = 1`},
		{"another currency", `WITH l AS (INSERT INTO price_list (name, currency, adjustment_bps) VALUES ('USD', 'USD', 1000) RETURNING id),
			a AS (INSERT INTO price_list_assignment (price_list_id) SELECT id FROM l) UPDATE regional_setting SET currency = 'USD'`},
		{"a draft", `UPDATE product SET status = 'draft' WHERE id = 2`},
		{"not on the website", `DELETE FROM product_publication WHERE product_id = 3`},
		{"from tomorrow", `UPDATE product_publication SET publish_at = now() + interval '1 day' WHERE product_id = 4`},
	} {
		s.exec(change.sql)
		now := read()
		if reflect.DeepEqual(now, before) {
			t.Errorf("%s: customers don't see it", change.what)
		}
		s.recount()
		if before = read(); !reflect.DeepEqual(now, before) {
			t.Errorf("%s: customers see something else after the job", change.what)
		}
	}
	if len(before) != 10 {
		t.Errorf("%d products are left, want 10", len(before))
	}
}

// A search finds products by the words of their names, colors and sizes, in the customer's language too.
func TestSearchByWord(t *testing.T) {
	s := newCardShop(t)
	s.exec(`DELETE FROM product_translation WHERE product_id = 6`) // Its colors are still translated.
	s.exec(`UPDATE product SET title = 'Áo đen trơn' WHERE id = 4`)
	s.recount()
	for _, search := range []struct {
		language text.Language
		q        string
		want     []int64 // The best first, and otherwise what sells most.
	}{
		{"vi", "áo thun đen", []int64{1}},
		{"vi", "DEN, thun/ao", []int64{1}},
		{"vi", "thun m", []int64{1}},
		{"vi", "ao navy xl", []int64{3}},
		{"vi", "thun đỏ", nil},
		{"vi", "hun cotton", []int64{1}}, // In one piece it can begin in the middle of a word.
		{"vi", "hun tron", nil},
		{"vi", "%", nil},
		{"vi", "linen kem", []int64{9}},
		{"vi", "áo đen", []int64{4, 1}}, // The name says so itself.
		{"vi", "black", nil},
		{"en", "black t-shirt", []int64{1}},
		{"en", "black thun", []int64{1}},
		{"en", "chinos beige", []int64{6}},
		{"en", "đen chinos", []int64{6}},
	} {
		ctx := text.With(t.Context(), search.language)
		list, err := s.service.list(ctx, listInput{Within: Within{Q: search.q}, Sort: "best", Page: 1, PageSize: 24})
		if err != nil {
			t.Fatal(err)
		}
		var got []int64
		for _, card := range list.Items {
			got = append(got, card.ID)
		}
		if !slices.Equal(got, search.want) {
			t.Errorf("%s: %q finds %v, want %v", search.language, search.q, got, search.want)
		}
	}
}

// Which products a list has, and in what order, waits for the job.
func TestCardsAreCountedAgain(t *testing.T) {
	s := newCardShop(t)
	best := func() int64 { return s.list(Within{})[0].ID }
	has := func(in Within, id int64) func() bool {
		return func() bool { return slices.ContainsFunc(s.list(in), func(c Card) bool { return c.ID == id }) }
	}
	last := func(id int64) func() bool {
		return func() bool { items := s.list(Within{}); return items[len(items)-1].ID == id }
	}
	for _, change := range []struct {
		what, sql string
		done      func() bool
	}{
		{"an order", `INSERT INTO order_line (order_id, product_id, title, unit_price, quantity, requires_shipping) SELECT id, 2, 'Áo', 1, 4000, true FROM orders WHERE cancelled_at IS NULL ORDER BY created_at DESC LIMIT 1`,
			func() bool { return best() == 2 }},
		{"it's cancelled", `UPDATE orders SET cancelled_at = now() WHERE id = (SELECT order_id FROM order_line WHERE quantity = 4000)`,
			func() bool { return best() != 2 }},
		{"it isn't", `UPDATE orders SET cancelled_at = NULL WHERE id = (SELECT order_id FROM order_line WHERE quantity = 4000)`,
			func() bool { return best() == 2 }},
		{"it's old", `UPDATE orders SET created_at = now() - interval '61 days' WHERE id = (SELECT order_id FROM order_line WHERE quantity = 4000)`,
			func() bool { return best() != 2 }},
		{"a title", `UPDATE product SET title = 'Khăn đũi' WHERE id = 2`, has(Within{Q: "khan dui"}, 2)},
		{"a color", `UPDATE product_option_value SET name = 'Tím than' WHERE name = 'Be' AND option_id IN (SELECT id FROM product_option WHERE product_id = 2)`, has(Within{Q: "khan tim"}, 2)},
		{"a new product", `WITH p AS (INSERT INTO product (id, title, handle, status) OVERRIDING SYSTEM VALUE VALUES (500, 'Mũ', 'mu', 'active') RETURNING id),
			i AS (INSERT INTO inventory_item (tracked) VALUES (false) RETURNING id), b AS (INSERT INTO product_publication (channel_id, product_id) SELECT 1, id FROM p)
			INSERT INTO product_variant (product_id, inventory_item_id, price) SELECT p.id, i.id, 5000 FROM p, i`, has(Within{}, 500)},
		{"the last ones are sold", `UPDATE inventory_item SET tracked = true WHERE id = (SELECT inventory_item_id FROM product_variant WHERE product_id = 500)`, last(500)},
	} {
		s.exec(change.sql)
		s.recount()
		if !change.done() {
			t.Errorf("%s: the lists don't know", change.what)
		}
	}
	rows := func() (out []string) {
		found, err := s.pool.Query(t.Context(), `SELECT xmin || c::text FROM website_card c ORDER BY product_id`)
		if err == nil {
			out, err = pgx.CollectRows(found, pgx.RowTo[string])
		}
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	s.exec(`DELETE FROM product WHERE id = 500`)
	s.recount()
	before := rows()
	if len(before) != 13 {
		t.Errorf("%d cards, want 13 without the deleted one", len(before))
	}
	var both sync.WaitGroup
	for range 2 {
		both.Go(func() {
			if err := NewCardsWorker(s.pool).Work(t.Context(), nil); err != nil {
				t.Error(err)
			}
		})
	}
	both.Wait()
	if !slices.Equal(rows(), before) {
		t.Error("cards that stay the same are written again")
	}
}
