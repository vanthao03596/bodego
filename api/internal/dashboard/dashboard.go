// Package dashboard sums up how the shop is doing.
package dashboard

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/inventory"
	"github.com/vanthao03596/tanstack-admin/api/internal/order"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Comparison is a number for the chosen period, and for the one it is compared
// with. If the period isn't over, both stop at the same time of day: today until
// 10:00 is compared with yesterday until 10:00, not with all of yesterday.
type Comparison struct {
	Current  int64 `json:"current"`
	Previous int64 `json:"previous"`
}

// Rate is how many out of how many.
type Rate struct {
	Count Comparison `json:"count"`
	Of    Comparison `json:"of"`
}

// Point is one step of the chart: an hour of a single day, a day, or a month of
// a long period. The previous numbers are of the same step of the other period,
// all of it.
type Point struct {
	Date           string `json:"date" format:"date" doc:"The first day, in the shop's time zone."`
	Until          string `json:"until" format:"date" doc:"The last day: the same one, unless the point is a month."`
	Hour           *int64 `json:"hour" doc:"0 to 23, or null when the point is a whole day or more."`
	Sales          int64  `json:"sales"`
	Orders         int64  `json:"orders"`
	Profit         *int64 `json:"profit" doc:"Null for people who may not see costs."`
	PreviousSales  int64  `json:"previousSales"`
	PreviousOrders int64  `json:"previousOrders"`
	PreviousProfit *int64 `json:"previousProfit"`
}

// Todo counts what needs someone's attention, whatever the period.
type Todo struct {
	Orders *order.Todo       `json:"orders" doc:"Null for people who may not see orders."`
	Stock  *inventory.Health `json:"stock" doc:"Null for people who may not see the stock."`
}

// BestSeller is a product and what it sold in the period.
type BestSeller struct {
	ProductID *int64  `json:"productId"`
	Title     string  `json:"title"`
	ImageID   *string `json:"imageId" doc:"The product's first image."`
	Quantity  int64   `json:"quantity"`
	Sales     int64   `json:"sales" doc:"After discounts, before tax."`
	Profit    *int64  `json:"profit" doc:"Null if a cost is unknown, and for people who may not see costs."`
}

// ChannelSales is what one sales channel sold in the period.
type ChannelSales struct {
	ID     *int64  `json:"id" doc:"Null for orders without a channel."`
	Name   *string `json:"name"`
	Sales  int64   `json:"sales"`
	Orders int64   `json:"orders"`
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
	From         string         `json:"from" format:"date"`
	To           string         `json:"to" format:"date" doc:"Included. Never after today."`
	PreviousFrom string         `json:"previousFrom" format:"date"`
	PreviousTo   string         `json:"previousTo" format:"date"`
	Sales        Comparison     `json:"sales" doc:"Net: products after discounts and returns, without shipping and tax. Cancelled orders don't count."`
	Orders       Comparison     `json:"orders"`
	Profit       *Profit        `json:"profit" doc:"Null for people who may not see costs."`
	Returning    Rate           `json:"returning" doc:"Of the customers who ordered, those who had before."`
	Refused      Rate           `json:"refused" doc:"Of the orders whose parcels reached the customer, those with one that was refused."`
	Returned     Rate           `json:"returned" doc:"Of the orders that were delivered, those with something sent back."`
	Exchanged    Rate           `json:"exchanged" doc:"Of those with something sent back, the ones that got other products for it."`
	Breakdown    Breakdown      `json:"breakdown"`
	Points       []Point        `json:"points" nullable:"false"`
	BestSellers  []BestSeller   `json:"bestSellers" nullable:"false" doc:"The top five by sales, by quantity and by profit, together."`
	Channels     []ChannelSales `json:"channels" nullable:"false" doc:"All of them, also when the rest is of one."`
}

// Register adds the dashboard routes. Days start at midnight in the shop's
// time zone.
func Register(api huma.API, pool *pgxpool.Pool) {
	type input struct {
		Choice
		ChannelID int64 `query:"channelId" minimum:"0" doc:"0 adds all channels together."`
	}
	rest.Handle(api, http.MethodGet, "/v1/dashboard/summary", "Sum up a period", func(ctx context.Context, in *input) (*rest.Output[Summary], error) {
		p, err := in.now(ctx, pool)
		if err != nil {
			return nil, err
		}
		return rest.Reply(read(ctx, pool, p, in.ChannelID))
	}, auth.Needs(auth.ReportsView))
	registerSales(api, pool)
	registerPayments(api, pool)
	registerUnpaid(api, pool)
	registerTax(api, pool)
	registerStock(api, pool)
	registerReturns(api, pool)
	registerDiscounts(api, pool)
	registerBuyers(api, pool)
	rest.Handle(api, http.MethodGet, "/v1/dashboard/todo", "Count what needs attention, of what one may see", func(ctx context.Context, _ *struct{}) (*rest.Output[Todo], error) {
		return rest.Reply(readTodo(ctx, pool))
	}, auth.Everyone)
}

func readTodo(ctx context.Context, db rest.DB) (Todo, error) {
	var t Todo
	if auth.Can(ctx, auth.OrdersView) {
		orders, err := order.CountTodo(ctx, db)
		if err != nil {
			return t, err
		}
		t.Orders = &orders
	}
	if auth.Can(ctx, auth.InventoryView) {
		stock, err := inventory.CheckHealth(ctx, db)
		if err != nil {
			return t, err
		}
		t.Stock = &stock
	}
	return t, nil
}

// orders are those of both periods that count, as "o". before is whether it's of
// the previous one; counted leaves out what came later than this time of day.
const orders = `(
	SELECT o.*, false AS before, true AS counted FROM orders o
	WHERE o.created_at >= $1 AND o.created_at < $2 AND o.cancelled_at IS NULL AND ($6::bigint = 0 OR o.channel_id = $6)
	UNION ALL
	SELECT o.*, true, o.created_at < $5 FROM orders o
	WHERE o.created_at >= $3 AND o.created_at < $4 AND o.cancelled_at IS NULL AND ($6::bigint = 0 OR o.channel_id = $6)) o`

func read(ctx context.Context, db rest.DB, p period, channel int64) (Summary, error) {
	s := Summary{
		From: p.first.Format(time.DateOnly), To: p.last.Format(time.DateOnly),
		PreviousFrom: p.previousFirst.Format(time.DateOnly), PreviousTo: p.previousLast.Format(time.DateOnly),
	}
	costs := auth.Can(ctx, auth.CostsView)
	args := []any{p.first, nextDay(p.last), p.previousFirst, nextDay(p.previousLast), p.previousUntil, channel}

	type sum struct {
		Before                                     bool
		Starts                                     string
		Sales, Orders, Profit                      int64
		CountedSales, CountedOrders, CountedProfit int64
		KnownSales, UnknownCost                    int64
	}
	steps, err := rest.Rows[sum](ctx, db, `
		SELECT before, to_char(date_trunc($7, o.created_at AT TIME ZONE $8 + CASE WHEN before THEN make_interval(days => $9::int) ELSE interval '0' END), 'YYYY-MM-DD HH24') AS starts,
		       sum(goods)::bigint AS sales, count(*) AS orders, coalesce(sum(goods - cost), 0)::bigint AS profit,
		       coalesce(sum(goods) FILTER (WHERE counted), 0)::bigint AS counted_sales, count(*) FILTER (WHERE counted) AS counted_orders,
		       coalesce(sum(goods - cost) FILTER (WHERE counted), 0)::bigint AS counted_profit,
		       coalesce(sum(goods) FILTER (WHERE cost IS NOT NULL), 0)::bigint AS known_sales, count(*) FILTER (WHERE cost IS NULL) AS unknown_cost
		FROM `+orders+` JOIN order_profit p ON p.order_id = o.id GROUP BY 1, 2`,
		append(args, p.unit, p.zone(), p.daysBetween())...)
	if err != nil {
		return s, err
	}
	var profit Profit
	type key struct {
		before bool
		starts string
	}
	at := map[key]sum{}
	for _, one := range steps {
		at[key{one.Before, one.Starts}] = one
		if one.Before {
			s.Sales.Previous += one.CountedSales
			s.Orders.Previous += one.CountedOrders
			profit.Previous += one.CountedProfit
			continue
		}
		s.Sales.Current += one.Sales
		s.Orders.Current += one.Orders
		profit.Current += one.Profit
		profit.Sales += one.KnownSales
		profit.UnknownCost += one.UnknownCost
	}
	for _, point := range p.points() {
		now, before := at[key{false, point.starts}], at[key{true, point.starts}]
		point.Sales, point.Orders = now.Sales, now.Orders
		point.PreviousSales, point.PreviousOrders = before.Sales, before.Orders
		if costs {
			point.Profit, point.PreviousProfit = &now.Profit, &before.Profit
		}
		s.Points = append(s.Points, point.Point)
	}
	if costs {
		s.Profit = &profit
	}

	type rates struct {
		Before                                                              bool
		Buyers, Returning, Reached, Refused, Delivered, Returned, Exchanged int64
	}
	both, err := rest.Rows[rates](ctx, db, `
		SELECT before, count(DISTINCT customer_id) AS buyers, count(DISTINCT customer_id) FILTER (WHERE again) AS returning,
		       count(*) FILTER (WHERE delivered OR refused) AS reached, count(*) FILTER (WHERE refused) AS refused,
		       count(*) FILTER (WHERE delivered) AS delivered, count(*) FILTER (WHERE delivered AND returned) AS returned,
		       count(*) FILTER (WHERE delivered AND returned AND exchanged) AS exchanged
		FROM `+orders+`
		CROSS JOIN LATERAL (
		  SELECT EXISTS (SELECT 1 FROM orders e WHERE e.customer_id = o.customer_id AND e.created_at < o.created_at AND e.cancelled_at IS NULL) AS again,
		         EXISTS (SELECT 1 FROM fulfillment f WHERE f.order_id = o.id AND f.delivery_status = 'delivered') AS delivered,
		         EXISTS (SELECT 1 FROM fulfillment f WHERE f.order_id = o.id AND f.delivery_status = 'refused') AS refused,
		         EXISTS (SELECT 1 FROM order_return r JOIN return_line l ON l.return_id = r.id
		                 WHERE r.order_id = o.id AND r.status NOT IN ('declined', 'cancelled') AND l.reason <> 'refused') AS returned,
		         EXISTS (SELECT 1 FROM order_return t WHERE t.order_id = o.id AND t.status NOT IN ('declined', 'cancelled') AND `+exchanges+`) AS exchanged) x
		WHERE counted GROUP BY before`, args...)
	if err != nil {
		return s, err
	}
	for _, r := range both {
		for _, rate := range []struct {
			to        *Rate
			count, of int64
		}{{&s.Returning, r.Returning, r.Buyers}, {&s.Refused, r.Refused, r.Reached}, {&s.Returned, r.Returned, r.Delivered}, {&s.Exchanged, r.Exchanged, r.Returned}} {
			if r.Before {
				rate.to.Count.Previous, rate.to.Of.Previous = rate.count, rate.of
			} else {
				rate.to.Count.Current, rate.to.Of.Current = rate.count, rate.of
			}
		}
	}

	if s.Breakdown, err = rest.Row[Breakdown](ctx, db, `
		SELECT coalesce(sum(l.goods), 0)::bigint AS goods, coalesce(sum(l.discounts), 0)::bigint AS discounts, coalesce(sum(l.returns), 0)::bigint AS returns,
		       coalesce(sum(o.shipping_total - d.shipping - h.tax), 0)::bigint AS shipping, coalesce(sum(o.tax_total - r.tax), 0)::bigint AS tax,
		       coalesce(sum(a.adjustments), 0)::bigint AS adjustments, coalesce(sum(b.current_total), 0)::bigint AS total
		FROM `+orders+` JOIN order_balance b ON b.order_id = o.id
		CROSS JOIN LATERAL (SELECT sum(goods) AS goods, sum(discounts) AS discounts, sum(returns) AS returns FROM order_line_sales WHERE order_id = o.id) l
		CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS shipping FROM discount_allocation WHERE order_id = o.id AND shipping_line_id IS NOT NULL) d
		CROSS JOIN LATERAL (SELECT coalesce(sum(tax), 0) AS tax FROM order_shipping_line WHERE order_id = o.id) h
		CROSS JOIN LATERAL (SELECT coalesce(sum(x.tax), 0) AS tax FROM refund_line x JOIN refund f ON f.id = x.refund_id WHERE f.order_id = o.id) r
		CROSS JOIN LATERAL (SELECT coalesce(sum(adjustment), 0) AS adjustments FROM refund WHERE order_id = o.id) a
		WHERE NOT before`, args...); err != nil {
		return s, err
	}
	if s.BestSellers, err = rest.Rows[BestSeller](ctx, db, `
		WITH sold AS (
		  SELECT l.product_id, max(l.title) AS title, sum(l.quantity - r.returned)::bigint AS quantity, sum(x.sales)::bigint AS sales,
		         CASE WHEN $7 AND NOT bool_or(l.unit_cost IS NULL AND l.quantity > r.restocked)
		              THEN sum(x.sales - coalesce(l.unit_cost, 0) * (l.quantity - r.restocked))::bigint END AS profit
		  FROM `+orders+` JOIN order_line l ON l.order_id = o.id JOIN order_line_sales r ON r.order_line_id = l.id
		  CROSS JOIN LATERAL (SELECT r.goods - r.discounts - r.returns AS sales) x
		  WHERE NOT before
		  GROUP BY l.product_id, CASE WHEN l.product_id IS NULL THEN l.title END
		  HAVING sum(l.quantity - r.returned) > 0
		), ranked AS (
		  SELECT *, row_number() OVER (ORDER BY sales DESC, title) AS by_sales, row_number() OVER (ORDER BY quantity DESC, title) AS by_quantity,
		         CASE WHEN profit IS NOT NULL THEN row_number() OVER (ORDER BY profit DESC NULLS LAST, title) END AS by_profit
		  FROM sold
		)
		SELECT product_id, title, quantity, sales, profit,
		       (SELECT m.image_id::text FROM product_image m WHERE m.product_id = r.product_id ORDER BY m.position LIMIT 1) AS image_id
		FROM ranked r WHERE least(by_sales, by_quantity, by_profit) <= 5 ORDER BY by_sales`, append(args, costs)...); err != nil {
		return s, err
	}
	args[len(args)-1] = int64(0)
	s.Channels, err = rest.Rows[ChannelSales](ctx, db, `
		SELECT o.channel_id AS id, max(h.name) AS name, sum(p.goods)::bigint AS sales, count(*) AS orders
		FROM `+orders+` JOIN order_profit p ON p.order_id = o.id LEFT JOIN channel h ON h.id = o.channel_id
		WHERE NOT before GROUP BY o.channel_id ORDER BY sales DESC, name`, args...)
	return s, err
}
