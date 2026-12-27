package order

import (
	"context"

	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Todo counts the orders and carts that need someone's attention. Each number is
// how many rows the list has that the dashboard opens for it.
type Todo struct {
	ToShip              int64  `json:"toShip" doc:"Open orders with something left to ship."`
	LateToShip          int64  `json:"lateToShip" doc:"Those of them placed on lateUntil or earlier."`
	LateUntil           string `json:"lateUntil" format:"date" doc:"The day before yesterday, in the shop's time zone."`
	Unpaid              int64  `json:"unpaid" doc:"Orders the customer still has to pay."`
	UnpaidAmount        int64  `json:"unpaidAmount"`
	DeliveredUnpaid     int64  `json:"deliveredUnpaid" doc:"Those of them with a parcel that has arrived."`
	DeliveredUnpaidOwed int64  `json:"deliveredUnpaidAmount"`
	Owed                int64  `json:"owed" doc:"Orders where the shop owes the customer money."`
	OwedAmount          int64  `json:"owedAmount"`
	OpenReturns         int64  `json:"openReturns" doc:"Orders with a return that isn't finished."`
	RefusedReturns      int64  `json:"refusedReturns" doc:"Those of them with a parcel that the customer refused."`
	AbandonedCarts      int64  `json:"abandonedCarts"`
	AbandonedAmount     int64  `json:"abandonedAmount"`
}

// CountTodo counts what waits right now. Days start at midnight in timezone.
func CountTodo(ctx context.Context, db rest.DB, timezone string) (Todo, error) {
	return rest.Row[Todo](ctx, db, `
		SELECT o.*, c.*, to_char(late.day, 'YYYY-MM-DD') AS late_until
		FROM (SELECT (now() AT TIME ZONE $1)::date - 2 AS day) late
		CROSS JOIN LATERAL (
		  SELECT count(*) FILTER (WHERE ship) AS to_ship,
		         count(*) FILTER (WHERE ship AND created_at < (late.day + 1)::timestamp AT TIME ZONE $1) AS late_to_ship,
		         count(*) FILTER (WHERE balance < 0) AS unpaid, coalesce(-sum(balance) FILTER (WHERE balance < 0), 0)::bigint AS unpaid_amount,
		         count(*) FILTER (WHERE balance < 0 AND delivered) AS delivered_unpaid,
		         coalesce(-sum(balance) FILTER (WHERE balance < 0 AND delivered), 0)::bigint AS delivered_unpaid_owed,
		         count(*) FILTER (WHERE balance > 0) AS owed, coalesce(sum(balance) FILTER (WHERE balance > 0), 0)::bigint AS owed_amount,
		         count(*) FILTER (WHERE in_return) AS open_returns, count(*) FILTER (WHERE in_return AND refused) AS refused_returns
		  FROM (SELECT o.created_at, b.balance, `+needsShipping+` AS ship, `+needsReturn+` AS in_return,
		               `+hasParcel("'delivered'")+` AS delivered, `+hasParcel("'refused'")+` AS refused
		        FROM orders o JOIN order_balance b ON b.order_id = o.id) o) o
		CROSS JOIN (
		  SELECT count(*) AS abandoned_carts, coalesce(sum(l.subtotal), 0)::bigint AS abandoned_amount
		  FROM cart c `+cartLines+` WHERE c.status = 'active' AND l.item_count > 0 AND `+abandoned+`) c`, timezone)
}
