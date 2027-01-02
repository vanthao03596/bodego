package dashboard

import (
	"context"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// TaxNumbers are what goes into the books. Sales count on the day that the goods
// leave for the customer, paid or not, and what comes back on the day it does, so
// that a month that is over doesn't change anymore.
type TaxNumbers struct {
	Goods       int64 `json:"goods" doc:"Products after discounts, without VAT."`
	Shipping    int64 `json:"shipping" doc:"After discounts, without VAT. Counts with the first parcel of an order."`
	Returns     int64 `json:"returns" doc:"Products that came back, without VAT."`
	Revenue     int64 `json:"revenue" doc:"goods + shipping - returns"`
	Tax         int64 `json:"tax" doc:"VAT, without that of returns."`
	Adjustments int64 `json:"adjustments" doc:"Given back on top of the products. Below zero: fees the shop kept. Nobody worked out the VAT in it."`
	Total       int64 `json:"total" doc:"revenue + tax - adjustments: what customers owe for it."`
}

// TaxRow is a day or a month.
type TaxRow struct {
	ID        string `json:"id"`
	From      string `json:"from" format:"date"`
	To        string `json:"to" format:"date"`
	Documents int64  `json:"documents"`
	TaxNumbers
}

// TaxReport has all of its rows on one page.
type TaxReport struct {
	Days
	Documents int64      `json:"documents"`
	Total     TaxNumbers `json:"totals"`
	rest.Page[TaxRow]
}

// Document is one thing that changes the revenue.
type Document struct {
	ID      string    `json:"id"`
	At      time.Time `json:"-"`
	Date    string    `json:"date" format:"date" doc:"In the shop's time zone."`
	Kind    string    `json:"kind" enum:"shipment,return,adjustment"`
	Number  string    `json:"number" doc:"Of the parcel, the return or the order."`
	OrderID int64     `json:"orderId"`
	TaxNumbers
}

// DocumentList is a page of documents, oldest first as in a book.
type DocumentList struct {
	Days
	Total TaxNumbers `json:"totals" doc:"Of all pages together."`
	rest.Page[Document]
}

// documents are those of @first until @until. A line's discount and VAT are
// spread over its units like add_refund_line does it.
const documents = `
	SELECT *, goods + shipping - returns AS revenue, goods + shipping - returns + tax - adjustments AS total FROM (
	  SELECT 'f' || f.id AS id, f.created_at AS at, 'shipment' AS kind, f.name AS number, f.order_id,
	         (g.amount - CASE WHEN o.tax_included THEN g.tax ELSE 0 END)::bigint AS goods, (s.amount - s.tax)::bigint AS shipping, 0::bigint AS returns,
	         (g.tax + s.tax)::bigint AS tax, 0::bigint AS adjustments
	  FROM fulfillment f JOIN orders o ON o.id = f.order_id
	  CROSS JOIN LATERAL (
	    SELECT coalesce(sum(l.unit_price * x.quantity - round(d.amount * (b.done + x.quantity) / l.quantity) + round(d.amount * b.done / l.quantity)), 0) AS amount,
	           coalesce(sum(round(t.amount * (b.done + x.quantity) / l.quantity) - round(t.amount * b.done / l.quantity)), 0) AS tax
	    FROM fulfillment_line x JOIN fulfillment_order_line w ON w.id = x.fulfillment_order_line_id JOIN order_line l ON l.id = w.order_line_id
	    CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::numeric AS amount FROM discount_allocation WHERE order_line_id = l.id) d
	    CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::numeric AS amount FROM tax_line WHERE order_line_id = l.id) t
	    CROSS JOIN LATERAL (SELECT coalesce(sum(e.quantity), 0) AS done FROM fulfillment_line e JOIN fulfillment_order_line v ON v.id = e.fulfillment_order_line_id
	                        WHERE v.order_line_id = l.id AND (e.fulfillment_id, e.fulfillment_order_line_id) < (x.fulfillment_id, x.fulfillment_order_line_id)) b
	    WHERE x.fulfillment_id = f.id) g
	  CROSS JOIN LATERAL (
	    SELECT coalesce(sum(h.price - (SELECT coalesce(sum(amount), 0) FROM discount_allocation WHERE shipping_line_id = h.id)), 0) AS amount, coalesce(sum(h.tax), 0) AS tax
	    FROM order_shipping_line h WHERE h.order_id = o.id AND NOT EXISTS (SELECT 1 FROM fulfillment e WHERE e.order_id = o.id AND e.id < f.id AND e.delivery_status <> 'cancelled')) s
	  WHERE f.delivery_status <> 'cancelled' AND f.created_at >= @first AND f.created_at < @until AND (@channel = 0 OR o.channel_id = @channel)
	  UNION ALL
	  SELECT 'r' || r.id, r.created_at, 'return', n.name, r.order_id, 0, 0, l.amount - l.tax, -l.tax, r.adjustment
	  FROM refund r JOIN order_return n ON n.id = r.return_id JOIN orders o ON o.id = r.order_id
	  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::bigint AS amount, coalesce(sum(tax), 0)::bigint AS tax FROM refund_line WHERE refund_id = r.id) l
	  WHERE r.created_at >= @first AND r.created_at < @until AND (@channel = 0 OR o.channel_id = @channel)
	  UNION ALL
	  -- Before anything has left there is no revenue to change yet, so it counts with the first parcel.
	  SELECT 'r' || r.id, greatest(r.created_at, e.at), 'adjustment', o.number, r.order_id, 0, 0, 0, 0, r.adjustment
	  FROM refund r JOIN orders o ON o.id = r.order_id
	  CROSS JOIN LATERAL (SELECT min(created_at) AS at FROM fulfillment WHERE order_id = o.id AND delivery_status <> 'cancelled') e
	  WHERE r.return_id IS NULL AND r.adjustment <> 0 AND greatest(r.created_at, e.at) >= @first AND greatest(r.created_at, e.at) < @until AND e.at IS NOT NULL
	    AND (@channel = 0 OR o.channel_id = @channel)) d`

const taxNumbers = `coalesce(sum(goods), 0)::bigint AS goods, coalesce(sum(shipping), 0)::bigint AS shipping, coalesce(sum(returns), 0)::bigint AS returns,
	coalesce(sum(revenue), 0)::bigint AS revenue, coalesce(sum(tax), 0)::bigint AS tax, coalesce(sum(adjustments), 0)::bigint AS adjustments,
	coalesce(sum(total), 0)::bigint AS total`

func registerTax(api huma.API, pool *pgxpool.Pool) {
	type input struct {
		Choice
		By        string `query:"by" enum:"month,day" default:"month"`
		ChannelID int64  `query:"channelId" minimum:"0"`
	}
	handleReport(api, pool, "/v1/reports/tax", "Report the revenue and VAT", func(ctx context.Context, in *input) (TaxReport, error) {
		p, err := in.now(ctx, pool)
		if err != nil {
			return TaxReport{}, err
		}
		return readTax(ctx, pool, p, in.By, in.ChannelID)
	}, func(r TaxReport) int { return len(r.Items) })

	type listInput struct {
		Choice
		rest.ListQuery
		ChannelID int64 `query:"channelId" minimum:"0"`
	}
	handleReport(api, pool, "/v1/reports/tax/entries", "List the parcels and returns behind the revenue", func(ctx context.Context, in *listInput) (DocumentList, error) {
		p, err := in.now(ctx, pool)
		if err != nil {
			return DocumentList{}, err
		}
		out := DocumentList{Days: p.days()}
		args := pgx.NamedArgs{"first": p.first, "until": nextDay(p.last), "channel": in.ChannelID, "timezone": p.zone()}
		if out.Total, err = rest.Row[TaxNumbers](ctx, pool, `SELECT `+taxNumbers+` FROM (`+documents+`) d`, args); err != nil {
			return out, err
		}
		out.Page, err = rest.Find[Document](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT *, to_char(at AT TIME ZONE @timezone, 'YYYY-MM-DD') AS date FROM (` + documents + `) d`, Args: args, Sorts: map[string]string{"": "at", "at": "at", "revenue": "revenue", "tax": "tax", "total": "total"},
		})
		return out, err
	}, func(l DocumentList) int { return len(l.Items) })
}

func readTax(ctx context.Context, db rest.DB, p period, by string, channel int64) (TaxReport, error) {
	r := TaxReport{Days: p.days()}
	type sum struct {
		Starts    string
		Documents int64
		TaxNumbers
	}
	sums, err := rest.Rows[sum](ctx, db, `SELECT `+startOf("at", "@unit", "@timezone")+` AS starts, count(*) AS documents, `+taxNumbers+` FROM (`+documents+`) d GROUP BY 1`,
		pgx.NamedArgs{"first": p.first, "until": nextDay(p.last), "channel": channel, "unit": by, "timezone": p.zone()})
	if err != nil {
		return r, err
	}
	at := map[string]sum{}
	for _, one := range sums {
		at[one.Starts] = one
		r.Documents += one.Documents
		r.Total.Goods += one.Goods
		r.Total.Shipping += one.Shipping
		r.Total.Returns += one.Returns
		r.Total.Revenue += one.Revenue
		r.Total.Tax += one.Tax
		r.Total.Adjustments += one.Adjustments
		r.Total.Total += one.Total
	}
	p.unit = by
	rows := []TaxRow{}
	for _, step := range p.points() {
		one := at[step.starts]
		rows = append(rows, TaxRow{ID: step.Date, From: step.Date, To: step.Until, Documents: one.Documents, TaxNumbers: one.TaxNumbers})
	}
	r.Page = whole(rows)
	return r, nil
}
