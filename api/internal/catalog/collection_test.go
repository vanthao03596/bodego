package catalog

import (
	"context"
	"math/rand/v2"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/tanstack-admin/api/internal/postgres/pgtest"
)

// collectionShop has 40 products and a collection for each kind of condition.
func collectionShop(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool := pgtest.New(t)
	execSQL(t, pool, `
		INSERT INTO category (name) VALUES ('Áo'), ('Quần');
		INSERT INTO product (title, handle, status, category_id, attributes)
		  SELECT 'Áo ' || i, 'p' || i, 'active', 1 + i % 2, jsonb_build_object('material', 'Linen') FROM generate_series(1, 40) i;
		INSERT INTO inventory_item (sku) SELECT 'S' || i FROM generate_series(1, 80) i;
		INSERT INTO product_variant (product_id, inventory_item_id, price) SELECT 1 + i % 40, i, i * 10 FROM generate_series(1, 80) i;
		INSERT INTO spec (name, type) VALUES ('Material', 'text');
		INSERT INTO collection (title, handle, match_type) SELECT 'C' || i, 'c' || i, CASE WHEN i > 5 THEN 'any' ELSE 'all' END FROM generate_series(1, 9) i;
		INSERT INTO collection_condition (collection_id, field, attribute_key, relation, value) VALUES
		  (1, 'price', NULL, 'gt', '400'), (2, 'category', NULL, 'eq', '1'), (3, 'title', NULL, 'contains', 'áo'), (4, 'attribute', 'material', 'eq', 'linen'),
		  (5, 'price', NULL, 'lt', '500'), (5, 'title', NULL, 'contains', 'x'), (6, 'price', NULL, 'eq', '100'), (6, 'attribute', 'material', 'contains', 'cot'),
		  (7, 'category', NULL, 'eq', '2'), (7, 'title', NULL, 'eq', 'ÁO X')`) // 8 and 9 have none
	fullRebuild(t, pool)
	return pool
}

func execSQL(t *testing.T, pool *pgxpool.Pool, sql string) {
	t.Helper()
	if _, err := pool.Exec(t.Context(), sql, pgx.QueryExecModeSimpleProtocol); err != nil {
		t.Fatal(err)
	}
}

func fullRebuild(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	execSQL(t, pool, `SELECT rebuild_collection(id) FROM collection`)
}

// inCollections lists what is in every collection, with the positions.
func inCollections(t *testing.T, pool *pgxpool.Pool) (list string) {
	t.Helper()
	if err := pool.QueryRow(t.Context(), `SELECT coalesce(string_agg(concat_ws('/', collection_id, product_id, position), ' ' ORDER BY collection_id, product_id), '')
		FROM collection_product`).Scan(&list); err != nil {
		t.Fatal(err)
	}
	return list
}

func rebuild(ctx context.Context, pool *pgxpool.Pool, products ...int64) error {
	return NewRebuildWorker(pool).Work(ctx, &river.Job[RebuildArgs]{Args: RebuildArgs{ProductIDs: products}})
}

// changeProducts gives products another title, attributes, category, price and spec, and returns which ones.
// It locks them as a bulk change does (batch.go).
func changeProducts(ctx context.Context, pool *pgxpool.Pool, random *rand.Rand) ([]int64, error) {
	ids := make([]int64, 1+random.IntN(3))
	for i := range ids {
		ids[i] = 1 + random.Int64N(40)
	}
	attributes := []string{`{}`, `{"material": null}`, `{"material": "LINEN"}`, `{"material": "Cotton"}`, `{"size": "Linen"}`}
	_, err := pool.Exec(ctx, `WITH p AS (
		  UPDATE product SET title = $2, attributes = $3, category_id = nullif($4, 0) WHERE id IN (SELECT id FROM product WHERE id = ANY ($1) ORDER BY id FOR NO KEY UPDATE) RETURNING id)
		UPDATE product_variant SET price = $5 WHERE product_id IN (SELECT id FROM p) AND id % 2 = $6`,
		ids, []string{"Áo x", "áo", "Quần", "xx", "100%_"}[random.IntN(5)], attributes[random.IntN(len(attributes))], random.IntN(3),
		[]int64{0, 100, 400, 401, 499, 500}[random.IntN(6)], random.IntN(2))
	if err != nil {
		return nil, err
	}
	_, err = pool.Exec(ctx, `INSERT INTO product_spec (product_id, spec_id, type, text)
		SELECT p.id, s.id, s.type, $2 FROM product p, spec s WHERE p.id = ANY ($1) AND s.name = 'Material' ORDER BY p.id
		ON CONFLICT (product_id, spec_id) WHERE type <> 'choices' DO UPDATE SET text = EXCLUDED.text`, ids, []string{"linen", "Cotton", "Len"}[random.IntN(3)])
	return ids, err
}

// Looking at only the products that changed gives the same as looking at all of them.
func TestRebuildSomeProducts(t *testing.T) {
	t.Parallel()
	pool := collectionShop(t)
	random := rand.New(rand.NewPCG(1, 2))
	moved := 0
	for i := range 150 {
		before := inCollections(t, pool)
		ids, err := changeProducts(t.Context(), pool, random)
		if err != nil {
			t.Fatal(err)
		}
		switch i % 10 {
		case 3: // As the page of a collection does: with a rebuild of all of it.
			if _, err := pool.Exec(t.Context(), `INSERT INTO collection_pick (collection_id, product_id, mode) SELECT $1, id, $3 FROM product WHERE id = $2
				ON CONFLICT (collection_id, product_id) DO UPDATE SET mode = EXCLUDED.mode`,
				1+random.IntN(9), ids[0], []string{"include", "exclude"}[random.IntN(2)]); err != nil {
				t.Fatal(err)
			}
			fullRebuild(t, pool)
			execSQL(t, pool, `UPDATE collection_product SET position = product_id % 4`)
		case 7:
			if _, err := pool.Exec(t.Context(), `DELETE FROM product WHERE id = $1`, ids[0]); err != nil {
				t.Fatal(err)
			}
		}
		if err := rebuild(t.Context(), pool, ids...); err != nil {
			t.Fatal(err)
		}
		got := inCollections(t, pool)
		fullRebuild(t, pool)
		if want := inCollections(t, pool); got != want {
			t.Fatalf("change %d of products %v:\n got %s\nwant %s", i, ids, got, want)
		}
		if got != before {
			moved++
		}
	}
	if moved < 50 {
		t.Errorf("only %d changes moved a product", moved)
	}
}

// A job for some products leaves the others alone. One without products, from an older version, does all of them.
func TestRebuildArgs(t *testing.T) {
	t.Parallel()
	pool := collectionShop(t)
	before := inCollections(t, pool)
	execSQL(t, pool, `UPDATE product SET title = 'Quần', attributes = '{}' WHERE id IN (5, 6)`)
	count := func(want int) {
		t.Helper()
		var n int
		if err := pool.QueryRow(t.Context(), `SELECT count(*) FROM collection_product WHERE product_id IN (5, 6) AND collection_id IN (3, 4)`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		if n != want {
			t.Errorf("%d places in collections, want %d", n, want)
		}
	}
	if err := rebuild(t.Context(), pool, 999); err != nil {
		t.Fatal(err)
	}
	if inCollections(t, pool) != before {
		t.Error("a product that is gone changed the collections")
	}
	if err := rebuild(t.Context(), pool, 5); err != nil {
		t.Fatal(err)
	}
	count(2)
	if err := rebuild(t.Context(), pool); err != nil {
		t.Fatal(err)
	}
	count(0)
}

// Products and collections that are changed at the same moment end up as if it was one after the other.
func TestRebuildTogether(t *testing.T) {
	t.Parallel()
	pool := collectionShop(t)
	var wg sync.WaitGroup
	for worker := range uint64(3) {
		wg.Go(func() {
			random := rand.New(rand.NewPCG(3, worker))
			for range 40 {
				ids, err := changeProducts(t.Context(), pool, random)
				if err == nil {
					err = rebuild(t.Context(), pool, ids...)
				}
				if err != nil {
					t.Error(err)
					return
				}
			}
		})
	}
	wg.Go(func() {
		random := rand.New(rand.NewPCG(4, 4))
		for range 40 {
			id := 1 + random.Int64N(9)
			if err := pgx.BeginFunc(t.Context(), pool, func(tx pgx.Tx) error {
				if _, err := tx.Exec(t.Context(), `SELECT id FROM collection WHERE id = $1 FOR UPDATE`, id); err != nil {
					return err
				}
				return saveCollectionParts(t.Context(), tx, id, CollectionFields{
					Conditions:  &[]Condition{{Field: "price", Relation: "lt", Value: []string{"100", "401", "500"}[random.IntN(3)]}},
					IncludedIDs: &[]int64{1 + random.Int64N(40)}, ExcludedIDs: &[]int64{1 + random.Int64N(40)},
				})
			}); err != nil {
				t.Error(err)
				return
			}
		}
	})
	wg.Wait()
	got := inCollections(t, pool)
	fullRebuild(t, pool)
	if want := inCollections(t, pool); got != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}
