package main

import (
	"cmp"
	"fmt"
	"maps"
	"math/rand/v2"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

// soldLine is a line of an order, with what the views say it sold for.
type soldLine struct {
	OrderID                                                                                       int64
	CreatedAt                                                                                     time.Time
	Cancelled, UnknownCost                                                                        bool
	ProductID, VariantID, CategoryID, ChannelID, CustomerID, StaffID, VariantTitle, City          *string
	Title                                                                                         string
	Quantity, Returned, Goods, Discounts, Returns, Cost, OrderGoods, OrderCost, UnitCost, Settled int64
}

// addedUp adds up lines one by one, unlike the report, which leaves it to SQL.
type addedUp struct {
	salesNumbers
	cost, profit    int64
	orders, unknown map[int64]bool
}

func (a *addedUp) add(l soldLine, before bool) {
	sales := l.Goods - l.Discounts - l.Returns
	if before {
		a.PreviousSales += sales
		return
	}
	if a.orders == nil {
		a.orders, a.unknown = map[int64]bool{}, map[int64]bool{}
	}
	a.orders[l.OrderID] = true
	a.Quantity += l.Quantity
	a.Returned += l.Returned
	a.Goods += l.Goods
	a.Discounts += l.Discounts
	a.Returns += l.Returns
	a.Sales += sales
	if l.UnknownCost {
		a.unknown[l.OrderID] = true
	} else {
		a.cost += l.Cost
		a.profit += sales - l.Cost
	}
}

func (a *addedUp) String() string {
	return fmt.Sprintln(len(a.orders), a.Quantity, a.Returned, a.Goods, a.Discounts, a.Returns, a.Sales, a.PreviousSales, a.cost, a.profit, len(a.unknown))
}

func (n salesNumbers) String() string {
	return fmt.Sprintln(n.Orders, n.Quantity, n.Returned, n.Goods, n.Discounts, n.Returns, n.Sales, n.PreviousSales, *n.Cost, *n.Profit, *n.UnknownCost)
}

// Every way to group and filter the sales report says what the views
// order_line_sales and order_profit do, for orders with a bit of everything.
func TestSalesReportMatchesTheViews(t *testing.T) {
	app := newTestApp(t)
	b := app.login(t, "alice")
	seed := uint64(69)
	if v, err := strconv.ParseUint(os.Getenv("TEST_SEED"), 10, 64); err == nil {
		seed = v
	}
	zone, err := time.LoadLocation("Asia/Ho_Chi_Minh")
	if err != nil {
		t.Fatal(err)
	}
	addRandomOrders(t, app, rand.New(rand.NewPCG(seed, 1)), zone)

	rows, err := app.pool.Query(t.Context(), `
		SELECT o.id AS order_id, o.created_at, o.cancelled_at IS NOT NULL AS cancelled, c.cost IS NULL AS unknown_cost,
		       l.product_id::text, l.variant_id::text, p.category_id::text, o.channel_id::text, o.customer_id::text, o.staff_id::text, l.variant_title,
		       city_key(o.shipping_address->>'city') AS city, l.title, l.quantity::bigint, s.returned::bigint, s.goods::bigint, s.discounts::bigint, s.returns::bigint,
		       coalesce(l.unit_cost, 0) * (l.quantity - s.restocked)::bigint AS cost, c.goods AS order_goods, coalesce(c.cost, 0) AS order_cost,
		       coalesce(l.unit_cost, -1) AS unit_cost, l.quantity - s.restocked::bigint AS settled
		FROM orders o JOIN order_line l ON l.order_id = o.id JOIN order_line_sales s ON s.order_line_id = l.id JOIN order_profit c ON c.order_id = o.id
		LEFT JOIN product p ON p.id = l.product_id`)
	if err != nil {
		t.Fatal(err)
	}
	lines, err := pgx.CollectRows(rows, pgx.RowToStructByName[soldLine])
	if err != nil {
		t.Fatal(err)
	}
	checkRandomLines(t, lines)

	timed := map[string]bool{"day": true, "week": true, "month": true}
	for _, period := range []string{
		"range=30d",                                  // Until now, compared with days until the same time.
		"from=2026-05-20&to=2026-06-02",              // Long over.
		"from=2026-06-01&to=2026-06-01",              // One day.
		"from=2025-06-01&to=2026-06-01&compare=year", // 366 days: 1 June 2025 is in both periods.
	} {
		for _, filter := range []struct{ channel, category string }{{}, {category: "1"}, {"2", "2"}} {
			query := period + "&channelId=" + cmp.Or(filter.channel, "0")
			for _, by := range []string{"day", "week", "month", "product", "variant", "category", "channel", "city", "customer", "staff"} {
				name := fmt.Sprintf("%s by %s of category %q (TEST_SEED=%d)", query, by, filter.category, seed)
				var r struct {
					PreviousFrom, PreviousTo string
					salesReport
				}
				b.want(200, "GET", "/v1/reports/sales/export?by="+by+"&"+query+"&categoryId="+cmp.Or(filter.category, "0"), "").decode(t, &r)
				now := time.Now().In(zone)
				date := func(s string) time.Time {
					d, err := time.ParseInLocation(time.DateOnly, s, zone)
					if err != nil {
						t.Fatal(err)
					}
					return d
				}
				from, until, previousFrom, previousUntil := date(r.From), date(r.To).AddDate(0, 0, 1), date(r.PreviousFrom), date(r.PreviousTo).AddDate(0, 0, 1)
				if now.Before(until) {
					previousUntil = previousUntil.AddDate(0, 0, -1).Add(now.Sub(date(r.To)))
				}

				total, want := &addedUp{}, map[string]*addedUp{}
				count := func(l soldLine, day time.Time, before bool) {
					total.add(l, before)
					key := l.key(by)
					if timed[by] {
						for date, i := day.Format(time.DateOnly), 0; i < len(r.Items); i++ {
							if row := r.Items[i]; *row.From <= date && date <= *row.To {
								key = row.ID
							}
						}
					}
					if want[key] == nil {
						want[key] = &addedUp{}
					}
					want[key].add(l, before)
				}
				for _, l := range lines {
					if l.Cancelled || filter.channel != "" && value(l.ChannelID) != filter.channel || filter.category != "" && value(l.CategoryID) != filter.category {
						continue
					}
					at := l.CreatedAt.In(zone)
					if !at.Before(from) && at.Before(until) {
						count(l, at, false)
					}
					if !at.Before(previousFrom) && at.Before(previousUntil) {
						// It stands for the day that is as far into this period.
						count(l, at.AddDate(0, 0, int(from.Sub(previousFrom).Hours()/24)), true)
					}
				}

				got, sum := map[string]string{}, addedUp{}
				for _, row := range r.Items {
					if s := row.String(); !timed[by] || s != (&addedUp{}).String() {
						got[row.ID] = s
					}
					sum.Quantity += row.Quantity
					sum.Returned += row.Returned
					sum.Goods += row.Goods
					sum.Discounts += row.Discounts
					sum.Returns += row.Returns
					sum.Sales += row.Sales
					sum.PreviousSales += row.PreviousSales
					sum.cost += *row.Cost
					sum.profit += *row.Profit
				}
				wanted := map[string]string{}
				for key, w := range want {
					if s := w.String(); !timed[by] || s != (&addedUp{}).String() {
						wanted[key] = s
					}
				}
				if len(got) == 0 && filter.category == "" || !maps.Equal(got, wanted) {
					t.Errorf("%s: the rows are\n%v, the views say\n%v", name, got, wanted)
				}
				if r.Totals.String() != total.String() {
					t.Errorf("%s: the total is %s, the views say %s", name, r.Totals, total)
				}
				sum.orders, sum.unknown = total.orders, total.unknown // An order can be in several rows.
				if sum.String() != r.Totals.String() {
					t.Errorf("%s: the rows add up to %s, the total is %s", name, &sum, r.Totals)
				}
			}
		}
	}
}

func value(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// key is the id of the row that the line belongs to, in a report that isn't by time.
func (l soldLine) key(by string) string {
	switch by {
	case "product":
		return cmp.Or(value(l.ProductID), "title "+l.Title)
	case "variant":
		return cmp.Or(value(l.VariantID), strings.TrimSpace("title "+l.Title+" "+value(l.VariantTitle)))
	case "category":
		return value(l.CategoryID)
	case "channel":
		return value(l.ChannelID)
	case "city":
		return value(l.City)
	case "customer":
		return value(l.CustomerID)
	default:
		return value(l.StaffID)
	}
}

// checkRandomLines checks that the two views agree with each other, and that
// the orders are as odd as they should be.
func checkRandomLines(t *testing.T, lines []soldLine) {
	t.Helper()
	type sums struct {
		goods, cost int64
		unknown     bool
	}
	orders, seen := map[int64]sums{}, map[string]int{}
	for _, l := range lines {
		o := orders[l.OrderID]
		o.goods += l.Goods - l.Discounts - l.Returns
		o.cost += l.Cost
		o.unknown = o.unknown || l.UnitCost < 0 && l.Settled > 0
		orders[l.OrderID] = o
		for what, is := range map[string]bool{
			"cancelled": l.Cancelled, "unknown cost": l.UnknownCost && l.UnitCost < 0, "unknown cost of another line": l.UnknownCost && l.UnitCost >= 0,
			"unknown cost, but all back in stock": l.UnitCost < 0 && l.Settled == 0 && !l.UnknownCost, "costs nothing": l.UnitCost == 0, "free": l.Goods == l.Discounts,
			"part returned": l.Returned > 0 && l.Returned < l.Quantity, "returned, not in stock": l.Settled > l.Quantity-l.Returned,
			"deleted product": l.ProductID == nil, "deleted variant": l.ProductID != nil && l.VariantID == nil, "no category": l.ProductID != nil && l.CategoryID == nil,
			"no channel": l.ChannelID == nil, "no customer": l.CustomerID == nil, "no city": value(l.City) == "", "by staff": l.StaffID != nil,
		} {
			if is {
				seen[what]++
			} else {
				seen[what] += 0
			}
		}
	}
	for what, n := range seen {
		if n == 0 {
			t.Errorf("no random line with: %s", what)
		}
	}
	for _, l := range lines {
		if o := orders[l.OrderID]; o.goods != l.OrderGoods || o.unknown != l.UnknownCost || !o.unknown && o.cost != l.OrderCost {
			t.Errorf("order %d: its lines in order_line_sales make %+v, order_profit says %d, %d, unknown %t", l.OrderID, o, l.OrderGoods, l.OrderCost, l.UnknownCost)
		}
	}
}

// addRandomOrders fills the shop with orders that the panel would need many steps for.
func addRandomOrders(t *testing.T, app *testApp, r *rand.Rand, zone *time.Location) {
	t.Helper()
	sql := &pgx.Batch{}
	sql.Queue(`INSERT INTO channel (id, name) OVERRIDING SYSTEM VALUE VALUES (1, 'Quầy'), (2, 'Sàn') ON CONFLICT (id) DO NOTHING`)
	sql.Queue(`INSERT INTO category (id, name) OVERRIDING SYSTEM VALUE VALUES (1, 'Áo dài'), (2, 'Áo khoác') ON CONFLICT (id) DO NOTHING`)
	sql.Queue(`INSERT INTO location (id, name) OVERRIDING SYSTEM VALUE VALUES (1, 'Kho') ON CONFLICT (id) DO NOTHING`)
	sql.Queue(`INSERT INTO customer (id, first_name) OVERRIDING SYSTEM VALUE VALUES (1, 'Mai'), (2, 'Lan'), (3, 'Mai')`)
	// Six products with two variants each: 1 to 3 in a category, 4 to 6 without one.
	sql.Queue(`INSERT INTO product (id, title, handle, category_id) OVERRIDING SYSTEM VALUE SELECT i, 'Áo ' || i, 'ao-' || i, CASE i WHEN 1 THEN 1 WHEN 2 THEN 2 WHEN 3 THEN 2 END FROM generate_series(1, 6) i`)
	sql.Queue(`INSERT INTO inventory_item (id, sku) OVERRIDING SYSTEM VALUE SELECT i, 'A' || i FROM generate_series(1, 12) i`)
	sql.Queue(`INSERT INTO product_variant (id, product_id, inventory_item_id, title, position, price) OVERRIDING SYSTEM VALUE SELECT i, (i + 1) / 2, i, 'Cỡ ' || i, 2 - i % 2, 1000 FROM generate_series(1, 12) i`)

	// Around the first and last midnight of the periods in the test, and now.
	now := time.Now().In(zone)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, zone)
	midnight := func(year int, month time.Month, day int) time.Time {
		return time.Date(year, month, day, 0, 0, 0, 0, zone)
	}
	edges := []time.Time{
		midnight(2026, 5, 6), midnight(2026, 5, 20), midnight(2026, 5, 31), midnight(2026, 6, 1), midnight(2026, 6, 2), midnight(2026, 6, 3),
		midnight(2024, 6, 1), midnight(2025, 6, 1), midnight(2025, 6, 2), today.AddDate(0, 0, -59), today.AddDate(0, 0, -30), today.AddDate(0, 0, -29), today,
	}
	pick := func(from ...any) any { return from[r.IntN(len(from))] }
	line := int64(0)
	for order := int64(1); order <= 300; order++ {
		var at time.Time
		switch r.IntN(5) {
		case 0, 1:
			at = edges[r.IntN(len(edges))].Add(pick(-time.Hour, -time.Microsecond, time.Duration(0), time.Microsecond, 6*time.Hour, 8*time.Hour).(time.Duration))
		case 2:
			// The comparison stops at this time of day, 30 days ago.
			at = now.AddDate(0, 0, -30).Add(pick(-time.Hour, -10*time.Minute, 10*time.Minute, time.Hour).(time.Duration))
		case 3:
			at = midnight(2026, 5, 6).Add(time.Duration(r.Int64N(int64(28 * 24 * time.Hour))))
		default:
			at = midnight(2024, 6, 1).Add(time.Duration(r.Int64N(int64(730 * 24 * time.Hour))))
		}
		if at.After(now) {
			at = now
		}
		included := r.IntN(2) == 0
		staff := pick(nil, nil, 1, 99) // 99 has left.
		sql.Queue(`INSERT INTO orders (id, number, currency, subtotal, shipping_total, tax_total, tax_included, created_at, cancelled_at, channel_id, customer_id, staff_id, staff_name, shipping_address)
			OVERRIDING SYSTEM VALUE VALUES ($1, '#' || $1::bigint, 'VND', 0, $2, $3, $4, $5, $6, $7, $8, $9, CASE WHEN $9::bigint IS NOT NULL THEN 'Bình' END, $10::jsonb)`,
			order, r.Int64N(40000), r.Int64N(5000), included, at, pick(nil, nil, nil, nil, nil, nil, nil, at), pick(nil, 1, 1, 2, 2), pick(nil, 1, 2, 3), staff,
			pick(nil, `{}`, `{"city":""}`, `{"city":"TP.HCM"}`, `{"city":"Hồ Chí Minh"}`, `{"city":" hà nội"}`, `{"city":"Hà Nội"}`))
		sql.Queue(`INSERT INTO discount_application (order_id, index, title, value_type, value, allocation) SELECT $1, i, 'Giảm', 'fixed', 1, 'across' FROM generate_series(0, 1) i`, order)
		// Shipping, fees and money given back on top of the products are none of the report's business.
		sql.Queue(`INSERT INTO refund (id, order_id, kind, adjustment, idempotency_key) OVERRIDING SYSTEM VALUE VALUES ($1, $1, 'removal', $2, gen_random_uuid())`, order, r.Int64N(20000)-10000)
		for range 1 + r.IntN(4) {
			line++
			variant, price, quantity := 1+r.Int64N(12), pick(int64(0), 1+r.Int64N(1000), 1000*(1+r.Int64N(500))).(int64), 1+r.Int64N(5)
			sql.Queue(`INSERT INTO order_line (id, order_id, product_id, variant_id, title, variant_title, unit_price, quantity, requires_shipping, unit_cost)
				OVERRIDING SYSTEM VALUE SELECT $1, $2, product_id, id, 'Áo cũ ' || product_id, CASE WHEN id % 2 = 0 THEN title END, $4, $5, true, $6 FROM product_variant WHERE id = $3`,
				line, order, variant, price, quantity, pick(nil, int64(0), r.Int64N(300000), r.Int64N(300000), r.Int64N(300000), r.Int64N(300000)))
			left := price * quantity
			for index := range r.IntN(3) {
				off := pick(int64(0), r.Int64N(left+1), left).(int64)
				left -= off
				sql.Queue(`INSERT INTO discount_allocation (order_id, order_line_id, index, amount) VALUES ($1, $2, $3, $4)`, order, line, index, off)
			}
			if rate := pick(int64(0), int64(500), int64(800), int64(1000)).(int64); rate > 0 {
				tax := left * rate / 10000
				if included {
					tax = left * rate / (10000 + rate)
				}
				sql.Queue(`INSERT INTO tax_line (order_line_id, title, rate_bps, amount) VALUES ($1, 'VAT', $2, $3)`, line, rate, tax)
			}
			// Some come back in parts, to the stock or not.
			for back := quantity; back > 0 && r.IntN(3) == 0; {
				n := 1 + r.Int64N(back)
				back -= n
				kind := pick("cancel", "return", "no_restock")
				sql.Queue(`SELECT add_refund_line($1, $2, NULL, $3::integer, $4::text, CASE WHEN $4::text <> 'no_restock' THEN 1 END)`, order, line, n, kind)
			}
		}
	}
	// Deleted since: a product of a category, one without, and one variant.
	sql.Queue(`DELETE FROM product WHERE id IN (2, 6)`)
	sql.Queue(`DELETE FROM product_variant WHERE id = 5`)
	if err := app.pool.SendBatch(t.Context(), sql).Close(); err != nil {
		t.Fatal(err)
	}
}
