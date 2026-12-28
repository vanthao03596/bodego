package dashboard

import (
	"context"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// ReturnNumbers are how many of the orders placed in a period didn't work out.
// Refused and returned follow the overview. In a row about a product they are
// about that product, not about the rest of its orders.
type ReturnNumbers struct {
	Orders         int64   `json:"orders" doc:"All that were placed."`
	Cancelled      int64   `json:"cancelled"`
	Reached        int64   `json:"reached" doc:"Orders with a parcel that came to the customer, taken or not."`
	Refused        int64   `json:"refused" doc:"Of reached: the customer didn't take it."`
	Delivered      int64   `json:"delivered"`
	Returned       int64   `json:"returned" doc:"Of delivered: the customer sent something back."`
	Exchanged      int64   `json:"exchanged" doc:"Of returned: they got other products for it."`
	CancelledGoods int64   `json:"cancelledGoods" doc:"The products of the cancelled orders, after discounts and without tax."`
	ReturnedGoods  int64   `json:"returnedGoods" doc:"The products that came back or were taken off the other orders, as in the sales report."`
	Reason         *string `json:"reason" doc:"Why customers send it back, most of the time."`
}

// ReturnRow is one product, province, month...
type ReturnRow struct {
	ID         string  `json:"id" doc:"Unique in the report."`
	Name       *string `json:"name"`
	Variant    *string `json:"variant"`
	SKU        *string `json:"sku"`
	From       *string `json:"from" db:"-" format:"date"`
	To         *string `json:"to" db:"-" format:"date"`
	ProductID  *int64  `json:"productId"`
	VariantID  *int64  `json:"variantId"`
	CategoryID *int64  `json:"categoryId"`
	ChannelID  *int64  `json:"channelId"`
	CustomerID *int64  `json:"customerId"`
	StaffID    *int64  `json:"staffId"`
	ReturnNumbers
}

// ReturnReport is a page of rows, with the numbers of all of them together.
type ReturnReport struct {
	Days
	Total ReturnNumbers `json:"totals"`
	rest.Page[ReturnRow]
}

// Reason is why orders were cancelled, refused, returned for money or exchanged.
type Reason struct {
	Kind     string `json:"kind" enum:"cancelled,refused,returned,exchanged"`
	Reason   string `json:"reason"`
	Orders   int64  `json:"orders"`
	Quantity int64  `json:"quantity" doc:"Units."`
	Of       int64  `json:"of" doc:"The units of all reasons of this kind."`
}

// ReasonReport has every reason that was given.
type ReasonReport struct {
	Days
	rest.Page[Reason]
}

// From the orders placed in $1 to $2, "o", their lines, "l", and the products as they are now, "p".
const placedLines = `
	FROM orders o JOIN order_line l ON l.order_id = o.id LEFT JOIN product p ON p.id = l.product_id`

const placedFilter = ` WHERE o.created_at >= $1 AND o.created_at < $2 AND ($3::bigint = 0 OR o.channel_id = $3) AND ($4::bigint = 0 OR p.category_id = $4)`

const returnLines = placedLines + ` JOIN order_line_sales s ON s.order_line_id = l.id
	CROSS JOIN LATERAL (
		SELECT EXISTS (SELECT 1 FROM fulfillment WHERE order_id = o.id AND delivery_status = 'delivered') AS delivered,
		       EXISTS (SELECT 1 FROM fulfillment WHERE order_id = o.id AND delivery_status = 'refused') AS refused) f
	CROSS JOIN LATERAL (
		SELECT EXISTS (SELECT 1 FROM fulfillment_order_line fo JOIN fulfillment_line fl ON fl.fulfillment_order_line_id = fo.id JOIN fulfillment f ON f.id = fl.fulfillment_id
		               WHERE fo.order_line_id = l.id AND f.delivery_status = 'refused') AS refused,
		       (SELECT r.reason FROM fulfillment_order_line fo JOIN return_line r ON r.fulfillment_order_line_id = fo.id JOIN order_return t ON t.id = r.return_id
		        WHERE fo.order_line_id = l.id AND t.status NOT IN ('declined', 'cancelled') AND r.reason <> 'refused' ORDER BY r.quantity DESC, r.id LIMIT 1) AS reason,
		       EXISTS (SELECT 1 FROM fulfillment_order_line fo JOIN return_line r ON r.fulfillment_order_line_id = fo.id JOIN order_return t ON t.id = r.return_id
		               WHERE fo.order_line_id = l.id AND t.status NOT IN ('declined', 'cancelled') AND ` + exchanges + `) AS exchanged) x` + placedFilter

// exchanges is whether a return "t" has something for the customer to get instead of their money.
const exchanges = `EXISTS (SELECT 1 FROM exchange_line WHERE return_id = t.id)`

const returnNumbers = `
	count(DISTINCT o.id) AS orders,
	count(DISTINCT o.id) FILTER (WHERE o.cancelled_at IS NOT NULL) AS cancelled,
	count(DISTINCT o.id) FILTER (WHERE o.cancelled_at IS NULL AND (f.delivered OR f.refused)) AS reached,
	count(DISTINCT o.id) FILTER (WHERE o.cancelled_at IS NULL AND x.refused) AS refused,
	count(DISTINCT o.id) FILTER (WHERE o.cancelled_at IS NULL AND f.delivered) AS delivered,
	count(DISTINCT o.id) FILTER (WHERE o.cancelled_at IS NULL AND f.delivered AND x.reason IS NOT NULL) AS returned,
	count(DISTINCT o.id) FILTER (WHERE o.cancelled_at IS NULL AND f.delivered AND x.reason IS NOT NULL AND x.exchanged) AS exchanged,
	coalesce(sum(s.goods - s.discounts) FILTER (WHERE o.cancelled_at IS NOT NULL), 0)::bigint AS cancelled_goods,
	coalesce(sum(s.returns) FILTER (WHERE o.cancelled_at IS NULL), 0)::bigint AS returned_goods,
	mode() WITHIN GROUP (ORDER BY x.reason) FILTER (WHERE o.cancelled_at IS NULL) AS reason`

var returnSorts = map[string]string{
	"name": rest.ByText("coalesce(name, '')"), "orders": "orders", "cancelled": "cancelled", "refused": "refused", "returned": "returned", "exchanged": "exchanged",
	"cancelledGoods": "cancelled_goods", "returnedGoods": "returned_goods",
}

func registerReturns(api huma.API, pool *pgxpool.Pool) {
	type input struct {
		Choice
		rest.ListQuery
		By         string `query:"by" enum:"day,week,month,product,variant,category,channel,city" default:"product" doc:"What a row is. By time there is one for every step, all on one page."`
		ChannelID  int64  `query:"channelId" minimum:"0"`
		CategoryID int64  `query:"categoryId" minimum:"0" doc:"Only products that are in it now."`
	}
	handleReport(api, pool, "/v1/reports/returns", "Report the orders that were cancelled, refused or returned", func(ctx context.Context, in *input) (ReturnReport, error) {
		p, err := in.now(ctx, pool)
		if err != nil {
			return ReturnReport{}, err
		}
		r := ReturnReport{Days: p.days(), Page: rest.Page[ReturnRow]{Page: in.Page, PageSize: in.PageSize}}
		args := []any{p.first, nextDay(p.last), in.ChannelID, in.CategoryID}
		by, known := groups[in.By]
		if !known {
			by = group{id: startOf("o.created_at", "$5", "$6")}
			args = append(args, in.By, p.zone())
			p.unit = in.By
		}
		if r.Total, err = rest.Row[ReturnNumbers](ctx, pool, `SELECT `+returnNumbers+returnLines, args[:4]...); err != nil {
			return r, err
		}
		rows := `SELECT ` + by.columns() + returnNumbers + returnLines + ` GROUP BY 1`
		if !known {
			found, err := rest.Rows[ReturnRow](ctx, pool, rows, args...)
			if err != nil {
				return r, err
			}
			at := map[string]ReturnRow{}
			for _, row := range found {
				at[row.ID] = row
			}
			steps := []ReturnRow{}
			for _, step := range p.points() {
				row := at[step.starts]
				row.ID, row.From, row.To = step.Date, &step.Date, &step.Until
				steps = append(steps, row)
			}
			r.Page = whole(steps)
			return r, nil
		}

		sort, ok := returnSorts[in.Sort]
		if in.Sort == "" {
			sort, ok = "orders", true
		}
		if !ok {
			return r, rest.Invalid("sort", "Không sắp xếp được theo cột này.")
		}
		dir := " DESC"
		if in.Dir == "asc" {
			dir = " ASC"
		}
		if err := pool.QueryRow(ctx, `SELECT count(DISTINCT coalesce(`+by.id+`, ''))`+placedLines+placedFilter, args...).Scan(&r.Page.Total); err != nil {
			return r, err
		}
		r.PageCount = (r.Page.Total + in.PageSize - 1) / in.PageSize
		r.Items, err = rest.Rows[ReturnRow](ctx, pool, `SELECT * FROM (`+rows+`) t ORDER BY `+sort+dir+` NULLS LAST, id`+dir+` LIMIT $5 OFFSET $6`,
			append(args, in.PageSize, (in.Page-1)*in.PageSize)...)
		return r, err
	}, func(r ReturnReport) int { return len(r.Items) })

	type reasonInput struct {
		Choice
		ChannelID  int64 `query:"channelId" minimum:"0"`
		CategoryID int64 `query:"categoryId" minimum:"0"`
	}
	handleReport(api, pool, "/v1/reports/returns/reasons", "Report why orders were cancelled, refused, returned or exchanged", func(ctx context.Context, in *reasonInput) (ReasonReport, error) {
		p, err := in.now(ctx, pool)
		if err != nil {
			return ReasonReport{}, err
		}
		rows, err := rest.Rows[Reason](ctx, pool, `
			SELECT kind, reason, count(DISTINCT order_id) AS orders, sum(quantity)::bigint AS quantity, (sum(sum(quantity)) OVER (PARTITION BY kind))::bigint AS of FROM (
				SELECT 'cancelled' AS kind, coalesce(o.cancel_reason, 'other') AS reason, o.id AS order_id, l.quantity`+placedLines+placedFilter+` AND o.cancelled_at IS NOT NULL
				UNION ALL
				SELECT CASE WHEN r.reason = 'refused' THEN 'refused' WHEN `+exchanges+` THEN 'exchanged' ELSE 'returned' END, r.reason, o.id, r.quantity`+placedLines+`
				JOIN fulfillment_order_line fo ON fo.order_line_id = l.id JOIN return_line r ON r.fulfillment_order_line_id = fo.id
				JOIN order_return t ON t.id = r.return_id AND t.status NOT IN ('declined', 'cancelled')`+placedFilter+` AND o.cancelled_at IS NULL) t
			GROUP BY 1, 2 ORDER BY kind, quantity DESC, reason`, p.first, nextDay(p.last), in.ChannelID, in.CategoryID)
		return ReasonReport{p.days(), whole(rows)}, err
	}, func(r ReasonReport) int { return len(r.Items) })
}
