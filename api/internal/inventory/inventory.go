// Package inventory shows stock per location, its history, and manual changes.
package inventory

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/activity"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
	"github.com/vanthao03596/tanstack-admin/api/internal/store"
)

// Location is a place that holds stock.
type Location struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Priority int32  `json:"priority" doc:"Orders ship from the location with the lowest number that has everything."`
	Pickup   bool   `json:"pickup" doc:"Customers can collect their order here."`
}

// LocationFields are the parts of a Location that can be edited.
type LocationFields struct {
	Name     rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"80"`
	Priority rest.Field[int32]  `json:"priority,omitzero" minimum:"0" maximum:"1000"`
	Pickup   rest.Field[bool]   `json:"pickup,omitzero"`
}

// StockRow is the stock of one variant, at one location or over all of them.
type StockRow struct {
	ID           int64  `json:"id" doc:"The inventory item."`
	ProductID    int64  `json:"productId"`
	ProductTitle string `json:"productTitle"`
	VariantTitle string `json:"variantTitle"`
	SKU          string `json:"sku"`
	Oversell     bool   `json:"oversell"`
	Available    int64  `json:"available"`
	Committed    int64  `json:"committed"`
	Unavailable  int64  `json:"unavailable"`
	OnHand       int64  `json:"onHand"`
	Incoming     int64  `json:"incoming" doc:"On its way, not part of onHand."`
	Sold         int64  `json:"sold" doc:"Ordered in the last 30 days."`
}

// Level is the stock of an item at one location.
type Level struct {
	LocationID  int64  `json:"locationId"`
	Location    string `json:"location"`
	Available   int64  `json:"available"`
	Committed   int64  `json:"committed"`
	Unavailable int64  `json:"unavailable"`
	OnHand      int64  `json:"onHand"`
	Incoming    int64  `json:"incoming"`
}

// Movement is one line of the stock history.
type Movement struct {
	ID            int64     `json:"id"`
	Location      string    `json:"location"`
	State         string    `json:"state"`
	Delta         int64     `json:"delta"`
	QuantityAfter int64     `json:"quantityAfter"`
	Reason        string    `json:"reason"`
	OrderID       *int64    `json:"orderId"`
	OrderNumber   *string   `json:"orderNumber"`
	TransferID    *int64    `json:"transferId"`
	Actor         *string   `json:"actor"`
	CreatedAt     time.Time `json:"createdAt"`
}

// Item is one item with its stock everywhere and its latest history.
type Item struct {
	ID           int64      `json:"id"`
	ProductID    int64      `json:"productId"`
	ProductTitle string     `json:"productTitle"`
	VariantTitle string     `json:"variantTitle"`
	SKU          string     `json:"sku"`
	Tracked      bool       `json:"tracked"`
	Levels       []Level    `json:"levels" nullable:"false" db:"-"`
	Movements    []Movement `json:"movements" nullable:"false" db:"-" doc:"The latest 100."`
}

// Adjustment adds or removes stock by hand.
type Adjustment struct {
	Key        string `json:"key" format:"uuid" doc:"Create one when the dialog opens. Sending it again changes nothing."`
	LocationID int64  `json:"locationId" minimum:"1"`
	Delta      int64  `json:"delta" minimum:"-1000000" maximum:"1000000"`
	Reason     string `json:"reason" enum:"manual_adjustment,received,correction,damaged,theft_or_loss,promotion"`
}

// Reserve sets stock aside so that it can't be sold, or puts it back on sale.
type Reserve struct {
	Key        string `json:"key" format:"uuid"`
	LocationID int64  `json:"locationId" minimum:"1"`
	Delta      int64  `json:"delta" minimum:"-1000000" maximum:"1000000" doc:"Above zero sets units aside, below zero puts them back on sale."`
	Reason     string `json:"reason" enum:"quality_check,damaged,safety_stock,reserved,other"`
}

// StockCount is what someone counted at one location.
type StockCount struct {
	Key        string           `json:"key" format:"uuid" doc:"Sending it again changes nothing."`
	LocationID int64            `json:"locationId" minimum:"1"`
	Reason     string           `json:"reason" enum:"manual_adjustment,received,correction,damaged,theft_or_loss,promotion"`
	Items      []StockCountItem `json:"items" minItems:"1" maxItems:"500" nullable:"false"`
}

// StockCountItem is the count of one item.
type StockCountItem struct {
	ID      int64 `json:"id" minimum:"1" doc:"The inventory item."`
	Was     int64 `json:"was" minimum:"-1000000000" maximum:"1000000000" doc:"The stock on hand that was shown. The count is refused if it changed since."`
	Counted int64 `json:"counted" minimum:"0" maximum:"1000000"`
}

// StockCountResults says for each item whether it worked, in the order they were sent.
type StockCountResults struct {
	Results []StockCountResult `json:"results" nullable:"false"`
}

// StockCountResult is what happened to one item.
type StockCountResult struct {
	ID    int64   `json:"id"`
	Error *string `json:"error" doc:"Why this item was left as it was. Null when it worked."`
}

func readLocation(ctx context.Context, db rest.DB, id int64) (Location, error) {
	return rest.Row[Location](ctx, db, `SELECT id, name, priority, pickup FROM location WHERE id = $1`, id)
}

func readItem(ctx context.Context, db rest.DB, id int64) (Item, error) {
	item, err := rest.Row[Item](ctx, db, `
		SELECT i.id, p.id AS product_id, p.title AS product_title, v.title AS variant_title, coalesce(i.sku, '') AS sku, i.tracked
		FROM inventory_item i JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id
		WHERE i.id = $1`, id)
	if err != nil {
		return item, err
	}
	item.Levels, err = rest.Rows[Level](ctx, db, `
		SELECT l.id AS location_id, l.name AS location, coalesce(s.available, 0) AS available, coalesce(s.committed, 0) AS committed,
		       coalesce(s.unavailable, 0) AS unavailable, coalesce(s.on_hand, 0) AS on_hand, coalesce(s.incoming, 0) AS incoming
		FROM location l LEFT JOIN stock_level s ON s.location_id = l.id AND s.inventory_item_id = $1
		ORDER BY l.priority, l.id`, id)
	if err != nil {
		return item, err
	}
	item.Movements, err = rest.Rows[Movement](ctx, db, `
		SELECT m.id, l.name AS location, m.state, m.delta, m.quantity_after, m.reason, o.id AS order_id, o.number AS order_number,
		       CASE m.reference_type WHEN 'transfer' THEN m.reference_id END AS transfer_id,
		       u.name AS actor, m.created_at
		FROM stock_movement m JOIN location l ON l.id = m.location_id
		LEFT JOIN order_return r ON m.reference_type = 'order_return' AND r.id = m.reference_id
		LEFT JOIN orders o ON o.id = CASE m.reference_type WHEN 'order' THEN m.reference_id ELSE r.order_id END
		LEFT JOIN users u ON u.id = m.actor_id
		WHERE m.inventory_item_id = $1 ORDER BY m.id DESC LIMIT 100`, id)
	return item, err
}

// Register adds the inventory routes.
func Register(api huma.API, pool *pgxpool.Pool, shop *store.Store) {
	registerLocations(api, pool)
	registerTransfers(api, pool, shop)

	type listInput struct {
		rest.ListQuery
		LocationID int64 `query:"locationId" minimum:"0" doc:"0 adds all locations together."`
		Low        bool  `query:"low" doc:"Only items on sale that are out of stock, or will be within 14 days at the speed of the last 30."`
		Idle       bool  `query:"idle" doc:"Only items in stock that nobody ordered for 60 days."`
	}
	activity.List(api, pool, "/v1/inventory", "List stock", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[StockRow]], error) {
		return rest.Reply(rest.Find[StockRow](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT i.id, p.id AS product_id, p.title AS product_title, v.title AS variant_title, coalesce(i.sku, '') AS sku, v.oversell,
				s.available, s.committed, s.unavailable, s.on_hand, s.incoming, s.sold
				FROM inventory_item i JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id
				` + Stock + `
				WHERE i.tracked AND p.status <> 'archived' AND (@q = '' OR strpos(search_text(concat_ws(' ', p.title, v.title, i.sku)), search_text(@q)) > 0)
				AND (NOT @low OR ` + Low + `) AND (NOT @idle OR s.idle)`,
			Args:      pgx.NamedArgs{"location": in.LocationID, "low": in.Low, "idle": in.Idle},
			Sorts:     map[string]string{"": rest.ByText("product_title"), "product": rest.ByText("product_title"), "sku": "sku", "available": "available", "onHand": "on_hand"},
			PageFirst: true,
		}))
	}, auth.Needs(auth.InventoryView))

	type countInput struct{ Body StockCount }
	rest.Handle(api, http.MethodPost, "/v1/inventory/counts", "Set the stock on hand of several items", func(ctx context.Context, in *countInput) (*rest.Output[StockCountResults], error) {
		count := in.Body
		counts := make([]store.Count, len(count.Items))
		for i, item := range count.Items {
			counts[i] = store.Count{Key: rest.PartKey(count.Key, item.ID), InventoryItemID: item.ID, Was: item.Was, Counted: item.Counted}
		}
		out := StockCountResults{Results: make([]StockCountResult, len(counts))}
		for i, err := range shop.CountStock(ctx, count.LocationID, count.Reason, counts, auth.User(ctx).ID) {
			out.Results[i].ID = counts[i].InventoryItemID
			if err != nil {
				out.Results[i].Error = new(rest.Explain(ctx, "item", counts[i].InventoryItemID, err))
			}
		}
		return &rest.Output[StockCountResults]{Body: out}, nil
	}, auth.Needs(auth.InventoryAdjust))

	rest.Handle(api, http.MethodGet, "/v1/inventory/{id}", "Get the stock and history of an item", func(ctx context.Context, in *rest.ID) (*rest.Output[Item], error) {
		return rest.Reply(readItem(ctx, pool, in.ID))
	}, auth.Needs(auth.InventoryView))

	rest.Handle(api, http.MethodPost, "/v1/inventory/{id}/adjustments", "Add or remove stock", func(ctx context.Context, in *rest.Change[Adjustment]) (*rest.Output[Item], error) {
		if in.Body.Delta == 0 {
			return nil, rest.Invalid("delta", "Nhập số lượng cần thêm hoặc bớt.")
		}
		if _, err := shop.AdjustStock(ctx, in.Body.Key, in.Body.LocationID, in.ID, in.Body.Delta, in.Body.Reason, auth.User(ctx).ID); err != nil {
			return nil, err
		}
		return rest.Reply(readItem(ctx, pool, in.ID))
	}, auth.Needs(auth.InventoryAdjust))

	rest.Handle(api, http.MethodPost, "/v1/inventory/{id}/set-aside", "Set stock aside, or put it back on sale", func(ctx context.Context, in *rest.Change[Reserve]) (*rest.Output[Item], error) {
		if in.Body.Delta == 0 {
			return nil, rest.Invalid("delta", "Nhập số lượng.")
		}
		if _, err := shop.SetAside(ctx, in.Body.Key, in.Body.LocationID, in.ID, in.Body.Delta, in.Body.Reason, auth.User(ctx).ID); err != nil {
			return nil, err
		}
		return rest.Reply(readItem(ctx, pool, in.ID))
	}, auth.Needs(auth.InventoryAdjust))
}

func registerLocations(api huma.API, pool *pgxpool.Pool) {
	columns := func(in LocationFields) *rest.Columns {
		var c rest.Columns
		c.Add("name", in.Name)
		c.Add("priority", in.Priority)
		c.Add("pickup", in.Pickup)
		return &c
	}
	rest.Handle(api, http.MethodGet, "/v1/locations", "List locations", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[Location]], error) {
		return rest.Reply(rest.Find[Location](ctx, pool, *in, rest.List{
			SQL:   `SELECT id, name, priority, pickup FROM location WHERE strpos(search_text(name), search_text(@q)) > 0`,
			Sorts: map[string]string{"": "priority", "name": rest.ByText("name"), "priority": "priority"},
		}))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPost, "/v1/locations", "Add a location", func(ctx context.Context, in *rest.Input[LocationFields]) (*rest.Output[Location], error) {
		return activity.Save(ctx, pool, "locations", 0, func(tx pgx.Tx) (int64, error) {
			return columns(in.Body).Insert(ctx, tx, "location")
		}, readLocation)
	}, rest.Created, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPatch, "/v1/locations/{id}", "Change a location", func(ctx context.Context, in *rest.Change[LocationFields]) (*rest.Output[Location], error) {
		return activity.Save(ctx, pool, "locations", in.ID, func(tx pgx.Tx) (int64, error) {
			return in.ID, columns(in.Body).Update(ctx, tx, "location", in.ID)
		}, readLocation)
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/locations/{id}", "Delete an unused location", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "locations", in.ID, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM location WHERE id = $1`, in.ID))
		}, readLocation)
	}, auth.Needs(auth.SettingsEdit))
}
