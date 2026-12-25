// Package dashboard sums up how the shop is doing.
package dashboard

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Comparison is a number for the chosen period and for the one before it.
type Comparison struct {
	Current  int64 `json:"current"`
	Previous int64 `json:"previous"`
}

// Day is one day in the shop's time zone.
type Day struct {
	Date   string `json:"date" format:"date"`
	Sales  int64  `json:"sales"`
	Orders int64  `json:"orders"`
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
	ProductID *int64 `json:"productId"`
	Title     string `json:"title"`
	Quantity  int64  `json:"quantity"`
	Sales     int64  `json:"sales" doc:"After discounts, before tax."`
}

// Summary is the whole dashboard.
type Summary struct {
	Sales       Comparison   `json:"sales" doc:"What the orders are worth now, without cancelled ones."`
	Orders      Comparison   `json:"orders"`
	Customers   Comparison   `json:"customers" doc:"New customers."`
	Daily       []Day        `json:"daily" nullable:"false"`
	Todo        Todo         `json:"todo"`
	BestSellers []BestSeller `json:"bestSellers" nullable:"false"`
}

// Register adds the dashboard route. Days start at midnight in timezone.
func Register(api huma.API, pool *pgxpool.Pool, timezone string) {
	type input struct {
		Range string `query:"range" enum:"7d,30d,90d" default:"30d"`
	}
	rest.Handle(api, http.MethodGet, "/v1/dashboard/summary", "Sum up the last days", func(ctx context.Context, in *input) (*rest.Output[Summary], error) {
		return rest.Reply(read(ctx, pool, timezone, map[string]int{"7d": 7, "30d": 30, "90d": 90}[in.Range]))
	})
}

func read(ctx context.Context, db rest.DB, timezone string, days int) (Summary, error) {
	var s Summary
	var err error
	// Whole days that include today, and as many before them.
	type day struct {
		Day
		Customers int64
	}
	all, err := rest.Rows[day](ctx, db, `
		WITH day AS (
		  SELECT d::date AS date, d::date::timestamp AT TIME ZONE $1 AS starts, (d::date + 1)::timestamp AT TIME ZONE $1 AS ends
		  FROM generate_series((now() AT TIME ZONE $1)::date - (2 * $2::int - 1), (now() AT TIME ZONE $1)::date, interval '1 day') d
		)
		SELECT to_char(day.date, 'YYYY-MM-DD') AS date, o.sales, o.orders,
		       (SELECT count(*) FROM customer c WHERE c.created_at >= day.starts AND c.created_at < day.ends) AS customers
		FROM day CROSS JOIN LATERAL (
		  SELECT coalesce(sum(b.current_total), 0)::bigint AS sales, count(*) AS orders
		  FROM orders o JOIN order_balance b ON b.order_id = o.id
		  WHERE o.created_at >= day.starts AND o.created_at < day.ends AND o.cancelled_at IS NULL) o
		ORDER BY day.date`, timezone, days)
	if err != nil {
		return s, err
	}
	s.Daily = make([]Day, 0, days)
	for i, d := range all {
		if i < days {
			s.Sales.Previous += d.Sales
			s.Orders.Previous += d.Orders
			s.Customers.Previous += d.Customers
			continue
		}
		s.Sales.Current += d.Sales
		s.Orders.Current += d.Orders
		s.Customers.Current += d.Customers
		s.Daily = append(s.Daily, d.Day)
	}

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
		SELECT l.product_id, max(l.title) AS title, sum(l.quantity - r.quantity)::bigint AS quantity,
		       sum(l.unit_price * l.quantity - a.amount - r.amount)::bigint AS sales
		FROM order_line l JOIN orders o ON o.id = l.order_id
		CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS amount FROM discount_allocation WHERE order_line_id = l.id) a
		CROSS JOIN LATERAL (SELECT coalesce(sum(quantity), 0) AS quantity, coalesce(sum(subtotal - discount), 0) AS amount FROM refund_line WHERE order_line_id = l.id) r
		WHERE o.cancelled_at IS NULL AND o.created_at >= ((now() AT TIME ZONE $1)::date - ($2::int - 1))::timestamp AT TIME ZONE $1
		GROUP BY l.product_id, CASE WHEN l.product_id IS NULL THEN l.title END
		HAVING sum(l.quantity - r.quantity) > 0 ORDER BY sales DESC, title LIMIT 5`, timezone, days)
	return s, err
}
