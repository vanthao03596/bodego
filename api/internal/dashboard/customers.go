package dashboard

import (
	"context"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// BuyerNumbers split the sales by whether the customer had ordered before.
// Cancelled orders don't count, as on the overview.
type BuyerNumbers struct {
	Buyers       int64 `json:"buyers" doc:"Customers who ordered."`
	New          int64 `json:"new" doc:"Those whose first order is among these."`
	Returning    int64 `json:"returning" doc:"Those with an order that wasn't their first. Someone who starts and comes back in the same period is in both."`
	FirstOrders  int64 `json:"firstOrders"`
	RepeatOrders int64 `json:"repeatOrders"`
	FirstSales   int64 `json:"firstSales" doc:"Of the first orders, after discounts and returns, without tax and delivery."`
	RepeatSales  int64 `json:"repeatSales"`
	OtherOrders  int64 `json:"otherOrders" doc:"Orders of customers who were deleted."`
	OtherSales   int64 `json:"otherSales"`
	Sales        int64 `json:"sales" doc:"firstSales + repeatSales + otherSales"`
}

// BuyerRow is a step of time.
type BuyerRow struct {
	ID   string `json:"id" doc:"Its first day."`
	From string `json:"from" db:"-" format:"date"`
	To   string `json:"to" db:"-" format:"date"`
	BuyerNumbers
}

// BuyerReport has a row for every step of the period.
type BuyerReport struct {
	Days
	Total BuyerNumbers `json:"totals"`
	rest.Page[BuyerRow]
}

func registerBuyers(api huma.API, pool *pgxpool.Pool, zone *time.Location) {
	type input struct {
		Choice
		By        string `query:"by" enum:"day,week,month" default:"month"`
		ChannelID int64  `query:"channelId" minimum:"0"`
	}
	const numbers = `count(DISTINCT customer_id) AS buyers, count(DISTINCT customer_id) FILTER (WHERE NOT again) AS new, count(DISTINCT customer_id) FILTER (WHERE again) AS returning,
		count(*) FILTER (WHERE NOT again AND customer_id IS NOT NULL) AS first_orders, count(*) FILTER (WHERE again) AS repeat_orders,
		coalesce(sum(goods) FILTER (WHERE NOT again AND customer_id IS NOT NULL), 0)::bigint AS first_sales, coalesce(sum(goods) FILTER (WHERE again), 0)::bigint AS repeat_sales,
		count(*) FILTER (WHERE customer_id IS NULL) AS other_orders, coalesce(sum(goods) FILTER (WHERE customer_id IS NULL), 0)::bigint AS other_sales,
		coalesce(sum(goods), 0)::bigint AS sales
		FROM (SELECT o.customer_id, o.created_at, s.goods, EXISTS (SELECT 1 FROM orders e WHERE e.customer_id = o.customer_id AND e.created_at < o.created_at AND e.cancelled_at IS NULL) AS again
			FROM orders o JOIN order_profit s ON s.order_id = o.id
			WHERE o.created_at >= $1 AND o.created_at < $2 AND o.cancelled_at IS NULL AND ($3::bigint = 0 OR o.channel_id = $3)) t`
	handleReport(api, pool, "/v1/reports/customers", "Report the sales to new and returning customers", func(ctx context.Context, in *input) (BuyerReport, error) {
		p, err := in.period(time.Now().In(zone))
		if err != nil {
			return BuyerReport{}, err
		}
		p.unit = in.By
		r := BuyerReport{Days: p.days()}
		if r.Total, err = rest.Row[BuyerNumbers](ctx, pool, `SELECT `+numbers, p.first, nextDay(p.last), in.ChannelID); err != nil {
			return r, err
		}
		found, err := rest.Rows[BuyerRow](ctx, pool, `SELECT `+startOf("created_at", "$4", "$5")+` AS id, `+numbers+` GROUP BY 1`,
			p.first, nextDay(p.last), in.ChannelID, p.unit, zone.String())
		if err != nil {
			return r, err
		}
		at := map[string]BuyerNumbers{}
		for _, row := range found {
			at[row.ID] = row.BuyerNumbers
		}
		rows := []BuyerRow{}
		for _, step := range p.points() {
			rows = append(rows, BuyerRow{step.Date, step.Date, step.Until, at[step.starts]})
		}
		r.Page = whole(rows)
		return r, nil
	}, func(r BuyerReport) int { return len(r.Items) })
}
