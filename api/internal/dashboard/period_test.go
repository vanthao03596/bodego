package dashboard

import (
	"testing"
	"time"

	"github.com/vanthao03596/bodego/api/internal/postgres/pgtest"
)

func TestPeriod(t *testing.T) {
	zone, err := time.LoadLocation("Asia/Ho_Chi_Minh")
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		name, now string
		choice    Choice
		want      string // first last, previous first last, previousUntil
		points    int
	}{
		{"today", "2026-12-27 10:30", Choice{Range: "today"}, "2026-12-27 2026-12-27 2026-12-26 2026-12-26 2026-12-26 10:30", 24},
		{"a week", "2026-12-27 10:30", Choice{Range: "7d"}, "2026-12-21 2026-12-27 2026-12-14 2026-12-20 2026-12-20 10:30", 7},
		{"this month, longer than the last", "2026-03-31 10:30", Choice{Range: "month"}, "2026-03-01 2026-03-31 2026-02-01 2026-02-28 2026-02-28 10:30", 31},
		{"last month", "2026-03-31 10:30", Choice{Range: "last_month"}, "2026-02-01 2026-02-28 2026-01-01 2026-01-31 2026-02-01 00:00", 28},
		{"last month, from January", "2027-01-05 10:30", Choice{Range: "last_month"}, "2026-12-01 2026-12-31 2026-11-01 2026-11-30 2026-12-01 00:00", 31},
		{"this quarter", "2026-12-31 10:30", Choice{Range: "quarter"}, "2026-10-01 2026-12-31 2026-07-01 2026-09-30 2026-09-30 10:30", 92},
		{"this quarter, just begun", "2026-05-02 10:30", Choice{Range: "quarter"}, "2026-04-01 2026-05-02 2026-01-01 2026-02-01 2026-02-01 10:30", 32},
		{"last quarter", "2027-01-31 10:30", Choice{Range: "last_quarter"}, "2026-10-01 2026-12-31 2026-07-01 2026-09-30 2026-10-01 00:00", 92},
		{"this year", "2026-12-27 10:30", Choice{Range: "year"}, "2026-01-01 2026-12-27 2025-01-01 2025-12-27 2025-12-27 10:30", 12},
		{"a year ago", "2026-12-27 10:30", Choice{Range: "30d", Compare: "year"}, "2026-11-28 2026-12-27 2025-11-28 2025-12-27 2025-12-27 10:30", 30},
		{"own days", "2026-12-27 10:30", Choice{Range: "30d", From: "2026-12-01", To: "2026-12-10"}, "2026-12-01 2026-12-10 2026-11-21 2026-11-30 2026-12-01 00:00", 10},
		{"own days, not over yet", "2026-12-27 10:30", Choice{From: "2026-12-26", To: "2026-12-31"}, "2026-12-26 2026-12-27 2026-12-24 2026-12-25 2026-12-25 10:30", 2},
		{"by month", "2026-12-27 10:30", Choice{From: "2026-01-15", To: "2026-12-10"}, "2026-01-15 2026-12-10 2025-02-19 2026-01-14 2026-01-15 00:00", 12},
	} {
		now, err := time.ParseInLocation("2006-01-02 15:04", test.now, zone)
		if err != nil {
			t.Fatal(err)
		}
		p, err := test.choice.period(now)
		if err != nil {
			t.Errorf("%s: %v", test.name, err)
			continue
		}
		got := ""
		for _, d := range []time.Time{p.first, p.last, p.previousFirst, p.previousLast} {
			got += d.Format(time.DateOnly) + " "
		}
		points := p.points()
		if got += p.previousUntil.Format("2006-01-02 15:04"); got != test.want || len(points) != test.points {
			t.Errorf("%s: got %s with %d points, want %s with %d", test.name, got, len(points), test.want, test.points)
		}
		if first, last := points[0], points[len(points)-1]; first.Date != p.first.Format(time.DateOnly) || last.Until != p.last.Format(time.DateOnly) {
			t.Errorf("%s: points from %s to %s", test.name, first.Date, last.Until)
		}
	}
	now := time.Date(2026, 12, 27, 10, 30, 0, 0, zone)
	// Weeks go from Monday to Sunday, and stop where the period does.
	p, err := Choice{Range: "30d"}.period(now)
	if err != nil {
		t.Fatal(err)
	}
	p.unit = "week"
	weeks := ""
	for _, w := range p.points() {
		weeks += w.starts[5:10] + ":" + w.Date[5:] + "/" + w.Until[5:] + " "
	}
	if weeks != "11-23:11-28/11-29 11-30:11-30/12-06 12-07:12-07/12-13 12-14:12-14/12-20 12-21:12-21/12-27 " {
		t.Errorf("weeks: %s", weeks)
	}
	for _, wrong := range []Choice{{From: "2026-12-28"}, {From: "2026-12-10", To: "2026-12-01"}, {From: "2025-12-01"}} {
		if _, err := wrong.period(now); err == nil {
			t.Errorf("%+v is accepted", wrong)
		}
	}
}

// A month is compared with the whole month before it, or the same one of the year before, though they have different lengths.
func TestPaymentsByMonth(t *testing.T) {
	zone, err := time.LoadLocation("Asia/Ho_Chi_Minh")
	if err != nil {
		t.Fatal(err)
	}
	pool := pgtest.New(t)
	for _, test := range []struct {
		paid, now string
		choice    Choice
		want      string
	}{
		{"2026-10-31 12:00", "2026-12-28 12:00", Choice{Range: "last_month"}, "2026-11-01"},
		{"2026-10-01 00:30", "2026-12-28 12:00", Choice{Range: "last_month"}, "2026-11-01"},
		{"2025-11-30 12:00", "2026-04-10 12:00", Choice{Range: "last_quarter"}, "2026-02-01"},
		{"2028-03-31 12:00", "2029-12-31 12:00", Choice{Range: "year"}, "2029-03-01"},
		{"2028-12-31 11:00", "2029-12-31 12:00", Choice{Range: "year", Compare: "year"}, "2029-12-01"},
	} {
		at := func(text string) time.Time {
			t.Helper()
			moment, err := time.ParseInLocation("2006-01-02 15:04", text, zone)
			if err != nil {
				t.Fatal(err)
			}
			return moment
		}
		if _, err := pool.Exec(t.Context(), `WITH gone AS (DELETE FROM payment_transaction),
			o AS (INSERT INTO orders (number, currency, subtotal, created_at) VALUES ('#' || gen_random_uuid(), 'VND', 1000, $1) RETURNING id)
			INSERT INTO payment_transaction (order_id, kind, status, gateway, amount, idempotency_key, created_at) SELECT id, 'sale', 'success', 'cash', 1000, gen_random_uuid(), $1 FROM o`, at(test.paid)); err != nil {
			t.Fatal(err)
		}
		p, err := test.choice.period(at(test.now))
		if err != nil {
			t.Fatal(err)
		}
		r, err := readPayments(t.Context(), pool, p, "month", 0, "")
		if err != nil {
			t.Fatal(err)
		}
		found := ""
		for _, row := range r.Items {
			if row.PreviousNet == 1000 {
				found = row.ID
			}
		}
		if found != test.want {
			t.Errorf("paid %s, seen %s: in the row %q, want %q", test.paid, test.now, found, test.want)
		}
	}
}
