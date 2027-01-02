package dashboard

import (
	"context"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// DiscountRow is a code, a discount with all of its codes, or what one staff member took off orders they entered.
type DiscountRow struct {
	ID         string  `json:"id" doc:"Unique in the report."`
	DiscountID *int64  `json:"discountId" doc:"Null if it was deleted since."`
	Title      string  `json:"title" doc:"Of what staff took off, who did."`
	Code       *string `json:"code" doc:"Null for a discount without codes, or with all of them together."`
	Automatic  bool    `json:"automatic" doc:"Customers don't enter a code."`
	Manual     bool    `json:"manual" doc:"Not a discount of the shop: a staff member took it off."`
	DiscountNumbers
}

// DiscountNumbers are about the orders with a discount, without the cancelled ones.
type DiscountNumbers struct {
	Orders   int64 `json:"orders"`
	Products int64 `json:"products" doc:"Given on products, as customers see it: with tax if prices include it."`
	Shipping int64 `json:"shipping" doc:"Given on delivery."`
	Amount   int64 `json:"amount" doc:"products + shipping"`
	Sales    int64 `json:"sales" doc:"Of those orders: after discounts and returns, without tax and delivery."`
}

// DiscountReport is a page of rows. Orders with two discounts are in two rows,
// but count once in the totals.
type DiscountReport struct {
	Days
	Total     DiscountNumbers `json:"totals"`
	AllOrders int64           `json:"allOrders" doc:"Also those without a discount."`
	rest.Page[DiscountRow]
}

func registerDiscounts(api huma.API, pool *pgxpool.Pool) {
	type input struct {
		Choice
		rest.ListQuery
		By        string `query:"by" enum:"code,discount" default:"code" doc:"What a row is."`
		ChannelID int64  `query:"channelId" minimum:"0"`
	}
	// One discount of one order. A product that keeps its price in an exchange has the discount of the one it replaces, which
	// was given only once.
	const used = `(SELECT o.id AS order_id, s.goods, a.discount_id, a.staff_id,
		       CASE WHEN a.staff_id IS NULL THEN a.title ELSE coalesce((SELECT name FROM users WHERE id = a.staff_id), a.staff_name, '') END AS title, a.code, g.products, g.shipping
		FROM orders o JOIN order_profit s ON s.order_id = o.id JOIN discount_application a ON a.order_id = o.id
		CROSS JOIN LATERAL (SELECT coalesce(sum(amount) FILTER (WHERE order_line_id IS NOT NULL), 0) AS products,
		                           coalesce(sum(amount) FILTER (WHERE shipping_line_id IS NOT NULL), 0) AS shipping
		                    FROM discount_allocation d WHERE order_id = o.id AND index = a.index
		                      AND (a.discount_id IS NULL AND a.staff_id IS NULL OR NOT EXISTS (SELECT 1 FROM exchange_line WHERE order_line_id = d.order_line_id))) g
		WHERE o.created_at >= @first AND o.created_at < @until AND o.cancelled_at IS NULL AND (@channel = 0 OR o.channel_id = @channel)) u`
	handleReport(api, pool, "/v1/reports/discounts", "Report what each discount gave and brought in", func(ctx context.Context, in *input) (DiscountReport, error) {
		p, err := in.now(ctx, pool)
		if err != nil {
			return DiscountReport{}, err
		}
		r := DiscountReport{Days: p.days()}
		args := pgx.NamedArgs{"first": p.first, "until": nextDay(p.last), "channel": in.ChannelID, "by": in.By}
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM orders o
			WHERE o.created_at >= @first AND o.created_at < @until AND o.cancelled_at IS NULL AND (@channel = 0 OR o.channel_id = @channel)`, args).Scan(&r.AllOrders); err != nil {
			return r, err
		}
		if r.Total, err = rest.Row[DiscountNumbers](ctx, pool, `
			SELECT count(*) AS orders, coalesce(sum(products), 0)::bigint AS products, coalesce(sum(shipping), 0)::bigint AS shipping,
			       coalesce(sum(products + shipping), 0)::bigint AS amount, coalesce(sum(goods), 0)::bigint AS sales
			FROM (SELECT max(goods) AS goods, sum(products) AS products, sum(shipping) AS shipping FROM `+used+` GROUP BY order_id) t`, args); err != nil {
			return r, err
		}
		r.Page, err = rest.Find[DiscountRow](ctx, pool, in.ListQuery, rest.List{
			// A discount that was renamed is still the same one. An order can have a row twice, such as money off in two
			// exchanges, and sold its goods once.
			SQL: `SELECT u.id, u.discount_id, coalesce(max(d.title), max(u.title)) AS title, CASE WHEN @by = 'code' THEN max(u.code) END AS code, bool_and(u.automatic) AS automatic, bool_and(u.manual) AS manual,
				count(*) AS orders, sum(products)::bigint AS products, sum(shipping)::bigint AS shipping, sum(products + shipping)::bigint AS amount, sum(goods)::bigint AS sales
				FROM (SELECT concat_ws(' ', coalesce(discount_id::text, 'staff ' || staff_id, 'title ' || title), CASE WHEN @by = 'code' THEN lower(code) END) AS id, discount_id,
				             max(title) AS title, max(code) AS code, bool_and(code IS NULL AND staff_id IS NULL) AS automatic, bool_and(staff_id IS NOT NULL) AS manual, max(goods) AS goods, sum(products) AS products, sum(shipping) AS shipping
				      FROM ` + used + ` GROUP BY order_id, 1, 2) u LEFT JOIN discount d ON d.id = u.discount_id GROUP BY 1, 2`,
			Args: args,
			Sorts: map[string]string{
				"": "sales", "title": rest.ByText("title"), "code": "code", "orders": "orders", "products": "products", "shipping": "shipping", "amount": "amount", "sales": "sales",
			},
		})
		return r, err
	}, func(r DiscountReport) int { return len(r.Items) })
}
