// Package dashboard sums up how the shop is doing.
package dashboard

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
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
	ToShip       int64 `json:"toShip" doc:"Open orders with something left to ship."`
	Unpaid       int64 `json:"unpaid" doc:"Orders the customer still has to pay."`
	UnpaidAmount int64 `json:"unpaidAmount"`
	Owed         int64 `json:"owed" doc:"Orders where the shop owes the customer money."`
	OwedAmount   int64 `json:"owedAmount"`
	OpenReturns  int64 `json:"openReturns"`
	LowStock     int64 `json:"lowStock" doc:"Tracked items on sale with 5 or fewer available."`
}

// BestSeller is a product and what it sold in the period.
type BestSeller struct {
	ProductID *int64  `json:"productId"`
	Title     string  `json:"title"`
	ImageID   *string `json:"imageId" doc:"The product's first image."`
	Quantity  int64   `json:"quantity"`
	Sales     int64   `json:"sales" doc:"After discounts, before tax."`
}

// Summary is the whole dashboard.
type Summary struct {
	Sales       Comparison   `json:"sales" doc:"What the orders are worth now, without cancelled ones."`
	Orders      Comparison   `json:"orders"`
	Customers   Comparison   `json:"customers" doc:"New customers."`
	Points      []Point      `json:"points" nullable:"false"`
	Todo        Todo         `json:"todo"`
	BestSellers []BestSeller `json:"bestSellers" nullable:"false"`
}

// Register adds the dashboard route. Days start at midnight in timezone.
func Register(api huma.API, pool *pgxpool.Pool, timezone string) {
	type input struct {
		Range string `query:"range" enum:"today,7d,30d,90d" default:"30d"`
	}
	rest.Handle(api, http.MethodGet, "/v1/dashboard/summary", "Sum up today or the last days", func(ctx context.Context, in *input) (*rest.Output[Summary], error) {
		return rest.Reply(read(ctx, pool, timezone, map[string]int{"today": 1, "7d": 7, "30d": 30, "90d": 90}[in.Range]))
	}, auth.Needs(auth.ReportsView))
}

func read(ctx context.Context, db rest.DB, timezone string, days int) (Summary, error) {
	var s Summary
	var err error
	// Whole days that include today, and as many before them. A single day is
	// split into hours.
	if s.Points, err = rest.Rows[Point](ctx, db, `
		WITH step AS (
		  SELECT starts, CASE WHEN $2::int = 1 THEN interval '1 hour' ELSE interval '1 day' END AS size
		  FROM (SELECT date_trunc('day', now() AT TIME ZONE $1) AS today) t,
		       generate_series(today - make_interval(days => $2::int - 1), today + interval '23 hours', CASE WHEN $2::int = 1 THEN interval '1 hour' ELSE interval '1 day' END) starts
		)
		SELECT to_char(starts, 'YYYY-MM-DD') AS date, CASE WHEN $2::int = 1 THEN extract(hour FROM starts)::bigint END AS hour,
		       o.sales, o.orders, p.sales AS previous_sales
		FROM step
		CROSS JOIN LATERAL (
		  SELECT coalesce(sum(b.current_total), 0)::bigint AS sales, count(*) AS orders
		  FROM orders o JOIN order_balance b ON b.order_id = o.id
		  WHERE o.created_at >= starts AT TIME ZONE $1 AND o.created_at < (starts + size) AT TIME ZONE $1 AND o.cancelled_at IS NULL) o
		CROSS JOIN LATERAL (
		  SELECT coalesce(sum(b.current_total), 0)::bigint AS sales
		  FROM orders o JOIN order_balance b ON b.order_id = o.id
		  WHERE o.created_at >= (starts - make_interval(days => $2::int)) AT TIME ZONE $1
		    AND o.created_at < (starts + size - make_interval(days => $2::int)) AT TIME ZONE $1 AND o.cancelled_at IS NULL) p
		ORDER BY starts`, timezone, days); err != nil {
		return s, err
	}
	type total struct{ Sales, Orders, Customers int64 }
	// The current period first, then the one before.
	totals, err := rest.Rows[total](ctx, db, `
		SELECT o.sales, o.orders, (SELECT count(*) FROM customer c WHERE c.created_at >= period.starts AND c.created_at <= period.ends) AS customers
		FROM (SELECT back, (date_trunc('day', now() AT TIME ZONE $1) - make_interval(days => $2::int - 1 + back)) AT TIME ZONE $1 AS starts,
		             (now() AT TIME ZONE $1 - make_interval(days => back)) AT TIME ZONE $1 AS ends
		      FROM unnest(ARRAY[0, $2::int]) back) period
		CROSS JOIN LATERAL (
		  SELECT coalesce(sum(b.current_total), 0)::bigint AS sales, count(*) AS orders
		  FROM orders o JOIN order_balance b ON b.order_id = o.id
		  WHERE o.created_at >= period.starts AND o.created_at <= period.ends AND o.cancelled_at IS NULL) o
		ORDER BY back`, timezone, days)
	if err != nil {
		return s, err
	}
	s.Sales = Comparison{totals[0].Sales, totals[1].Sales}
	s.Orders = Comparison{totals[0].Orders, totals[1].Orders}
	s.Customers = Comparison{totals[0].Customers, totals[1].Customers}

	if s.Todo, err = rest.Row[Todo](ctx, db, `
		SELECT (SELECT count(*) FROM orders WHERE cancelled_at IS NULL AND closed_at IS NULL AND fulfillment_status IN ('unfulfilled', 'partially_fulfilled')) AS to_ship,
		       count(*) FILTER (WHERE b.balance < 0) AS unpaid, coalesce(-sum(b.balance) FILTER (WHERE b.balance < 0), 0)::bigint AS unpaid_amount,
		       count(*) FILTER (WHERE b.balance > 0) AS owed, coalesce(sum(b.balance) FILTER (WHERE b.balance > 0), 0)::bigint AS owed_amount,
		       (SELECT count(*) FROM order_return WHERE status IN ('open', 'requested')) AS open_returns,
		       (SELECT count(*) FROM inventory_item i JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id
		        WHERE i.tracked AND p.status = 'active'
		        AND (SELECT coalesce(sum(available), 0) FROM stock_level s WHERE s.inventory_item_id = i.id) <= 5) AS low_stock
		FROM order_balance b`); err != nil {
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
