package dashboard

import (
	"context"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// SalesNumbers are the columns of the sales report. They follow the overview:
// what came back counts on the day of its order, cancelled orders don't count,
// and nothing includes tax or shipping.
type SalesNumbers struct {
	Orders        int64  `json:"orders"`
	Quantity      int64  `json:"quantity" doc:"Units ordered."`
	Returned      int64  `json:"returned" doc:"Units that came back or were taken off an order."`
	Goods         int64  `json:"goods" doc:"Products at their price."`
	Discounts     int64  `json:"discounts"`
	Returns       int64  `json:"returns" doc:"The price of the units in returned, after discounts."`
	Sales         int64  `json:"sales" doc:"goods - discounts - returns"`
	PreviousSales int64  `json:"previousSales" doc:"Of the period it's compared with, up to the same time of day."`
	Cost          *int64 `json:"cost" doc:"Of the orders whose costs are all known. Null for people who may not see costs."`
	Profit        *int64 `json:"profit" doc:"What those same orders brought in above cost."`
	UnknownCost   *int64 `json:"unknownCost" doc:"Orders left out of cost and profit."`
}

// Subject is one product, day, province... Its ids are null when there is none
// to open, such as for a product that was deleted since.
type Subject struct {
	ID         string  `json:"id" doc:"Unique in the report."`
	Name       *string `json:"name" doc:"Null for orders without a channel or a place to deliver to, products without a category..."`
	Variant    *string `json:"variant"`
	SKU        *string `json:"sku"`
	From       *string `json:"from" db:"-" format:"date" doc:"The first day, in a report by time."`
	To         *string `json:"to" db:"-" format:"date" doc:"The last day."`
	ProductID  *int64  `json:"productId"`
	VariantID  *int64  `json:"variantId"`
	CategoryID *int64  `json:"categoryId"`
	ChannelID  *int64  `json:"channelId"`
	CustomerID *int64  `json:"customerId"`
	StaffID    *int64  `json:"staffId"`
}

// SalesRow is what was sold of a subject.
type SalesRow struct {
	Subject
	SalesNumbers
}

// SalesReport is a page of rows, with the numbers of all of them together.
type SalesReport struct {
	Days
	PreviousDays
	Total SalesNumbers `json:"totals"`
	rest.Page[SalesRow]
}

// salesInput chooses what the report is about.
type salesInput struct {
	Choice
	By         string `query:"by" enum:"day,week,month,product,variant,category,channel,city,customer,staff" default:"product" doc:"What a row is. By time there is one for every step, all on one page."`
	ChannelID  int64  `query:"channelId" minimum:"0"`
	CategoryID int64  `query:"categoryId" minimum:"0" doc:"Only products that are in it now."`
	Sort       string `query:"sort" enum:"name,orders,quantity,returned,goods,discounts,returns,sales,previousSales,cost,profit,margin" default:"sales"`
	Dir        string `query:"dir" enum:"asc,desc" default:"desc"`
	Page       int    `query:"page" minimum:"1" maximum:"1000000" default:"1"`
	PageSize   int    `query:"pageSize" minimum:"1" maximum:"100" default:"25"`
}

// Everything asks for all rows at once, up to limit.
func (in *salesInput) Everything(limit int) { in.Page, in.PageSize = 1, limit }

func (in *salesInput) byTime() bool { return in.By == "day" || in.By == "week" || in.By == "month" }

// group says what makes a row, from the order "o", its line "l" and the product
// "p" as it is now. id is null for the row of whatever has none.
type group struct{ id, name, variant, sku, productID, variantID, categoryID, channelID, customerID, staffID string }

var groups = map[string]group{
	"product": {id: `coalesce(l.product_id::text, 'title ' || l.title)`, name: `coalesce(max(p.title), max(l.title))`, productID: `max(l.product_id)`},
	"variant": {
		id: `coalesce(l.variant_id::text, concat_ws(' ', 'title', l.title, l.variant_title))`, name: `coalesce(max(p.title), max(l.title))`,
		variant: `max(l.variant_title)`, sku: `max(l.sku)`, productID: `max(l.product_id)`, variantID: `max(l.variant_id)`,
	},
	"category": {id: `p.category_id::text`, name: `(SELECT name FROM category WHERE id = max(p.category_id))`, categoryID: `max(p.category_id)`},
	"channel":  {id: `o.channel_id::text`, name: `(SELECT name FROM channel WHERE id = max(o.channel_id))`, channelID: `max(o.channel_id)`},
	// Who made the order in the panel. The row without one is what customers ordered themselves.
	"staff": {id: `o.staff_id::text`, name: `coalesce((SELECT name FROM users WHERE id = max(o.staff_id)), max(o.staff_name))`, staffID: `max(o.staff_id)`},
	// People write the same place in several ways; the most common one is shown.
	"city": {id: `nullif(city_key(address_place(o.shipping_address)), '')`, name: `nullif(mode() WITHIN GROUP (ORDER BY address_place(o.shipping_address)), '')`},
	"customer": {
		id: `o.customer_id::text`, customerID: `max(o.customer_id)`,
		name: `(SELECT coalesce(nullif(` + address.FullNameSQL("c.last_name", "c.first_name") + `, ''), c.email, c.phone) FROM customer c WHERE c.id = max(o.customer_id))`,
	},
}

// byTime needs the unit, the time zone and the days between the periods as well.
var byTime = group{id: `to_char(date_trunc($9, o.created_at AT TIME ZONE $10 + CASE WHEN before THEN make_interval(days => $11::int) ELSE interval '0' END), 'YYYY-MM-DD HH24')`}

// columns are those of Subject.
func (g group) columns() string {
	list := `coalesce(` + g.id + `, '') AS id`
	for _, c := range []struct{ name, kind, value string }{
		{"name", "text", g.name}, {"variant", "text", g.variant}, {"sku", "text", g.sku}, {"product_id", "bigint", g.productID}, {"variant_id", "bigint", g.variantID},
		{"category_id", "bigint", g.categoryID}, {"channel_id", "bigint", g.channelID}, {"customer_id", "bigint", g.customerID}, {"staff_id", "bigint", g.staffID},
	} {
		if c.value == "" {
			c.value = "NULL"
		}
		list += ", (" + c.value + ")::" + c.kind + " AS " + c.name
	}
	return list + ","
}

// salesNumbers are the columns of SalesNumbers, from the lines in sold.
const salesNumbers = `
	count(DISTINCT o.id) FILTER (WHERE NOT before) AS orders,
	coalesce(sum(l.quantity) FILTER (WHERE NOT before), 0)::bigint AS quantity,
	coalesce(sum(s.returned) FILTER (WHERE NOT before), 0)::bigint AS returned,
	coalesce(sum(s.goods) FILTER (WHERE NOT before), 0)::bigint AS goods,
	coalesce(sum(s.discounts) FILTER (WHERE NOT before), 0)::bigint AS discounts,
	coalesce(sum(s.returns) FILTER (WHERE NOT before), 0)::bigint AS returns,
	coalesce(sum(s.sales) FILTER (WHERE NOT before), 0)::bigint AS sales,
	coalesce(sum(s.sales) FILTER (WHERE before), 0)::bigint AS previous_sales,
	CASE WHEN $8 THEN coalesce(sum(s.cost) FILTER (WHERE NOT before AND NOT s.unknown), 0)::bigint END AS cost,
	CASE WHEN $8 THEN coalesce(sum(s.sales - s.cost) FILTER (WHERE NOT before AND NOT s.unknown), 0)::bigint END AS profit,
	CASE WHEN $8 THEN count(DISTINCT o.id) FILTER (WHERE NOT before AND s.unknown) END AS unknown_cost`

// sold is the order_line_sales of each line in the report. OFFSET 0 and o.id keep
// Postgres from working them out for all orders of the shop, which it does when
// the view is joined. A cost is unknown when that of its order is in order_profit.
// A day can be in both periods: 366 days have their first one in the year before too.
const sold = `sold AS MATERIALIZED (
	SELECT l.id, o.before AS previous, s.goods::bigint AS goods, s.discounts::bigint AS discounts, s.returns::bigint AS returns, s.returned,
	       (s.goods - s.discounts - s.returns)::bigint AS sales, coalesce(l.unit_cost, 0) * (l.quantity - s.restocked) AS cost,
	       bool_or(l.unit_cost IS NULL AND l.quantity > s.restocked) OVER (PARTITION BY o.id) AS unknown
	FROM ` + orders + ` JOIN order_line l ON l.order_id = o.id
	CROSS JOIN LATERAL (SELECT * FROM order_line_sales WHERE order_line_id = l.id AND order_id = o.id OFFSET 0) s
	WHERE counted)`

// places has the city_key of each way to write a city. It's slow, so not for every line.
const places = `, place AS MATERIALIZED (
	SELECT city, city_key(city) AS key FROM (SELECT DISTINCT address_place(o.shipping_address) AS city FROM ` + orders + `) c)`

// salesRow is a row of the report, or all of them together.
type salesRow struct {
	Together bool
	SalesRow
}

// salesBy selects the rows of a report and the one of all together.
func salesBy(by group) string {
	with, place := sold, ""
	if by == groups["city"] {
		by.id = `nullif(c.key, '')`
		with += places
		place = ` LEFT JOIN place c ON c.city = address_place(o.shipping_address)`
	}
	return `WITH ` + with + ` SELECT GROUPING(` + by.id + `) = 1 AS together, ` + by.columns() + salesNumbers + `
		FROM ` + orders + ` JOIN order_line l ON l.order_id = o.id JOIN sold s ON s.id = l.id AND s.previous = o.before LEFT JOIN product p ON p.id = l.product_id` + place + `
		WHERE $7::bigint = 0 OR p.category_id = $7
		GROUP BY GROUPING SETS ((), (` + by.id + `))`
}

var salesSorts = map[string]string{
	"name": rest.ByText("coalesce(name, '')"), "orders": "orders", "quantity": "quantity", "returned": "returned", "goods": "goods", "discounts": "discounts",
	"returns": "returns", "sales": "sales", "previousSales": "previous_sales", "cost": "cost", "profit": "profit",
	"margin": "profit::numeric / nullif(profit + cost, 0)",
}

func registerSales(api huma.API, pool *pgxpool.Pool) {
	handleReport(api, pool, "/v1/reports/sales", "Report the sales by product, day, province...", func(ctx context.Context, in *salesInput) (SalesReport, error) {
		if in.By == "customer" && !auth.Can(ctx, auth.CustomersView) {
			return SalesReport{}, rest.Forbidden(msg.RoleCantSeeCustomers())
		}
		p, err := in.now(ctx, pool)
		if err != nil {
			return SalesReport{}, err
		}
		return readSales(ctx, pool, p, in)
	}, func(r SalesReport) int { return len(r.Items) })
}

func readSales(ctx context.Context, db rest.DB, p period, in *salesInput) (SalesReport, error) {
	r := SalesReport{Days: p.days(), PreviousDays: p.previousDays(), Page: rest.Page[SalesRow]{Page: in.Page, PageSize: in.PageSize}}
	costs := auth.Can(ctx, auth.CostsView)
	if !costs && (in.Sort == "cost" || in.Sort == "profit" || in.Sort == "margin") {
		return r, rest.Forbidden(msg.RoleCantSeeCosts())
	}
	args := []any{p.first, nextDay(p.last), p.previousFirst, nextDay(p.previousLast), p.previousUntil, in.ChannelID, in.CategoryID, costs}
	if in.byTime() {
		rows, total, err := salesByTime(ctx, db, p, in.By, costs, args)
		r.Total, r.Page = total, whole(rows)
		return r, err
	}

	dir := " DESC"
	if in.Dir == "asc" {
		dir = " ASC"
	}
	// The first row is all of them together, also when the page has no others.
	found, err := rest.Rows[struct {
		Position, Rows int
		salesRow
	}](ctx, db, `SELECT * FROM (
			SELECT *, count(*) OVER () - 1 AS rows, row_number() OVER (ORDER BY together DESC, `+salesSorts[in.Sort]+dir+` NULLS LAST, id`+dir+`) - 1 AS position
			FROM (`+salesBy(groups[in.By])+`) t) t
		WHERE position = 0 OR position > $10 AND position <= $10::bigint + $9 ORDER BY position`, append(args, in.PageSize, (in.Page-1)*in.PageSize)...)
	if err != nil {
		return r, err
	}
	r.Total = found[0].SalesNumbers
	r.Page.Total = found[0].Rows
	r.PageCount = (r.Page.Total + in.PageSize - 1) / in.PageSize
	r.Items = []SalesRow{}
	for _, row := range found[1:] {
		if in.By == "customer" && row.Name != nil {
			customer.HideName(ctx, row.Name)
		}
		r.Items = append(r.Items, row.SalesRow)
	}
	return r, nil
}

// salesByTime has a row for every step of the period, also those that sold
// nothing. The orders of the period before count on the day that they stand for.
func salesByTime(ctx context.Context, db rest.DB, p period, unit string, costs bool, args []any) ([]SalesRow, SalesNumbers, error) {
	p.unit = unit
	var total SalesNumbers
	found, err := rest.Rows[salesRow](ctx, db, salesBy(byTime), append(args, unit, p.zone(), p.daysBetween())...)
	if err != nil {
		return nil, total, err
	}
	at := map[string]SalesRow{}
	for _, row := range found {
		if row.Together {
			total = row.SalesNumbers
		} else {
			at[row.ID] = row.SalesRow
		}
	}
	rows := []SalesRow{}
	for _, step := range p.points() {
		row, ok := at[step.starts]
		if !ok && costs {
			row.Cost, row.Profit, row.UnknownCost = new(int64), new(int64), new(int64)
		}
		row.ID, row.From, row.To = step.Date, &step.Date, &step.Until
		rows = append(rows, row)
	}
	return rows, total, nil
}
