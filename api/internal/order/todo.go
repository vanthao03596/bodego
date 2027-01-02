package order

import (
	"context"

	"github.com/vanthao03596/bodego/api/internal/clock"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// Todo counts the orders and carts that need someone's attention. Each number is
// how many rows the list has that the dashboard opens for it.
type Todo struct {
	ToShip              int64  `json:"toShip" doc:"Open orders with something left to ship."`
	LateToShip          int64  `json:"lateToShip" doc:"Those of them placed on lateUntil or earlier."`
	LateUntil           string `json:"lateUntil" format:"date" doc:"The day before yesterday, in the shop's time zone."`
	Unpaid              int64  `json:"unpaid" doc:"Orders the customer still has to pay."`
	UnpaidAmount        int64  `json:"unpaidAmount"`
	DeliveredUnpaid     int64  `json:"deliveredUnpaid" doc:"Those of them where that is for a parcel that has arrived."`
	DeliveredUnpaidOwed int64  `json:"deliveredUnpaidAmount" doc:"Without what they pay when the rest of the order arrives."`
	Owed                int64  `json:"owed" doc:"Orders where the shop owes the customer money."`
	OwedAmount          int64  `json:"owedAmount"`
	OpenReturns         int64  `json:"openReturns" doc:"Orders with a return that isn't finished."`
	RefusedReturns      int64  `json:"refusedReturns" doc:"Those of them with a parcel that the customer refused."`
	AskedReturns        int64  `json:"askedReturns" doc:"Those with a return that staff still have to approve or decline."`
	UnmatchedTransfers  int64  `json:"unmatchedTransfers" doc:"Bank transfers that arrived, while nobody knows for which order."`
	UnmatchedAmount     int64  `json:"unmatchedAmount"`
	AbandonedCarts      int64  `json:"abandonedCarts"`
	AbandonedAmount     int64  `json:"abandonedAmount"`
}

// balances is order_id and balance of the view order_balance, for all orders at once. The view
// looks up the money of each order by itself, which is right for a few orders and slow for all.
// TestBalancesFollowTheView checks that they agree.
const balances = `(
	SELECT o.id AS order_id, m.balance + least(coalesce(e.value, 0), greatest(-m.balance, 0)) AS balance
	FROM orders o
	LEFT JOIN (SELECT order_id, sum(CASE WHEN kind = 'refund' THEN -amount ELSE amount END) AS net FROM payment_transaction
	           WHERE status = 'success' AND kind IN ('sale', 'capture', 'refund') GROUP BY order_id) p ON p.order_id = o.id
	LEFT JOIN (SELECT f.order_id, sum(l.amount) AS amount FROM refund_line l JOIN refund f ON f.id = l.refund_id GROUP BY f.order_id) l ON l.order_id = o.id
	LEFT JOIN (SELECT order_id, sum(adjustment) AS adjustment FROM refund GROUP BY order_id) f ON f.order_id = o.id
	LEFT JOIN (SELECT order_id, sum(return_value(id)) AS value FROM order_return WHERE status = 'open' AND exchange_sent_at IS NOT NULL GROUP BY order_id) e ON e.order_id = o.id
	CROSS JOIN LATERAL (SELECT coalesce(p.net, 0) - (o.total - coalesce(l.amount, 0) - coalesce(f.adjustment, 0)) AS balance) m)`

// CountTodo counts what waits right now. Days start at midnight in the shop's
// time zone.
func CountTodo(ctx context.Context, db rest.DB) (Todo, error) {
	zone, err := clock.Zone(ctx, db)
	if err != nil {
		return Todo{}, err
	}
	return rest.Row[Todo](ctx, db, `
		SELECT o.*, c.*, b.*, to_char(late.day, 'YYYY-MM-DD') AS late_until
		FROM (SELECT (now() AT TIME ZONE $1)::date - 2 AS day) late
		CROSS JOIN LATERAL (
		  SELECT count(*) FILTER (WHERE ship) AS to_ship,
		         count(*) FILTER (WHERE ship AND created_at < (late.day + 1)::timestamp AT TIME ZONE $1) AS late_to_ship,
		         count(*) FILTER (WHERE balance < 0) AS unpaid, coalesce(-sum(balance) FILTER (WHERE balance < 0), 0)::bigint AS unpaid_amount,
		         count(*) FILTER (WHERE arrived_due > 0) AS delivered_unpaid, coalesce(sum(arrived_due), 0)::bigint AS delivered_unpaid_owed,
		         count(*) FILTER (WHERE balance > 0) AS owed, coalesce(sum(balance) FILTER (WHERE balance > 0), 0)::bigint AS owed_amount,
		         count(*) FILTER (WHERE in_return) AS open_returns, count(*) FILTER (WHERE in_return AND refused) AS refused_returns, count(*) FILTER (WHERE asked) AS asked_returns
		  FROM (SELECT o.created_at, b.balance, `+needsShipping+` AS ship, `+needsReturn+` AS in_return, `+needsAnswer+` AS asked,
		               CASE WHEN b.balance < 0 THEN arrived_due(o.id, -b.balance) ELSE 0 END AS arrived_due, `+hasParcel("'refused'")+` AS refused
		        FROM orders o JOIN `+balances+` b ON b.order_id = o.id) o) o
		CROSS JOIN (
		  SELECT count(*) AS abandoned_carts, coalesce(sum(l.subtotal), 0)::bigint AS abandoned_amount
		  FROM cart c `+cartLines+` WHERE c.status = 'active' AND l.item_count > 0 AND `+abandoned+`) c
		CROSS JOIN (SELECT count(*) AS unmatched_transfers, coalesce(sum(amount), 0)::bigint AS unmatched_amount FROM bank_transfer WHERE transaction_id IS NULL AND NOT ignored) b`, zone.String())
}
