// Package dashboard sums up how the shop is doing.
package dashboard

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/order"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Comparison is a number for the chosen period up to now, and for the period
// before it up to the same time. Today until 10:00 is compared with yesterday
// until 10:00, not with all of yesterday.
type Comparison struct {
	Current  int64 `json:"current"`
	Previous int64 `json:"previous"`
}

// Point is one step of the chart: a day, or an hour when the period is today.
type Point struct {
	Date          string `json:"date" format:"date" doc:"In the shop's time zone."`
	Hour          *int64 `json:"hour" doc:"0 to 23, or null when the point is a whole day."`
	Sales         int64  `json:"sales"`
	Orders        int64  `json:"orders"`
	PreviousSales int64  `json:"previousSales" doc:"At the same point of the period before, all of it."`
}

// Todo counts what needs someone's attention, whatever the period.
type Todo struct {
	Orders   *order.Todo `json:"orders" doc:"Null for people who may not see orders."`
	LowStock *int64      `json:"lowStock" doc:"Tracked items on sale with 5 or fewer available. Null for people who may not see the stock."`
}

// BestSeller is a product and what it sold in the period.
type BestSeller struct {
	ProductID *int64  `json:"productId"`
	Title     string  `json:"title"`
	ImageID   *string `json:"imageId" doc:"The product's first image."`
	Quantity  int64   `json:"quantity"`
	Sales     int64   `json:"sales" doc:"After discounts, before tax."`
}

// Breakdown is how the sales of the period come about, and what customers pay
// on top. goods - discounts - returns is sales; with shipping and tax, minus
// adjustments, it is total.
type Breakdown struct {
	Goods       int64 `json:"goods" doc:"Products at their price."`
	Discounts   int64 `json:"discounts" doc:"On products."`
	Returns     int64 `json:"returns" doc:"Products that came back or were taken off an order, after discounts."`
	Shipping    int64 `json:"shipping" doc:"After discounts."`
	Tax         int64 `json:"tax" doc:"Without that of returns."`
	Adjustments int64 `json:"adjustments" doc:"Given back on top of the products. Below zero: fees the shop kept."`
	Total       int64 `json:"total" doc:"What the orders are worth now."`
}

// Profit is what the products brought in above their cost. Orders with a
// product of unknown cost are left out.
type Profit struct {
	Comparison
	Sales       int64 `json:"sales" doc:"Of the orders that count, in the current period."`
	UnknownCost int64 `json:"unknownCost" doc:"Orders of the current period that are left out."`
}

// Summary is how the period went.
type Summary struct {
	Sales       Comparison   `json:"sales" doc:"Net: products after discounts and returns, without shipping and tax. Cancelled orders don't count."`
	Orders      Comparison   `json:"orders"`
	Customers   Comparison   `json:"customers" doc:"New customers."`
	Profit      *Profit      `json:"profit" doc:"Null for people who may not see costs."`
	Breakdown   Breakdown    `json:"breakdown"`
	Points      []Point      `json:"points" nullable:"false"`
	BestSellers []BestSeller `json:"bestSellers" nullable:"false"`
}

// Register adds the dashboard routes. Days start at midnight in timezone.
func Register(api huma.API, pool *pgxpool.Pool, timezone string) {
	type input struct {
		Range string `query:"range" enum:"today,7d,30d,90d" default:"30d"`
	}
	rest.Handle(api, http.MethodGet, "/v1/dashboard/summary", "Sum up today or the last days", func(ctx context.Context, in *input) (*rest.Output[Summary], error) {
		return rest.Reply(read(ctx, pool, timezone, map[string]int{"today": 1, "7d": 7, "30d": 30, "90d": 90}[in.Range]))
	}, auth.Needs(auth.ReportsView))
	rest.Handle(api, http.MethodGet, "/v1/dashboard/todo", "Count what needs attention, of what one may see", func(ctx context.Context, _ *struct{}) (*rest.Output[Todo], error) {
		return rest.Reply(readTodo(ctx, pool, timezone))
	}, auth.Everyone)
}

func readTodo(ctx context.Context, db rest.DB, timezone string) (Todo, error) {
	var t Todo
	if auth.Can(ctx, auth.OrdersView) {
		orders, err := order.CountTodo(ctx, db, timezone)
		if err != nil {
			return t, err
		}
		t.Orders = &orders
	}
	if auth.Can(ctx, auth.InventoryView) {
		type count struct{ LowStock int64 }
		c, err := rest.Row[count](ctx, db, `
			SELECT count(*) AS low_stock FROM inventory_item i JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id
			WHERE i.tracked AND p.status = 'active'
			AND (SELECT coalesce(sum(available), 0) FROM stock_level s WHERE s.inventory_item_id = i.id) <= 5`)
		if err != nil {
			return t, err
		}
		t.LowStock = &c.LowStock
	}
	return t, nil
}

func read(ctx context.Context, db rest.DB, timezone string, days int) (Summary, error) {
	var s Summary
	// Whole days that include today, and as many before them. A single day is
	// split into hours. The previous period counts twice: all of it for the
	// chart, and up to this time of day for the comparison.
	type step struct {
		Date                                          string
		Hour                                          *int64
		Sales, Orders, Profit, ProfitSales            int64
		UnknownCost                                   int64
		PreviousSales                                 int64
		UntilNowSales, UntilNowOrders, UntilNowProfit int64
	}
	steps, err := rest.Rows[step](ctx, db, `
		WITH period AS (
		  SELECT (now() AT TIME ZONE $1)::date - ($2::int - 1) AS first, CASE WHEN $2::int = 1 THEN interval '1 hour' ELSE interval '1 day' END AS size
		), sold AS (
		  -- Orders of both periods, each at its step within its own.
		  SELECT local.placed < first AS before, date_bin(size, local.placed + CASE WHEN local.placed < first THEN make_interval(days => $2::int) ELSE interval '0' END, first::timestamp) AS starts,
		         local.placed + make_interval(days => $2::int) <= now() AT TIME ZONE $1 AS until_now, p.goods, p.cost
		  FROM period
		  JOIN orders o ON o.created_at >= (first - $2::int)::timestamp AT TIME ZONE $1 AND o.created_at < (first + $2::int)::timestamp AT TIME ZONE $1
		  CROSS JOIN LATERAL (SELECT o.created_at AT TIME ZONE $1 AS placed) local
		  JOIN order_profit p ON p.order_id = o.id
		  WHERE o.cancelled_at IS NULL
		)
		SELECT to_char(g.starts, 'YYYY-MM-DD') AS date, CASE WHEN $2::int = 1 THEN extract(hour FROM g.starts)::bigint END AS hour,
		       coalesce(sum(goods) FILTER (WHERE NOT before), 0)::bigint AS sales, count(*) FILTER (WHERE NOT before) AS orders,
		       coalesce(sum(goods - cost) FILTER (WHERE NOT before), 0)::bigint AS profit,
		       coalesce(sum(goods) FILTER (WHERE NOT before AND cost IS NOT NULL), 0)::bigint AS profit_sales,
		       count(*) FILTER (WHERE NOT before AND cost IS NULL) AS unknown_cost,
		       coalesce(sum(goods) FILTER (WHERE before), 0)::bigint AS previous_sales,
		       coalesce(sum(goods) FILTER (WHERE before AND until_now), 0)::bigint AS until_now_sales, count(*) FILTER (WHERE before AND until_now) AS until_now_orders,
		       coalesce(sum(goods - cost) FILTER (WHERE before AND until_now), 0)::bigint AS until_now_profit
		FROM period CROSS JOIN LATERAL generate_series(first::timestamp, first + $2::int - size, size) g(starts)
		LEFT JOIN sold ON sold.starts = g.starts
		GROUP BY g.starts ORDER BY g.starts`, timezone, days)
	if err != nil {
		return s, err
	}
	var profit Profit
	for _, p := range steps {
		s.Points = append(s.Points, Point{Date: p.Date, Hour: p.Hour, Sales: p.Sales, Orders: p.Orders, PreviousSales: p.PreviousSales})
		s.Sales.Current += p.Sales
		s.Sales.Previous += p.UntilNowSales
		s.Orders.Current += p.Orders
		s.Orders.Previous += p.UntilNowOrders
		profit.Current += p.Profit
		profit.Previous += p.UntilNowProfit
		profit.Sales += p.ProfitSales
		profit.UnknownCost += p.UnknownCost
	}
	if auth.Can(ctx, auth.CostsView) {
		s.Profit = &profit
	}

	if s.Customers, err = rest.Row[Comparison](ctx, db, `
		SELECT count(*) FILTER (WHERE created_at >= first::timestamp AT TIME ZONE $1) AS current,
		       count(*) FILTER (WHERE created_at < first::timestamp AT TIME ZONE $1 AND created_at <= (now() AT TIME ZONE $1 - make_interval(days => $2::int)) AT TIME ZONE $1) AS previous
		FROM (SELECT (now() AT TIME ZONE $1)::date - ($2::int - 1) AS first) period
		JOIN customer ON created_at >= (first - $2::int)::timestamp AT TIME ZONE $1`, timezone, days); err != nil {
		return s, err
	}
	if s.Breakdown, err = rest.Row[Breakdown](ctx, db, `
		SELECT coalesce(sum(l.goods), 0)::bigint AS goods, coalesce(sum(d.products), 0)::bigint AS discounts, coalesce(sum(r.returns), 0)::bigint AS returns,
		       coalesce(sum(o.shipping_total - d.shipping), 0)::bigint AS shipping, coalesce(sum(o.tax_total - r.tax), 0)::bigint AS tax,
		       coalesce(sum(a.adjustments), 0)::bigint AS adjustments, coalesce(sum(b.current_total), 0)::bigint AS total
		FROM orders o JOIN order_balance b ON b.order_id = o.id
		CROSS JOIN LATERAL (SELECT coalesce(sum(unit_price * quantity), 0) AS goods FROM order_line WHERE order_id = o.id) l
		CROSS JOIN LATERAL (SELECT coalesce(sum(amount) FILTER (WHERE a.order_line_id IS NOT NULL), 0) AS products,
		                           coalesce(sum(amount) FILTER (WHERE a.shipping_line_id IS NOT NULL), 0) AS shipping
		                    FROM discount_allocation a WHERE a.order_id = o.id) d
		CROSS JOIN LATERAL (SELECT coalesce(sum(x.subtotal - x.discount), 0) AS returns, coalesce(sum(x.tax), 0) AS tax
		                    FROM refund_line x JOIN refund f ON f.id = x.refund_id WHERE f.order_id = o.id) r
		CROSS JOIN LATERAL (SELECT coalesce(sum(adjustment), 0) AS adjustments FROM refund WHERE order_id = o.id) a
		WHERE o.cancelled_at IS NULL AND o.created_at >= ((now() AT TIME ZONE $1)::date - ($2::int - 1))::timestamp AT TIME ZONE $1`, timezone, days); err != nil {
		return s, err
	}
	s.BestSellers, err = rest.Rows[BestSeller](ctx, db, `
		SELECT l.product_id, max(l.title) AS title,
		       (SELECT m.image_id::text FROM product_image m WHERE m.product_id = l.product_id ORDER BY m.position LIMIT 1) AS image_id,
		       sum(l.quantity - r.quantity)::bigint AS quantity,
		       sum(l.unit_price * l.quantity - a.amount - r.amount)::bigint AS sales
		FROM order_line l JOIN orders o ON o.id = l.order_id
		CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS amount FROM discount_allocation WHERE order_line_id = l.id) a
		CROSS JOIN LATERAL (SELECT coalesce(sum(quantity), 0) AS quantity, coalesce(sum(subtotal - discount), 0) AS amount FROM refund_line WHERE order_line_id = l.id) r
		WHERE o.cancelled_at IS NULL AND o.created_at >= ((now() AT TIME ZONE $1)::date - ($2::int - 1))::timestamp AT TIME ZONE $1
		GROUP BY l.product_id, CASE WHEN l.product_id IS NULL THEN l.title END
		HAVING sum(l.quantity - r.quantity) > 0 ORDER BY sales DESC, title LIMIT 5`, timezone, days)
	return s, err
}
