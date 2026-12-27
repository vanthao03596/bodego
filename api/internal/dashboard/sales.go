package dashboard

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/activity"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/customer"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// maxExported is how many rows a file can have, as for the lists.
const maxExported = 10_000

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

// SalesRow is one product, day, province... Its ids are null when there is none
// to open, such as for a product that was deleted since.
type SalesRow struct {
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
	SalesNumbers
}

// SalesReport is a page of rows, with the numbers of all of them together.
type SalesReport struct {
	From         string       `json:"from" format:"date"`
	To           string       `json:"to" format:"date"`
	PreviousFrom string       `json:"previousFrom" format:"date"`
	PreviousTo   string       `json:"previousTo" format:"date"`
	Total        SalesNumbers `json:"totals"`
	rest.Page[SalesRow]
}

// salesInput chooses what the report is about.
type salesInput struct {
	Choice
	By         string `query:"by" enum:"day,week,month,product,variant,category,channel,city,customer" default:"product" doc:"What a row is. By time there is one for every step, all on one page."`
	ChannelID  int64  `query:"channelId" minimum:"0"`
	CategoryID int64  `query:"categoryId" minimum:"0" doc:"Only products that are in it now."`
	Sort       string `query:"sort" enum:"name,orders,quantity,returned,goods,discounts,returns,sales,previousSales,cost,profit,margin" default:"sales"`
	Dir        string `query:"dir" enum:"asc,desc" default:"desc"`
	Page       int    `query:"page" minimum:"1" maximum:"1000000" default:"1"`
	PageSize   int    `query:"pageSize" minimum:"1" maximum:"100" default:"25"`
}

func (in *salesInput) byTime() bool { return in.By == "day" || in.By == "week" || in.By == "month" }

// group says what makes a row, from the order "o", its line "l" and the product
// "p" as it is now. id is null for the row of whatever has none.
type group struct{ id, name, variant, sku, productID, variantID, categoryID, channelID, customerID string }

var groups = map[string]group{
	"product": {id: `coalesce(l.product_id::text, 'title ' || l.title)`, name: `coalesce(max(p.title), max(l.title))`, productID: `max(l.product_id)`},
	"variant": {
		id: `coalesce(l.variant_id::text, concat_ws(' ', 'title', l.title, l.variant_title))`, name: `coalesce(max(p.title), max(l.title))`,
		variant: `max(l.variant_title)`, sku: `max(l.sku)`, productID: `max(l.product_id)`, variantID: `max(l.variant_id)`,
	},
	"category": {id: `p.category_id::text`, name: `(SELECT name FROM category WHERE id = max(p.category_id))`, categoryID: `max(p.category_id)`},
	"channel":  {id: `o.channel_id::text`, name: `(SELECT name FROM channel WHERE id = max(o.channel_id))`, channelID: `max(o.channel_id)`},
	// People write the same place in several ways; the most common one is shown.
	"city": {id: `nullif(city_key(o.shipping_address->>'city'), '')`, name: `nullif(mode() WITHIN GROUP (ORDER BY o.shipping_address->>'city'), '')`},
	"customer": {
		id: `o.customer_id::text`, customerID: `max(o.customer_id)`,
		name: `(SELECT coalesce(nullif(concat_ws(' ', c.last_name, c.first_name), ''), c.email, c.phone) FROM customer c WHERE c.id = max(o.customer_id))`,
	},
}

// byTime needs the unit, the time zone and the days between the periods as well.
var byTime = group{id: `to_char(date_trunc($9, o.created_at AT TIME ZONE $10 + CASE WHEN before THEN make_interval(days => $11::int) ELSE interval '0' END), 'YYYY-MM-DD HH24')`}

// columns are those of SalesRow before its numbers.
func (g group) columns() string {
	list := `coalesce(` + g.id + `, '') AS id`
	for _, c := range []struct{ name, kind, value string }{
		{"name", "text", g.name}, {"variant", "text", g.variant}, {"sku", "text", g.sku}, {"product_id", "bigint", g.productID}, {"variant_id", "bigint", g.variantID},
		{"category_id", "bigint", g.categoryID}, {"channel_id", "bigint", g.channelID}, {"customer_id", "bigint", g.customerID},
	} {
		if c.value == "" {
			c.value = "NULL"
		}
		list += ", (" + c.value + ")::" + c.kind + " AS " + c.name
	}
	return list + ","
}

// salesNumbers are the columns of SalesNumbers. s is the line's order_line_sales
// and c the cost of its order: null if one of its products has none.
const salesNumbers = `
	count(DISTINCT o.id) FILTER (WHERE NOT before) AS orders,
	coalesce(sum(l.quantity) FILTER (WHERE NOT before), 0)::bigint AS quantity,
	coalesce(sum(s.returned) FILTER (WHERE NOT before), 0)::bigint AS returned,
	coalesce(sum(s.goods) FILTER (WHERE NOT before), 0)::bigint AS goods,
	coalesce(sum(s.discounts) FILTER (WHERE NOT before), 0)::bigint AS discounts,
	coalesce(sum(s.returns) FILTER (WHERE NOT before), 0)::bigint AS returns,
	coalesce(sum(s.goods - s.discounts - s.returns) FILTER (WHERE NOT before), 0)::bigint AS sales,
	coalesce(sum(s.goods - s.discounts - s.returns) FILTER (WHERE before), 0)::bigint AS previous_sales,
	CASE WHEN $8 THEN coalesce(sum(x.cost) FILTER (WHERE NOT before AND c.cost IS NOT NULL), 0)::bigint END AS cost,
	CASE WHEN $8 THEN coalesce(sum(s.goods - s.discounts - s.returns - x.cost) FILTER (WHERE NOT before AND c.cost IS NOT NULL), 0)::bigint END AS profit,
	CASE WHEN $8 THEN count(DISTINCT o.id) FILTER (WHERE NOT before AND c.cost IS NULL) END AS unknown_cost`

const salesLines = `
	FROM ` + orders + ` JOIN order_profit c ON c.order_id = o.id
	JOIN order_line l ON l.order_id = o.id JOIN order_line_sales s ON s.order_line_id = l.id
	LEFT JOIN product p ON p.id = l.product_id
	CROSS JOIN LATERAL (SELECT coalesce(l.unit_cost, 0) * (l.quantity - s.restocked) AS cost) x
	WHERE counted AND ($7::bigint = 0 OR p.category_id = $7)`

var salesSorts = map[string]string{
	"name": rest.ByText("coalesce(name, '')"), "orders": "orders", "quantity": "quantity", "returned": "returned", "goods": "goods", "discounts": "discounts",
	"returns": "returns", "sales": "sales", "previousSales": "previous_sales", "cost": "cost", "profit": "profit",
	"margin": "profit::numeric / nullif(profit + cost, 0)",
}

func registerSales(api huma.API, pool *pgxpool.Pool, zone *time.Location) {
	find := func(ctx context.Context, in *salesInput) (*rest.Output[SalesReport], error) {
		if in.By == "customer" && !auth.Can(ctx, auth.CustomersView) {
			return nil, huma.Error403Forbidden("Vai trò của bạn không được xem khách hàng.")
		}
		p, err := in.period(time.Now().In(zone))
		if err != nil {
			return nil, err
		}
		return rest.Reply(readSales(ctx, pool, p, in))
	}
	const path = "/v1/reports/sales"
	rest.Handle(api, http.MethodGet, path, "Report the sales by product, day, province...", find, auth.Needs(auth.ReportsView))
	rest.Handle(api, http.MethodGet, path+"/export", "Report the sales, all rows at once for a file", func(ctx context.Context, in *salesInput) (*rest.Output[SalesReport], error) {
		if !auth.Can(ctx, auth.Export) {
			return nil, huma.Error403Forbidden("Vai trò của bạn không được xuất file.")
		}
		in.Page, in.PageSize = 1, maxExported
		out, err := find(ctx, in)
		if err != nil {
			return nil, err
		}
		return out, activity.Log(ctx, pool, activity.Entry{Action: "export", Subject: "reports", Details: activity.Details{Rows: len(out.Body.Items)}})
	}, auth.Needs(auth.ReportsView))
}

func readSales(ctx context.Context, db rest.DB, p period, in *salesInput) (SalesReport, error) {
	r := SalesReport{
		From: p.first.Format(time.DateOnly), To: p.last.Format(time.DateOnly),
		PreviousFrom: p.previousFirst.Format(time.DateOnly), PreviousTo: p.previousLast.Format(time.DateOnly),
		Page: rest.Page[SalesRow]{Page: in.Page, PageSize: in.PageSize},
	}
	costs := auth.Can(ctx, auth.CostsView)
	if !costs && (in.Sort == "cost" || in.Sort == "profit" || in.Sort == "margin") {
		return r, huma.Error403Forbidden("Vai trò của bạn không được xem giá vốn.")
	}
	args := []any{p.first, nextDay(p.last), p.previousFirst, nextDay(p.previousLast), p.previousUntil, in.ChannelID, in.CategoryID, costs}
	var err error
	if in.byTime() {
		if r.Total, err = rest.Row[SalesNumbers](ctx, db, `SELECT `+salesNumbers+salesLines, args...); err != nil {
			return r, err
		}
		r.Items, err = salesByTime(ctx, db, p, in.By, costs, args)
		r.Page.Page, r.Page.Total, r.PageCount = 1, len(r.Items), 1
		r.PageSize = len(r.Items)
		return r, err
	}

	by := groups[in.By]
	totals, err := rest.Row[struct {
		SalesNumbers
		Rows int64
	}](ctx, db, `SELECT `+salesNumbers+`, count(DISTINCT coalesce(`+by.id+`, '')) AS rows`+salesLines, args...)
	if err != nil {
		return r, err
	}
	r.Total = totals.SalesNumbers
	r.Page.Total = int(totals.Rows)
	r.PageCount = (r.Page.Total + in.PageSize - 1) / in.PageSize
	dir := " DESC"
	if in.Dir == "asc" {
		dir = " ASC"
	}
	r.Items, err = rest.Rows[SalesRow](ctx, db, `SELECT * FROM (SELECT `+by.columns()+salesNumbers+salesLines+` GROUP BY 1) t
		ORDER BY `+salesSorts[in.Sort]+dir+` NULLS LAST, id`+dir+` LIMIT $9 OFFSET $10`, append(args, in.PageSize, (in.Page-1)*in.PageSize)...)
	if in.By == "customer" {
		for i := range r.Items {
			if r.Items[i].Name != nil {
				customer.HideName(ctx, r.Items[i].Name)
			}
		}
	}
	return r, err
}

// salesByTime has a row for every step of the period, also those that sold
// nothing. The orders of the period before count on the day that they stand for.
func salesByTime(ctx context.Context, db rest.DB, p period, unit string, costs bool, args []any) ([]SalesRow, error) {
	p.unit = unit
	found, err := rest.Rows[SalesRow](ctx, db, `
		SELECT `+byTime.columns()+salesNumbers+salesLines+` GROUP BY 1`, append(args, unit, p.first.Location().String(), p.daysBetween())...)
	if err != nil {
		return nil, err
	}
	at := map[string]SalesRow{}
	for _, row := range found {
		at[row.ID] = row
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
	return rows, nil
}
