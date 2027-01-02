package order

import (
	"context"

	"github.com/vanthao03596/bodego/api/internal/rest"
)

// Destination is another location that what is left of a fulfillment order could ship from.
type Destination struct {
	FulfillmentOrderID int64         `json:"fulfillmentOrderId"`
	LocationID         int64         `json:"locationId"`
	Location           string        `json:"location"`
	Lines              []MovableLine `json:"lines" nullable:"false"`
}

// MovableLine is how much of a product could ship from there.
type MovableLine struct {
	FulfillmentOrderLineID int64 `json:"fulfillmentOrderLineId"`
	Ready                  int64 `json:"ready" doc:"Units that could move right away. Lines with the same product share what the location has, the first ones first."`
	Movable                int64 `json:"movable" doc:"Units that could move with a stock transfer for those that the location doesn't have."`
}

// findDestinations says for each part of an order that hasn't shipped where else it could ship from. Those with a
// lower priority number come first. It has to agree with move_items, which decides.
func findDestinations(ctx context.Context, db rest.DB, order int64) ([]Destination, error) {
	return rest.Rows[Destination](ctx, db, `
		SELECT f.id AS fulfillment_order_id, t.id AS location_id, t.name AS location,
		       json_agg(json_build_object('fulfillmentOrderLineId', x.id, 'ready', r.ready, 'movable', CASE WHEN x.comes THEN x.remaining ELSE r.ready END) ORDER BY x.id) AS lines
		FROM fulfillment_order f JOIN location t ON t.id <> f.location_id
		CROSS JOIN LATERAL (
		  SELECT l.id, l.remaining_quantity AS remaining, i.tracked IS TRUE AS tracked, coalesce(v.oversell, false) AS oversell,
		         greatest(there.available, 0) - sum(l.remaining_quantity) OVER (PARTITION BY i.id ORDER BY l.id) + l.remaining_quantity AS free,
		         coalesce(here.available, 0) + greatest(there.available, 0) >= 0 AS comes
		  FROM fulfillment_order_line l JOIN order_line o ON o.id = l.order_line_id
		  LEFT JOIN inventory_item i ON i.id = o.inventory_item_id LEFT JOIN product_variant v ON v.id = o.variant_id
		  LEFT JOIN stock_level here ON here.location_id = f.location_id AND here.inventory_item_id = i.id
		  LEFT JOIN stock_level there ON there.location_id = t.id AND there.inventory_item_id = i.id
		  WHERE l.fulfillment_order_id = f.id AND l.remaining_quantity > 0) x
		CROSS JOIN LATERAL (SELECT CASE WHEN NOT x.tracked OR (x.oversell AND NOT x.comes) THEN x.remaining ELSE greatest(0, least(x.remaining, x.free)) END AS ready) r
		WHERE f.order_id = $1 AND f.delivery_method = 'shipping'
		GROUP BY f.id, t.id ORDER BY f.id, t.priority, t.id`, order)
}
