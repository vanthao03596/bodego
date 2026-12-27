package dashboard

import (
	"context"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/inventory"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// StockNumbers are the units that a location has, whether they are for sale, for
// an order or set aside, and how they came and went.
// opening + in - out = closing = opening + received + returned - shipped + transferred + adjusted
type StockNumbers struct {
	Opening     int64  `json:"opening" doc:"When the first day started."`
	In          int64  `json:"in" doc:"Everything that was added."`
	Out         int64  `json:"out" doc:"Everything that was taken off."`
	Closing     int64  `json:"closing" doc:"When the last day ended, or now."`
	Received    int64  `json:"received" doc:"Bought, or there from the start."`
	Returned    int64  `json:"returned" doc:"Put back by customers."`
	Shipped     int64  `json:"shipped" doc:"Sent to customers."`
	Transferred int64  `json:"transferred" doc:"From other locations, less what went to them."`
	Adjusted    int64  `json:"adjusted" doc:"Counts, damage, loss... Below zero if more was taken off."`
	Value       *int64 `json:"value" doc:"What closing cost when the last day ended, as far as known. Null for people who may not see costs."`
	UnknownCost *int64 `json:"unknownCost" doc:"Items in closing without a cost."`
}

// StockRow is an item, or a location.
type StockRow struct {
	ID      int64   `json:"id"`
	Name    string  `json:"name"`
	Variant *string `json:"variant"`
	SKU     *string `json:"sku"`
	StockNumbers
}

// StockReport is a page of rows, with the numbers of all of them together.
type StockReport struct {
	Days
	Total StockNumbers `json:"totals"`
	rest.Page[StockRow]
}

// StockHealthRow is an item and how fast it sells.
type StockHealthRow struct {
	ID         int64      `json:"id"`
	Name       string     `json:"name"`
	Variant    string     `json:"variant"`
	SKU        string     `json:"sku"`
	Available  int64      `json:"available"`
	Incoming   int64      `json:"incoming"`
	OnHand     int64      `json:"onHand"`
	Sold       int64      `json:"sold" doc:"Ordered in the last 30 days."`
	DaysLeft   *int64     `json:"daysLeft" doc:"How long available lasts at that speed. Null if nothing sells."`
	LastSoldAt *time.Time `json:"lastSoldAt" doc:"When someone last ordered it. Null if nobody has."`
	Value      *int64     `json:"value" doc:"What onHand costs. Null if the cost is unknown, and for people who may not see costs."`
}

// StockHealthGroup is how many items need attention, and what they cost.
type StockHealthGroup struct {
	Items       int64  `json:"items"`
	Value       *int64 `json:"value" doc:"As far as known. Null for people who may not see costs."`
	UnknownCost *int64 `json:"unknownCost" doc:"Items in stock without a cost."`
}

// StockHealthGroups are the same as on the overview.
type StockHealthGroups struct {
	Low  StockHealthGroup `json:"low" doc:"On sale, and out of stock within 14 days."`
	Idle StockHealthGroup `json:"idle" doc:"In stock, and nobody ordered any for 60 days."`
	All  StockHealthGroup `json:"all"`
}

// StockHealthReport is how things are now, and not about a period.
type StockHealthReport struct {
	Groups StockHealthGroups `json:"groups"`
	rest.Page[StockHealthRow]
}

// canSeeStock is on top of the permission to see reports.
func canSeeStock(ctx context.Context, sort string) (costs bool, err error) {
	if !auth.Can(ctx, auth.InventoryView) {
		return false, huma.Error403Forbidden("Vai trò của bạn không được xem tồn kho.")
	}
	costs = auth.Can(ctx, auth.CostsView)
	if !costs && sort == "value" {
		return false, huma.Error403Forbidden("Vai trò của bạn không được xem giá vốn.")
	}
	return costs, nil
}

// stockFlow works back from the stock as it is now, so it always ends there. The
// states of a change are taken together: setting a unit aside moves nothing.
const stockFlow = `
	WITH change AS (
		SELECT m.inventory_item_id, m.location_id, sum(m.delta) AS units, min(m.created_at) >= @until AS later,
			CASE min(m.reference_type) WHEN 'order' THEN 'shipped' WHEN 'order_return' THEN 'returned'
				WHEN 'transfer' THEN CASE WHEN bool_or(t.from_location_id IS NULL) THEN 'received' ELSE 'transferred' END
				ELSE CASE WHEN min(m.reason) IN ('received', 'initial', 'opening_balance') THEN 'received' ELSE 'adjusted' END END AS kind
		FROM stock_movement m LEFT JOIN stock_transfer t ON m.reference_type = 'transfer' AND t.id = m.reference_id
		WHERE m.state <> 'incoming' AND m.created_at >= @from AND (@location = 0 OR m.location_id = @location)
		GROUP BY m.idempotency_key, m.inventory_item_id, m.location_id
		HAVING sum(m.delta) <> 0
	), flow AS (
		SELECT inventory_item_id, location_id, coalesce(sum(units) FILTER (WHERE later), 0) AS later,
			coalesce(sum(units) FILTER (WHERE NOT later AND units > 0), 0) AS "in",
			coalesce(-sum(units) FILTER (WHERE NOT later AND units < 0), 0) AS "out",
			coalesce(sum(units) FILTER (WHERE NOT later AND kind = 'received'), 0) AS received,
			coalesce(sum(units) FILTER (WHERE NOT later AND kind = 'returned'), 0) AS returned,
			coalesce(-sum(units) FILTER (WHERE NOT later AND kind = 'shipped'), 0) AS shipped,
			coalesce(sum(units) FILTER (WHERE NOT later AND kind = 'transferred'), 0) AS transferred,
			coalesce(sum(units) FILTER (WHERE NOT later AND kind = 'adjusted'), 0) AS adjusted
		FROM change GROUP BY 1, 2
	), cost AS (
		-- What it cost at the end is what it cost until the first change after that.
		SELECT DISTINCT ON (inventory_item_id) inventory_item_id, cost_before
		FROM inventory_cost_change WHERE created_at >= @until ORDER BY inventory_item_id, id
	), item AS (
		SELECT i.id, coalesce(c.cost_before, i.unit_cost) AS unit_cost, coalesce(i.sku, '') AS sku, p.title AS name, v.title AS variant, l.location_id,
			l.on_hand - coalesce(f.later, 0) - coalesce(f.in, 0) + coalesce(f.out, 0) AS opening, l.on_hand - coalesce(f.later, 0) AS closing,
			coalesce(f.in, 0) AS "in", coalesce(f.out, 0) AS "out", coalesce(f.received, 0) AS received, coalesce(f.returned, 0) AS returned,
			coalesce(f.shipped, 0) AS shipped, coalesce(f.transferred, 0) AS transferred, coalesce(f.adjusted, 0) AS adjusted
		FROM stock_level l JOIN inventory_item i ON i.id = l.inventory_item_id
		JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id
		LEFT JOIN flow f ON f.inventory_item_id = l.inventory_item_id AND f.location_id = l.location_id
		LEFT JOIN cost c ON c.inventory_item_id = i.id
		WHERE i.tracked AND (@location = 0 OR l.location_id = @location) AND (@category = 0 OR p.category_id = @category)
		AND strpos(search_text(concat_ws(' ', p.title, v.title, i.sku)), search_text(@q)) > 0
	)`

// The columns of StockNumbers, from "item".
const stockNumbers = `
	coalesce(sum(opening), 0)::bigint AS opening, coalesce(sum("in"), 0)::bigint AS "in", coalesce(sum("out"), 0)::bigint AS "out", coalesce(sum(closing), 0)::bigint AS closing,
	coalesce(sum(received), 0)::bigint AS received, coalesce(sum(returned), 0)::bigint AS returned, coalesce(sum(shipped), 0)::bigint AS shipped,
	coalesce(sum(transferred), 0)::bigint AS transferred, coalesce(sum(adjusted), 0)::bigint AS adjusted,
	CASE WHEN @costs THEN coalesce(sum(closing * unit_cost), 0)::bigint END AS value,
	CASE WHEN @costs THEN count(DISTINCT item.id) FILTER (WHERE closing <> 0 AND unit_cost IS NULL) END AS unknown_cost`

func registerStock(api huma.API, pool *pgxpool.Pool, zone *time.Location) {
	type flowInput struct {
		rest.ListQuery
		Choice
		By         string `query:"by" enum:"item,location" default:"item" doc:"What a row is."`
		LocationID int64  `query:"locationId" minimum:"0"`
		CategoryID int64  `query:"categoryId" minimum:"0" doc:"Only products that are in it now."`
	}
	handleReport(api, pool, "/v1/reports/stock", "Report the stock that came in and went out", func(ctx context.Context, in *flowInput) (StockReport, error) {
		costs, err := canSeeStock(ctx, in.Sort)
		if err != nil {
			return StockReport{}, err
		}
		p, err := in.period(time.Now().In(zone))
		if err != nil {
			return StockReport{}, err
		}
		r := StockReport{Days: p.days()}
		args := pgx.NamedArgs{"from": p.first, "until": nextDay(p.last), "location": in.LocationID, "category": in.CategoryID, "costs": costs, "q": in.Q}
		if r.Total, err = rest.Row[StockNumbers](ctx, pool, stockFlow+` SELECT `+stockNumbers+` FROM item`, args); err != nil {
			return r, err
		}
		rows := ` SELECT item.id, name, variant, sku, ` + stockNumbers + ` FROM item GROUP BY item.id, name, variant, sku
			HAVING bool_or(opening <> 0 OR closing <> 0 OR "in" <> 0 OR "out" <> 0)`
		if in.By == "location" {
			rows = ` SELECT l.id, l.name, NULL::text AS variant, NULL::text AS sku, ` + stockNumbers + `
				FROM item JOIN location l ON l.id = item.location_id GROUP BY l.id, l.name`
		}
		r.Page, err = rest.Find[StockRow](ctx, pool, in.ListQuery, rest.List{
			SQL: stockFlow + rows, Args: args,
			Sorts: map[string]string{
				"": rest.ByText("name"), "name": rest.ByText("name"), "sku": "sku", "opening": "opening", "in": `"in"`, "out": `"out"`, "closing": "closing",
				"received": "received", "returned": "returned", "shipped": "shipped", "transferred": "transferred", "adjusted": "adjusted", "value": "value",
			},
		})
		return r, err
	}, func(r StockReport) int { return len(r.Items) })

	type healthInput struct {
		rest.ListQuery
		Group      string `query:"group" enum:"low,idle,all" default:"low"`
		LocationID int64  `query:"locationId" minimum:"0"`
		CategoryID int64  `query:"categoryId" minimum:"0"`
	}
	handleReport(api, pool, "/v1/reports/stock-health", "Report the stock that runs out or doesn't sell", func(ctx context.Context, in *healthInput) (StockHealthReport, error) {
		var r StockHealthReport
		costs, err := canSeeStock(ctx, in.Sort)
		if err != nil {
			return r, err
		}
		sql := `SELECT i.id, p.title AS name, v.title AS variant, coalesce(i.sku, '') AS sku, s.available, s.incoming, s.on_hand, s.sold,
			CASE WHEN s.available <= 0 THEN 0 ELSE s.available * 30 / nullif(s.sold, 0) END AS days_left,
			(SELECT max(created_at) FROM stock_movement WHERE inventory_item_id = i.id AND reason = 'order_created'
				AND (@location = 0 OR location_id = @location)) AS last_sold_at,
			CASE WHEN @costs THEN s.on_hand * i.unit_cost END AS value, i.unit_cost IS NULL AND s.on_hand <> 0 AS unknown, ` + inventory.Low + ` AS low, s.idle
			FROM inventory_item i JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id ` + inventory.Stock + `
			WHERE i.tracked AND p.status <> 'archived' AND (@category = 0 OR p.category_id = @category)
			AND strpos(search_text(concat_ws(' ', p.title, v.title, i.sku)), search_text(@q)) > 0`
		args := pgx.NamedArgs{"location": in.LocationID, "category": in.CategoryID, "costs": costs, "group": in.Group, "q": in.Q}
		groups, err := rest.Rows[struct {
			Name string
			StockHealthGroup
		}](ctx, pool, `
			SELECT g.name, count(t.id) AS items, CASE WHEN @costs THEN coalesce(sum(t.value), 0)::bigint END AS value,
			       CASE WHEN @costs THEN count(*) FILTER (WHERE t.unknown) END AS unknown_cost
			FROM unnest(ARRAY['low', 'idle', 'all']) WITH ORDINALITY g(name, n)
			LEFT JOIN (`+sql+`) t ON CASE g.name WHEN 'low' THEN t.low WHEN 'idle' THEN t.idle ELSE true END
			GROUP BY g.name, g.n ORDER BY g.n`, args)
		if err != nil {
			return r, err
		}
		r.Groups = StockHealthGroups{Low: groups[0].StockHealthGroup, Idle: groups[1].StockHealthGroup, All: groups[2].StockHealthGroup}
		r.Page, err = rest.Find[StockHealthRow](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT id, name, variant, sku, available, incoming, on_hand, sold, days_left, last_sold_at, value FROM (` + sql + `) h
				WHERE CASE @group WHEN 'low' THEN low WHEN 'idle' THEN idle ELSE true END`,
			Args: args,
			Sorts: map[string]string{
				"": rest.ByText("name"), "name": rest.ByText("name"), "sku": "sku", "available": "available", "incoming": "incoming", "onHand": "on_hand", "sold": "sold",
				"daysLeft": "days_left", "lastSoldAt": "last_sold_at", "value": "value",
			},
		})
		return r, err
	}, func(r StockHealthReport) int { return len(r.Items) })
}
