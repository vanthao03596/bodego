package catalog

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/tanstack-admin/api/internal/activity"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// CollectionRow is a collection in the list.
type CollectionRow struct {
	ID             int64      `json:"id"`
	Title          string     `json:"title"`
	Handle         string     `json:"handle"`
	ConditionCount int64      `json:"conditionCount"`
	ProductCount   int64      `json:"productCount"`
	RebuiltAt      *time.Time `json:"rebuiltAt"`
}

// Condition is one rule that adds products to a collection.
type Condition struct {
	Field        string  `json:"field" enum:"price,title,category,attribute"`
	AttributeKey *string `json:"attributeKey" required:"false" maxLength:"50"`
	Relation     string  `json:"relation" enum:"gt,lt,eq,contains"`
	Value        string  `json:"value" minLength:"1" maxLength:"200"`
}

// ProductRef names a product.
type ProductRef struct {
	ID     int64  `json:"id"`
	Title  string `json:"title"`
	Status string `json:"status"`
}

// Collection holds the products that match its conditions, plus the ones picked
// by hand, minus the ones excluded by hand.
type Collection struct {
	ID         int64        `json:"id"`
	Title      string       `json:"title"`
	Handle     string       `json:"handle"`
	MatchType  string       `json:"matchType" enum:"all,any"`
	RebuiltAt  *time.Time   `json:"rebuiltAt"`
	Conditions []Condition  `json:"conditions" nullable:"false"`
	Included   []ProductRef `json:"included" nullable:"false"`
	Excluded   []ProductRef `json:"excluded" nullable:"false"`
	Products   []ProductRef `json:"products" nullable:"false" doc:"The result, at most 200."`
	Total      int64        `json:"total"`
}

// CollectionFields are the parts of a collection that can be edited.
type CollectionFields struct {
	Title       rest.Field[string] `json:"title,omitzero" minLength:"1" maxLength:"200"`
	Handle      rest.Field[string] `json:"handle,omitzero" pattern:"^[a-z0-9]+(-[a-z0-9]+)*$" maxLength:"200"`
	MatchType   rest.Field[string] `json:"matchType,omitzero" enum:"all,any"`
	Conditions  *[]Condition       `json:"conditions,omitempty" maxItems:"30"`
	IncludedIDs *[]int64           `json:"includedIds,omitempty" maxItems:"1000"`
	ExcludedIDs *[]int64           `json:"excludedIds,omitempty" maxItems:"1000"`
	Order       *[]int64           `json:"order,omitempty" maxItems:"200" doc:"Products in the order to show them. The rest comes after them, by title."`
	Seen        rest.Seen          `json:"seen,omitempty"`
}

func readCollection(ctx context.Context, db rest.DB, id int64) (Collection, error) {
	const ref = `coalesce(json_agg(json_build_object('id', p.id, 'title', p.title, 'status', p.status) ORDER BY p.title COLLATE "vi-x-icu", p.id), '[]')`
	return rest.Row[Collection](ctx, db, `
		SELECT c.id, c.title, c.handle, c.match_type, c.rebuilt_at,
		       (SELECT coalesce(json_agg(json_build_object('field', k.field, 'attributeKey', k.attribute_key, 'relation', k.relation, 'value', k.value)
		          ORDER BY k.id), '[]') FROM collection_condition k WHERE k.collection_id = c.id) AS conditions,
		       (SELECT `+ref+` FROM collection_pick x JOIN product p ON p.id = x.product_id WHERE x.collection_id = c.id AND x.mode = 'include') AS included,
		       (SELECT `+ref+` FROM collection_pick x JOIN product p ON p.id = x.product_id WHERE x.collection_id = c.id AND x.mode = 'exclude') AS excluded,
		       (SELECT coalesce(json_agg(json_build_object('id', p.id, 'title', p.title, 'status', p.status) ORDER BY p.position = 0, p.position, p.title COLLATE "vi-x-icu", p.id), '[]')
		        FROM (SELECT q.*, x.position FROM collection_product x JOIN product q ON q.id = x.product_id
		          WHERE x.collection_id = c.id ORDER BY x.position = 0, x.position, q.title COLLATE "vi-x-icu", q.id LIMIT 200) p) AS products,
		       (SELECT count(*) FROM collection_product x WHERE x.collection_id = c.id) AS total
		FROM collection c WHERE c.id = $1`, id)
}

func registerCollections(api huma.API, pool *pgxpool.Pool) {
	activity.List(api, pool, "/v1/collections", "List collections", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[CollectionRow]], error) {
		return rest.Reply(rest.Find[CollectionRow](ctx, pool, *in, rest.List{
			SQL: `SELECT c.id, c.title, c.handle, c.rebuilt_at,
				(SELECT count(*) FROM collection_condition k WHERE k.collection_id = c.id) AS condition_count,
				(SELECT count(*) FROM collection_product x WHERE x.collection_id = c.id) AS product_count
				FROM collection c WHERE strpos(search_text(c.title || ' ' || c.handle), search_text(@q)) > 0`,
			Sorts: map[string]string{"": rest.ByText("title"), "title": rest.ByText("title"), "productCount": "product_count"},
		}))
	}, auth.Needs(auth.ProductsView))
	rest.Handle(api, http.MethodGet, "/v1/collections/{id}", "Get a collection", func(ctx context.Context, in *rest.ID) (*rest.Output[Collection], error) {
		return rest.Reply(readCollection(ctx, pool, in.ID))
	}, auth.Needs(auth.ProductsView))
	rest.Handle(api, http.MethodPost, "/v1/collections", "Add a collection", func(ctx context.Context, in *rest.Input[CollectionFields]) (*rest.Output[Collection], error) {
		return activity.Save(ctx, pool, "collections", 0, func(tx pgx.Tx) (int64, error) {
			id, err := collectionColumns(in.Body).Insert(ctx, tx, "collection")
			if err != nil {
				return 0, err
			}
			return id, saveCollectionParts(ctx, tx, id, in.Body)
		}, readCollection)
	}, rest.Created, auth.Needs(auth.ProductsEdit))
	rest.Handle(api, http.MethodPatch, "/v1/collections/{id}", "Change a collection", func(ctx context.Context, in *rest.Change[CollectionFields]) (*rest.Output[Collection], error) {
		return activity.Update(ctx, pool, "collections", "collection", in.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			if err := collectionColumns(in.Body).Update(ctx, tx, "collection", in.ID); err != nil {
				return 0, err
			}
			return in.ID, saveCollectionParts(ctx, tx, in.ID, in.Body)
		}, readCollection)
	}, auth.Needs(auth.ProductsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/collections/{id}", "Delete a collection", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "collections", in.ID, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM collection WHERE id = $1`, in.ID))
		}, readCollection)
	}, auth.Needs(auth.ProductsDelete))
}

func collectionColumns(in CollectionFields) *rest.Columns {
	var c rest.Columns
	c.Add("title", in.Title)
	c.Add("handle", in.Handle)
	c.Add("match_type", in.MatchType)
	return &c
}

func saveCollectionParts(ctx context.Context, tx pgx.Tx, id int64, in CollectionFields) error {
	if in.Conditions != nil {
		if _, err := tx.Exec(ctx, `DELETE FROM collection_condition WHERE collection_id = $1`, id); err != nil {
			return err
		}
		for _, k := range *in.Conditions {
			if k.Field != "attribute" {
				k.AttributeKey = nil
			}
			if _, err := tx.Exec(ctx, `INSERT INTO collection_condition (collection_id, field, attribute_key, relation, value) VALUES ($1, $2, $3, $4, $5)`,
				id, k.Field, k.AttributeKey, k.Relation, k.Value); err != nil {
				return err
			}
		}
	}
	for mode, ids := range map[string]*[]int64{"include": in.IncludedIDs, "exclude": in.ExcludedIDs} {
		if ids == nil {
			continue
		}
		if _, err := tx.Exec(ctx, `DELETE FROM collection_pick WHERE collection_id = $1 AND mode = $2 AND product_id <> ALL ($3)`, id, mode, *ids); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO collection_pick (collection_id, product_id, mode) SELECT $1, unnest($3::bigint[]), $2
			ON CONFLICT (collection_id, product_id) DO UPDATE SET mode = EXCLUDED.mode`, id, mode, *ids); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `SELECT rebuild_collection($1)`, id); err != nil || in.Order == nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE collection_product x SET position = coalesce(array_position($2::bigint[], x.product_id), 0) WHERE x.collection_id = $1`, id, *in.Order)
	return err
}

// RebuildArgs is the job that works out again which products each collection has.
type RebuildArgs struct {
	// The products that changed. Without them it's all products, as in jobs from before this field.
	ProductIDs []int64 `json:"productIds,omitempty"`
}

// Kind names the job in the queue.
func (RebuildArgs) Kind() string { return "collections_rebuild" }

// RebuildWorker runs RebuildArgs jobs.
type RebuildWorker struct {
	river.WorkerDefaults[RebuildArgs]
	pool *pgxpool.Pool
}

// NewRebuildWorker returns a worker that uses pool.
func NewRebuildWorker(pool *pgxpool.Pool) *RebuildWorker { return &RebuildWorker{pool: pool} }

// Work rebuilds one collection at a time, so no lock is held for long.
func (w *RebuildWorker) Work(ctx context.Context, job *river.Job[RebuildArgs]) error {
	rows, err := w.pool.Query(ctx, `SELECT DISTINCT collection_id FROM collection_condition ORDER BY 1`)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[int64])
	if err != nil {
		return err
	}
	for _, id := range ids {
		// A collection deleted in the meantime is not an error.
		if _, err := w.pool.Exec(ctx, `SELECT rebuild_collection(id, $2) FROM collection WHERE id = $1`, id, job.Args.ProductIDs); err != nil {
			return err
		}
	}
	return nil
}
