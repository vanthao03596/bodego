package inventory

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// Ordered is whether a movement "m" of what's available took something for an order: a new one, a change of one or an
// exchange. That an order ships from another location is news there, and not for the shop.
const Ordered = `(m.reference_type = 'order' AND m.delta < 0 AND (@location <> 0 OR m.reason <> 'order_moved'))`

// Stock is the stock of an item "i" at @location, or of all locations if that is
// 0, as "s". sold is what orders took of it in the last 30 days, without what was
// cancelled. idle is whether nobody ordered any for 60 days though there was
// some, and none came in since.
const Stock = `
	CROSS JOIN LATERAL (
		SELECT coalesce(sum(available), 0)::bigint AS available, coalesce(sum(committed), 0)::bigint AS committed,
		       coalesce(sum(on_hand), 0)::bigint AS on_hand, coalesce(sum(incoming), 0)::bigint AS incoming
		FROM stock_level WHERE inventory_item_id = i.id AND (@location = 0 OR location_id = @location)) l
	CROSS JOIN LATERAL (
		SELECT greatest(-coalesce(sum(m.delta) FILTER (WHERE m.reference_type = 'order' AND m.created_at > now() - interval '30 days'), 0), 0)::bigint AS sold,
		       l.available > 0 AND count(*) FILTER (WHERE ` + Ordered + ` OR (m.delta > 0 AND m.reference_type IS DISTINCT FROM 'order')) = 0 AS idle
		FROM stock_movement m WHERE m.inventory_item_id = i.id AND m.state = 'available'
		AND m.created_at > now() - interval '60 days' AND (@location = 0 OR m.location_id = @location)) m
	CROSS JOIN LATERAL (SELECT l.*, m.*) s`

// Low is whether what is left of "s" runs out within 14 days at that speed, or already has.
const Low = `(p.status = 'active' AND (s.available <= 0 OR s.available * 30 < s.sold * 14))`

// Health is what the stock needs attention for, over all locations.
type Health struct {
	Low       int64  `json:"low" doc:"Tracked items on sale that are out of stock, or will be within 14 days if they keep selling like the last 30."`
	Idle      int64  `json:"idle" doc:"Items in stock that nobody ordered for 60 days."`
	IdleValue *int64 `json:"idleValue" doc:"What those cost the shop, as far as known. Null for people who may not see costs."`
}

// CheckHealth counts them.
func CheckHealth(ctx context.Context, db rest.DB) (Health, error) {
	return rest.Row[Health](ctx, db, `
		SELECT count(*) FILTER (WHERE `+Low+`) AS low, count(*) FILTER (WHERE s.idle) AS idle,
		       CASE WHEN @costs THEN coalesce(sum(s.on_hand * i.unit_cost) FILTER (WHERE s.idle), 0)::bigint END AS idle_value
		FROM inventory_item i JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id `+Stock+`
		WHERE i.tracked AND p.status <> 'archived'`,
		pgx.NamedArgs{"location": 0, "costs": auth.Can(ctx, auth.CostsView)})
}
