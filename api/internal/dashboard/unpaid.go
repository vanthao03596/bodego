package dashboard

import (
	"context"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/clock"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/order"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// Unpaid is an order that the customer still has to pay, all or in part.
type Unpaid struct {
	ID                int64      `json:"id"`
	Number            string     `json:"number"`
	Customer          *string    `json:"customer" doc:"Null for people who may not see orders."`
	Channel           *string    `json:"channel"`
	Gateway           *string    `json:"gateway" doc:"How the customer chose to pay."`
	CreatedAt         time.Time  `json:"createdAt"`
	Days              int64      `json:"days" doc:"Since it was placed."`
	FulfillmentStatus string     `json:"fulfillmentStatus"`
	DeliveryStatus    *string    `json:"deliveryStatus" doc:"How its parcels are doing, as in the list of orders. Null before anything ships."`
	DeliveredAt       *time.Time `json:"deliveredAt" doc:"When its last parcel arrived. Null if none has, or nobody noted when."`
	Delivered         bool       `json:"delivered" doc:"A parcel has arrived."`
	Total             int64      `json:"total" doc:"What the order is worth now."`
	Paid              int64      `json:"paid"`
	Owed              int64      `json:"owed"`
	ArrivedOwed       int64      `json:"arrivedOwed" doc:"How much of that is for parcels that arrived."`
}

// Owed is how much is still to come.
type Owed struct {
	Orders int64 `json:"orders"`
	Amount int64 `json:"amount"`
}

// UnpaidGroups overlap: an order can be in several.
type UnpaidGroups struct {
	All       Owed `json:"all"`
	Delivered Owed `json:"delivered" doc:"With a parcel that arrived and isn't paid. The amount is without what is still to come."`
	Week      Owed `json:"week" doc:"Placed more than 7 days ago."`
	Month     Owed `json:"month" doc:"Placed more than 30 days ago."`
}

// UnpaidReport is how things are now, and not about a period.
type UnpaidReport struct {
	Groups UnpaidGroups `json:"groups"`
	rest.Page[Unpaid]
}

func registerUnpaid(api huma.API, pool *pgxpool.Pool) {
	type input struct {
		rest.ListQuery
		Group     string `query:"group" enum:"delivered,week,month"`
		ChannelID int64  `query:"channelId" minimum:"0"`
	}
	handleReport(api, pool, "/v1/reports/unpaid", "Report the orders that aren't paid", func(ctx context.Context, in *input) (UnpaidReport, error) {
		var r UnpaidReport
		// The same orders as those behind "to be paid" on the overview.
		sql := `SELECT o.id, o.number, CASE WHEN @orders THEN ` + order.CustomerName + ` END AS customer,
			(SELECT name FROM channel WHERE id = o.channel_id) AS channel,
			` + order.Gateway + ` AS gateway, o.fulfillment_status, ` + order.DeliveryStatus + ` AS delivery_status,
			o.created_at, ((now() AT TIME ZONE @timezone)::date - (o.created_at AT TIME ZONE @timezone)::date)::bigint AS days,
			f.delivered_at, f.delivered, b.current_total::bigint AS total, (b.paid - b.refunded)::bigint AS paid, -b.balance::bigint AS owed, arrived_due(o.id, -b.balance) AS arrived_owed
			FROM orders o LEFT JOIN customer c ON c.id = o.customer_id JOIN order_balance b ON b.order_id = o.id
			CROSS JOIN LATERAL (SELECT max(delivery_changed_at) AS delivered_at, count(*) > 0 AS delivered FROM fulfillment
			                    WHERE order_id = o.id AND delivery_status = 'delivered') f
			WHERE b.balance < 0 AND (@channel = 0 OR o.channel_id = @channel)`
		zone, err := clock.Zone(ctx, pool)
		if err != nil {
			return r, err
		}
		args := pgx.NamedArgs{"timezone": zone.String(), "channel": in.ChannelID, "group": in.Group, "orders": auth.Can(ctx, auth.OrdersView)}
		g, err := rest.Row[struct{ AllOrders, AllAmount, DeliveredOrders, DeliveredAmount, WeekOrders, WeekAmount, MonthOrders, MonthAmount int64 }](ctx, pool, `
			SELECT count(*) AS all_orders, coalesce(sum(owed), 0)::bigint AS all_amount,
			       count(*) FILTER (WHERE arrived_owed > 0) AS delivered_orders, coalesce(sum(arrived_owed), 0)::bigint AS delivered_amount,
			       count(*) FILTER (WHERE days > 7) AS week_orders, coalesce(sum(owed) FILTER (WHERE days > 7), 0)::bigint AS week_amount,
			       count(*) FILTER (WHERE days > 30) AS month_orders, coalesce(sum(owed) FILTER (WHERE days > 30), 0)::bigint AS month_amount
			FROM (`+sql+`) t`, args)
		if err != nil {
			return r, err
		}
		r.Groups = UnpaidGroups{Owed{g.AllOrders, g.AllAmount}, Owed{g.DeliveredOrders, g.DeliveredAmount}, Owed{g.WeekOrders, g.WeekAmount}, Owed{g.MonthOrders, g.MonthAmount}}
		r.Page, err = rest.Find[Unpaid](ctx, pool, in.ListQuery, rest.List{
			SQL:   `SELECT * FROM (` + sql + `) u WHERE CASE @group WHEN 'delivered' THEN arrived_owed > 0 WHEN 'week' THEN days > 7 WHEN 'month' THEN days > 30 ELSE true END`,
			Args:  args,
			Sorts: map[string]string{"": "created_at", "createdAt": "created_at", "deliveredAt": "delivered_at", "total": "total", "owed": "owed"},
		})
		for i := range r.Items {
			if r.Items[i].Customer != nil {
				customer.HideName(ctx, r.Items[i].Customer)
			}
		}
		return r, err
	}, func(r UnpaidReport) int { return len(r.Items) })
}
