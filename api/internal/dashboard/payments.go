package dashboard

import (
	"cmp"
	"context"
	"slices"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// PaymentNumbers are money that came in and went out, on the day it did.
type PaymentNumbers struct {
	Payments    int64            `json:"payments" doc:"How many times, refunds included."`
	Collected   int64            `json:"collected"`
	Refunded    int64            `json:"refunded"`
	Net         int64            `json:"net" doc:"collected - refunded"`
	PreviousNet int64            `json:"previousNet" doc:"Of the period it's compared with, up to the same time of day."`
	Gateways    map[string]int64 `json:"gateways" doc:"net, by the way of paying."`
}

func (n *PaymentNumbers) add(m paymentSum) {
	if m.Before {
		n.PreviousNet += m.Collected - m.Refunded
		return
	}
	n.Payments += m.Payments
	n.Collected += m.Collected
	n.Refunded += m.Refunded
	n.Net += m.Collected - m.Refunded
	n.Gateways[m.Gateway] += m.Collected - m.Refunded
}

type paymentSum struct {
	Before                        bool
	Starts, Gateway               string
	Payments, Collected, Refunded int64
}

// PaymentRow is a step of time or a way of paying.
type PaymentRow struct {
	ID      string  `json:"id" doc:"Unique in the report."`
	From    *string `json:"from" format:"date" doc:"The first day, in a report by time."`
	To      *string `json:"to" format:"date" doc:"The last day."`
	Gateway *string `json:"gateway"`
	PaymentNumbers
}

// PaymentReport has all of its rows on one page.
type PaymentReport struct {
	Days
	PreviousDays
	Total PaymentNumbers `json:"totals"`
	rest.Page[PaymentRow]
}

// Payment is one time that money moved.
type Payment struct {
	ID        int64     `json:"id"`
	At        time.Time `json:"at"`
	OrderID   int64     `json:"orderId"`
	Number    string    `json:"number" doc:"Of the order."`
	Gateway   string    `json:"gateway"`
	Reference *string   `json:"reference" doc:"The gateway's own number."`
	Amount    int64     `json:"amount" doc:"Below zero for a refund."`
}

// PaymentList is a page of payments, newest first.
type PaymentList struct {
	Days
	Amount int64 `json:"amount" doc:"Of all pages together."`
	rest.Page[Payment]
}

const moved = `t.status = 'success' AND t.kind IN ('sale', 'capture', 'refund')`

func registerPayments(api huma.API, pool *pgxpool.Pool, zone *time.Location) {
	type input struct {
		Choice
		By        string `query:"by" enum:"day,week,month,gateway" default:"day" doc:"What a row is. By time there is one for every step."`
		ChannelID int64  `query:"channelId" minimum:"0"`
		Gateway   string `query:"gateway" maxLength:"40"`
	}
	handleReport(api, pool, "/v1/reports/payments", "Report the money that came in", func(ctx context.Context, in *input) (PaymentReport, error) {
		p, err := in.period(time.Now().In(zone))
		if err != nil {
			return PaymentReport{}, err
		}
		return readPayments(ctx, pool, p, in.By, in.ChannelID, in.Gateway)
	}, func(r PaymentReport) int { return len(r.Items) })

	type listInput struct {
		Choice
		rest.ListQuery
		ChannelID int64  `query:"channelId" minimum:"0"`
		Gateway   string `query:"gateway" maxLength:"40"`
	}
	handleReport(api, pool, "/v1/reports/payments/entries", "List the payments and refunds", func(ctx context.Context, in *listInput) (PaymentList, error) {
		p, err := in.period(time.Now().In(zone))
		if err != nil {
			return PaymentList{}, err
		}
		list := rest.List{
			SQL: `SELECT t.id, t.created_at AS at, t.order_id, o.number, t.gateway, t.gateway_reference AS reference,
				CASE t.kind WHEN 'refund' THEN -t.amount ELSE t.amount END AS amount
				FROM payment_transaction t JOIN orders o ON o.id = t.order_id
				WHERE ` + moved + ` AND t.created_at >= @first AND t.created_at < @until
				AND (@channel = 0 OR o.channel_id = @channel) AND (@gateway = '' OR t.gateway = @gateway)`,
			Args:  pgx.NamedArgs{"first": p.first, "until": nextDay(p.last), "channel": in.ChannelID, "gateway": in.Gateway},
			Sorts: map[string]string{"": "at", "at": "at", "amount": "amount"},
		}
		out := PaymentList{Days: p.days()}
		if err := pool.QueryRow(ctx, `SELECT coalesce(sum(amount), 0)::bigint FROM (`+list.SQL+`) t`, list.Args).Scan(&out.Amount); err != nil {
			return out, err
		}
		out.Page, err = rest.Find[Payment](ctx, pool, in.ListQuery, list)
		return out, err
	}, func(l PaymentList) int { return len(l.Items) })
}

func readPayments(ctx context.Context, db rest.DB, p period, by string, channel int64, gateway string) (PaymentReport, error) {
	r := PaymentReport{Days: p.days(), PreviousDays: p.previousDays(), Total: PaymentNumbers{Gateways: map[string]int64{}}}
	p.unit = by
	if by == "gateway" {
		p.unit = "day"
	}
	const numbers = `t.gateway, count(*) AS payments, coalesce(sum(t.amount) FILTER (WHERE t.kind <> 'refund'), 0)::bigint AS collected,
		coalesce(sum(t.amount) FILTER (WHERE t.kind = 'refund'), 0)::bigint AS refunded
		FROM payment_transaction t JOIN orders o ON o.id = t.order_id
		WHERE ` + moved + ` AND ($5::bigint = 0 OR o.channel_id = $5) AND ($6 = '' OR t.gateway = $6) AND `
	sums, err := rest.Rows[paymentSum](ctx, db, `
		SELECT false AS before, `+startOf("t.created_at", "$7", "$8")+` AS starts, `+numbers+` t.created_at >= $1 AND t.created_at < $2 GROUP BY 2, 3
		UNION ALL
		SELECT true, `+startOf("(t.created_at + make_interval(days => $9::int))", "$7", "$8")+`, `+numbers+` t.created_at >= $3 AND t.created_at < $4 GROUP BY 2, 3`,
		p.first, nextDay(p.last), p.previousFirst, p.previousUntil, channel, gateway,
		p.unit, p.first.Location().String(), p.daysBetween())
	if err != nil {
		return r, err
	}
	rows := []PaymentRow{}
	at := map[string]int{}
	row := func(key string, one PaymentRow) {
		one.Gateways = map[string]int64{}
		at[key] = len(rows)
		rows = append(rows, one)
	}
	if by != "gateway" {
		for _, step := range p.points() {
			row(step.starts, PaymentRow{ID: step.Date, From: &step.Date, To: &step.Until})
		}
	}
	for _, one := range sums {
		key := one.Starts
		if by == "gateway" {
			key = one.Gateway
			if _, ok := at[key]; !ok {
				row(key, PaymentRow{ID: key, Gateway: &key})
			}
		}
		// The end of a longer month before has no step to stand for.
		if i, ok := at[key]; ok {
			rows[i].add(one)
		}
		r.Total.add(one)
	}
	if by == "gateway" {
		slices.SortFunc(rows, func(a, b PaymentRow) int { return cmp.Or(cmp.Compare(b.Net, a.Net), cmp.Compare(a.ID, b.ID)) })
	}
	r.Page = whole(rows)
	return r, nil
}
