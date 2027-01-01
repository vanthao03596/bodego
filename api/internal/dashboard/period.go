package dashboard

import (
	"context"
	"fmt"
	"time"

	"github.com/vanthao03596/bodego/api/internal/clock"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// maxDays keeps a period from overlapping with the year before it by more than a day.
const maxDays = 366

// Choice is the period that someone asks for.
type Choice struct {
	Range   string `query:"range" enum:"today,7d,30d,90d,month,last_month,quarter,last_quarter,year" default:"30d" doc:"month, quarter and year are this one until today. Ignored with from."`
	From    string `query:"from" format:"date"`
	To      string `query:"to" format:"date" doc:"Included. Today if it's left out or later."`
	Compare string `query:"compare" enum:"previous,year" default:"previous" doc:"The period before it, or the same days a year earlier."`
}

// period is a range of days and the one it is compared with. Each day is its
// midnight in the shop's time zone, and the last ones are included.
type period struct {
	first, last                 time.Time
	previousFirst, previousLast time.Time
	previousUntil               time.Time // As far as the period has come: its end, or this time of day.
	unit                        string    // A step of the chart: hour, day, week or month.
}

func nextDay(t time.Time) time.Time { return t.AddDate(0, 0, 1) }

// daysFrom counts calendar days, which don't all have 24 hours everywhere.
func daysFrom(a, b time.Time) int {
	utc := func(t time.Time) time.Time { return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC) }
	return int(utc(b).Sub(utc(a)).Hours() / 24)
}

// now is the period as of this moment, in the shop's time zone.
func (c Choice) now(ctx context.Context, db rest.DB) (period, error) {
	zone, err := clock.Zone(ctx, db)
	if err != nil {
		return period{}, err
	}
	return c.period(time.Now().In(zone))
}

func (c Choice) period(now time.Time) (period, error) {
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	p := period{first: today, last: today}
	months := 0 // How many a month, quarter or year has.
	if c.From != "" {
		var err error
		if p.first, err = time.ParseInLocation(time.DateOnly, c.From, now.Location()); err != nil {
			return p, rest.Invalid("from", msg.InvalidDate())
		}
		if c.To != "" {
			to, err := time.ParseInLocation(time.DateOnly, c.To, now.Location())
			if err != nil {
				return p, rest.Invalid("to", msg.InvalidDate())
			}
			if to.Before(today) {
				p.last = to
			}
		}
		if p.first.After(p.last) {
			return p, rest.Invalid("from", msg.PeriodStartsTooLate())
		}
		if daysFrom(p.first, p.last) >= maxDays {
			return p, rest.Invalid("from", msg.PeriodTooLong())
		}
	} else {
		switch c.Range {
		case "today":
		case "7d":
			p.first = today.AddDate(0, 0, -6)
		case "90d":
			p.first = today.AddDate(0, 0, -89)
		case "month", "last_month", "quarter", "last_quarter", "year":
			months = map[string]int{"month": 1, "last_month": 1, "quarter": 3, "last_quarter": 3, "year": 12}[c.Range]
			p.first = today.AddDate(0, -(int(today.Month())-1)%months, 1-today.Day())
			if c.Range == "last_month" || c.Range == "last_quarter" {
				p.first, p.last = p.first.AddDate(0, -months, 0), p.first.AddDate(0, 0, -1)
			}
		default:
			p.first = today.AddDate(0, 0, -29)
		}
	}

	days := daysFrom(p.first, p.last) + 1
	switch {
	case c.Compare == "year":
		p.previousFirst, p.previousLast = p.first.AddDate(-1, 0, 0), p.last.AddDate(-1, 0, 0)
	case months > 0:
		// Month by month, however many days they have.
		p.previousFirst, p.previousLast = p.first.AddDate(0, -months, 0), p.first.AddDate(0, 0, -1)
		if until := p.previousFirst.AddDate(0, 0, days-1); p.last.Equal(today) && until.Before(p.previousLast) {
			p.previousLast = until
		}
	default:
		p.previousFirst, p.previousLast = p.first.AddDate(0, 0, -days), p.first.AddDate(0, 0, -1)
	}
	p.previousUntil = nextDay(p.previousLast)
	if p.last.Equal(today) {
		p.previousUntil = p.previousLast.Add(now.Sub(today))
	}
	switch {
	case days == 1:
		p.unit = "hour"
	case days > 92:
		p.unit = "month"
	default:
		p.unit = "day"
	}
	return p, nil
}

// zone is the name of the shop's time zone, for the database.
func (p period) zone() string { return p.first.Location().String() }

// shift is the time between the periods, as an interval of the database: a day before stands for the one that long after
// it. Whole months are of different lengths, and each stands for a whole one.
func (p period) shift() string {
	if p.unit == "month" && p.previousFirst.Day() == 1 && p.first.Day() == 1 {
		return fmt.Sprintf("%d months", 12*(p.first.Year()-p.previousFirst.Year())+int(p.first.Month()-p.previousFirst.Month()))
	}
	return fmt.Sprintf("%d days", daysFrom(p.previousFirst, p.first))
}

// step is a Point without its numbers, and how the database writes its start.
type step struct {
	Point
	starts string
}

// within cuts off the days that aren't part of the period.
func (p period) within(from, until time.Time) (time.Time, time.Time) {
	if from.Before(p.first) {
		from = p.first
	}
	if until.After(p.last) {
		until = p.last
	}
	return from, until
}

func (p period) points() []step {
	var steps []step
	add := func(starts string, from, until time.Time, hour *int64) {
		steps = append(steps, step{Point{Date: from.Format(time.DateOnly), Until: until.Format(time.DateOnly), Hour: hour}, starts})
	}
	switch p.unit {
	case "hour":
		for h := range int64(24) {
			add(time.Date(p.first.Year(), p.first.Month(), p.first.Day(), int(h), 0, 0, 0, time.UTC).Format("2006-01-02 15"), p.first, p.first, &h)
		}
	case "week":
		// From Monday to Sunday.
		for m := p.first.AddDate(0, 0, -(int(p.first.Weekday())+6)%7); !m.After(p.last); m = m.AddDate(0, 0, 7) {
			from, until := p.within(m, m.AddDate(0, 0, 6))
			add(m.Format(time.DateOnly)+" 00", from, until, nil)
		}
	case "month":
		for m := p.first.AddDate(0, 0, 1-p.first.Day()); !m.After(p.last); m = m.AddDate(0, 1, 0) {
			from, until := p.within(m, m.AddDate(0, 1, -1))
			add(m.Format(time.DateOnly)+" 00", from, until, nil)
		}
	default:
		for d := p.first; !d.After(p.last); d = nextDay(d) {
			add(d.Format(time.DateOnly)+" 00", d, d, nil)
		}
	}
	return steps
}
