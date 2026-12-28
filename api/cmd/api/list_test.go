package main

import (
	"cmp"
	"fmt"
	"maps"
	"math/rand/v2"
	"net/url"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/inventory"
	"github.com/vanthao03596/bodego/api/internal/order"
	"github.com/vanthao03596/bodego/api/internal/phone"
)

// checkLists reads the long lists of the demo shop page by page: every row comes
// once and in order, also between equal ones, and is the same as in the file.
func checkLists(t *testing.T, app *testApp, b *browser) {
	t.Helper()
	type row struct {
		ID, Total, OrderCount, Spent, Available, OnHand int64
		SKU, Name, Customer, ProductTitle               string
		CreatedAt                                       time.Time
	}
	type page struct {
		Total int
		Items []row
	}
	for path, sorts := range map[string]map[string]func(a, b row) int{
		"orders": {
			"": func(a, b row) int { return a.CreatedAt.Compare(b.CreatedAt) }, "total": func(a, b row) int { return cmp.Compare(a.Total, b.Total) }, "customer": nil,
		},
		"customers": {
			"": func(a, b row) int { return a.CreatedAt.Compare(b.CreatedAt) }, "orderCount": func(a, b row) int { return cmp.Compare(a.OrderCount, b.OrderCount) },
			"spent": func(a, b row) int { return cmp.Compare(a.Spent, b.Spent) }, "name": nil,
		},
		"inventory": {
			"": nil, "sku": func(a, b row) int { return cmp.Compare(a.SKU, b.SKU) }, "available": func(a, b row) int { return cmp.Compare(a.Available, b.Available) },
			"onHand": func(a, b row) int { return cmp.Compare(a.OnHand, b.OnHand) },
		},
	} {
		for sort, compare := range sorts {
			for _, dir := range []string{"asc", "desc"} {
				query := fmt.Sprintf("?sort=%s&dir=%s", sort, dir)
				var file page
				b.want(200, "GET", "/v1/"+path+"/export"+query, "").decode(t, &file)
				var got []row
				for n := 1; n == 1 || len(got) == (n-1)*20; n++ {
					var p page
					b.want(200, "GET", fmt.Sprintf("/v1/%s%s&pageSize=20&page=%d", path, query, n), "").decode(t, &p)
					got = append(got, p.Items...)
					if p.Total != file.Total {
						t.Errorf("%s%s: page %d counts %d rows, the file %d", path, query, n, p.Total, file.Total)
					}
				}
				if len(got) != file.Total || !slices.EqualFunc(got, file.Items, func(a, b row) bool { return fmt.Sprint(a) == fmt.Sprint(b) }) {
					t.Errorf("%s%s: %d rows in pages, %d of %d in the file, or not the same", path, query, len(got), len(file.Items), file.Total)
				}
				sorted := func(a, b row) int {
					c := cmp.Compare(a.ID, b.ID)
					if compare != nil {
						c = cmp.Or(compare(a, b), c)
					}
					if dir == "desc" {
						return -c
					}
					return c
				}
				if compare != nil && !slices.IsSortedFunc(got, sorted) {
					t.Errorf("%s%s: not in order", path, query)
				}
			}
		}
	}

	// ids are those that a query finds, in order.
	ids := func(sql string, args ...any) []int64 {
		t.Helper()
		var ids []int64
		if err := app.pool.QueryRow(t.Context(), `SELECT coalesce(array_agg(id ORDER BY id), '{}') FROM (`+sql+`) t`, args...).Scan(&ids); err != nil {
			t.Fatal(err)
		}
		return ids
	}
	found := func(path string) []int64 {
		t.Helper()
		var file page
		b.want(200, "GET", path, "").decode(t, &file)
		ids := make([]int64, len(file.Items))
		for i, r := range file.Items {
			ids[i] = r.ID
		}
		slices.Sort(ids)
		return ids
	}
	// The filters agree with the functions that decide the prices and the shipping.
	for _, group := range []string{`{"name":"Once","minOrders":1}`, `{"name":"Twice","minOrders":2}`, `{"name":"Chosen"}`, `{"name":"Empty"}`} {
		b.want(201, "POST", "/v1/customer-groups", group)
	}
	if _, err := app.pool.Exec(t.Context(), `INSERT INTO customer_group_member (group_id, customer_id)
		SELECT g.id, c.id FROM customer_group g, customer c WHERE g.name IN ('Twice', 'Chosen') AND c.id % 3 = 0`); err != nil {
		t.Fatal(err)
	}
	groups := ids(`SELECT id FROM customer_group`)
	sizes := map[int]bool{}
	for _, group := range append(groups, 9999) {
		want := ids(`SELECT id FROM customer WHERE customer_in_group(id, $1)`, group)
		sizes[len(want)] = true
		if got := found(fmt.Sprintf("/v1/customers/export?groupId=%d", group)); !slices.Equal(got, want) {
			t.Errorf("group %d: customers %v, want %v", group, got, want)
		}
	}
	if len(sizes) < 4 {
		t.Errorf("the groups are too much alike: %v", sizes)
	}
	if _, err := app.pool.Exec(t.Context(), `UPDATE orders SET shipping_address = CASE id % 6 WHEN 0 THEN NULL WHEN 1 THEN shipping_address - 'city'
		ELSE jsonb_set(shipping_address, '{city}', to_jsonb((ARRAY['', 'TP.HCM', 'sai gon', '"Huế", {VN}'])[id % 6 - 1])) END WHERE id % 2 = 0 OR id % 6 = 1`); err != nil {
		t.Fatal(err)
	}
	for _, city := range []string{"Hồ Chí Minh", "hcm", "hue", "HN", "Huế VN", "--", "nowhere", "NULL"} {
		want := ids(`SELECT id FROM orders WHERE city_key(shipping_address->>'city') = city_key($1)`, city)
		if got := found("/v1/orders/export?city=" + url.QueryEscape(city)); !slices.Equal(got, want) {
			t.Errorf("city %q: orders %v, want %v", city, got, want)
		}
		if city == "hcm" && len(want) == 0 {
			t.Error("no orders to Hồ Chí Minh")
		}
	}
}

// checkSearch compares the lists without a search, with a search that finds some
// rows whatever the accents and capitals, and with one that finds none.
func checkSearch(t *testing.T, b *browser) {
	t.Helper()
	total := func(path, q string) int {
		t.Helper()
		path, filter, _ := strings.Cut(path, "?")
		var list struct{ Total int }
		b.want(200, "GET", "/v1/"+path+"?"+filter+"&q="+url.QueryEscape(q), "").decode(t, &list)
		return list.Total
	}
	b.want(201, "POST", "/v1/suppliers", `{"name":"Xưởng 50% Đồ_Da"}`)
	b.want(201, "POST", "/v1/categories", `{"name":"Giày dép"}`)
	for path, some := range map[string]string{
		"activity": "50% do_da", "suppliers": "50% do_da", "categories": "GIAY", "channels": "shopee", "colors": "den", "collections": "do linen", "price-lists": "gia vip",
		"customer-groups": "khach", "shipping-zones": "toan quoc", "roles": "ban hang", "locations": "ha noi", "users": "alice", "discounts": "linen15",
		"transfers": "bo sung", "purchase-orders": "hd-0142", "purchase-items": "ao", "variants": "ao", "variants?channelId=1": "ao", "draft-orders?kind=abandoned": "nguyen",
		"reports/stock": "ao", "reports/stock-health?group=all": "ao",
	} {
		all, found, none := total(path, ""), total(path, some), total(path, "%zz_")
		if all == 0 || found == 0 || found > all || none != 0 {
			t.Errorf("%s has %d rows, %d with %q and %d with nonsense", path, all, found, some, none)
		}
		if found == all && path != "users" {
			t.Errorf("%s: %q finds every row", path, some)
		}
		if spaces := total(path, "   "); spaces >= all {
			t.Errorf("%s: three spaces find %d of %d rows", path, spaces, all)
		}
	}
	// The groups above the stock report are of the same rows.
	var health struct {
		Total  int
		Groups struct{ All struct{ Items int } }
	}
	b.want(200, "GET", "/v1/reports/stock-health?group=all", "").decode(t, &health)
	if health.Total == 0 || health.Groups.All.Items != health.Total {
		t.Errorf("stock health = %+v", health)
	}
	// Before there is a search, a discount can be for any collection and product.
	var targets []struct{ Type string }
	b.want(200, "GET", "/v1/discount-targets", "").decode(t, &targets)
	count := map[string]int{}
	for _, target := range targets {
		count[target.Type]++
	}
	if count["collection"] == 0 || count["product"] != 10 || count["variant"] != 0 {
		t.Errorf("targets = %v", count)
	}
}

// checkRandomLists asks for random pages, sorts, searches and filters, as an
// admin and as staff who see less, and compares each answer with a plain query:
// only the filters in use, the functions that hold the rules, and every column
// worked out for every row.
func checkRandomLists(t *testing.T, app *testApp, admin *browser) {
	t.Helper()
	// Many equal rows to sort, customers without a name, stock at two places, and
	// orders that were cancelled, archived or moved to another day.
	if _, err := app.pool.Exec(t.Context(), `
		UPDATE orders SET created_at = date_trunc('day', created_at), closed_at = CASE WHEN id % 7 = 0 THEN now() END;
		UPDATE orders SET customer_id = NULL WHERE id % 11 = 0;
		UPDATE customer SET first_name = NULL, last_name = NULL WHERE id % 4 = 0 AND num_nonnulls(email, phone) > 0;
		UPDATE inventory_item SET sku = NULL WHERE id % 5 = 0;
		INSERT INTO location (name, priority) VALUES ('Second', 90);
		INSERT INTO stock_level (location_id, inventory_item_id, available) SELECT (SELECT max(id) FROM location), id, id % 3 FROM inventory_item WHERE id % 2 = 0 ON CONFLICT DO NOTHING`); err != nil {
		t.Fatal(err)
	}
	type row struct {
		ID, Total, Balance, Profit, ItemCount, OrderCount, Spent, ProductID, Available, Committed, Unavailable, OnHand, Incoming, Sold int64

		Number, Customer, Name, Phone, Email, State, FinancialStatus, FulfillmentStatus, ReturnStatus, DeliveryStatus, City, Channel, Staff, ProductTitle, VariantTitle, SKU string

		Oversell bool
	}
	type page struct {
		Total, PageCount int
		Items            []row
	}
	type filter struct {
		param, where string
		values       []string
	}
	number := func(table string) []string {
		var values []string
		if err := app.pool.QueryRow(t.Context(), `SELECT array_agg(id::text) || '999999'::text FROM (SELECT id FROM `+table+` ORDER BY id LIMIT 12) t`).Scan(&values); err != nil {
			t.Fatal(err)
		}
		return values
	}
	lists := []struct {
		path, sql string
		sorts     map[string]string
		filters   []filter
		// The search: the texts and email addresses, and the phone numbers.
		texts          string
		emails, phones []string
	}{
		{
			path: "orders",
			sql: `SELECT o.id, o.number, o.created_at, ` + order.CustomerName + ` AS customer, coalesce(o.phone, nullif(o.shipping_address->>'phone', ''), c.phone) AS phone,
				o.financial_status AS "financialStatus", o.fulfillment_status AS "fulfillmentStatus", o.return_status AS "returnStatus",
				(SELECT CASE WHEN 'in_transit' = ANY (array_agg(delivery_status)) THEN 'in_transit' WHEN 'refused' = ANY (array_agg(delivery_status)) THEN 'refused' WHEN count(*) > 0 THEN 'delivered' END
				 FROM fulfillment WHERE order_id = o.id) AS "deliveryStatus",
				nullif(o.shipping_address->>'city', '') AS city, ch.name AS channel, coalesce(u.name, o.staff_name) AS staff, b.current_total AS total, b.balance,
				CASE WHEN @costs THEN p.goods - p.cost END AS profit, (SELECT sum(quantity) FROM order_line WHERE order_id = o.id) AS "itemCount"
				FROM orders o LEFT JOIN customer c ON c.id = o.customer_id LEFT JOIN channel ch ON ch.id = o.channel_id LEFT JOIN users u ON u.id = o.staff_id
				JOIN order_balance b ON b.order_id = o.id LEFT JOIN order_profit p ON p.order_id = o.id`,
			sorts: map[string]string{"": "created_at", "createdAt": "created_at", "total": "total", "customer": `customer COLLATE "vi-x-icu"`},
			filters: []filter{
				{"city", `city_key(o.shipping_address->>'city') = city_key(@city)`, []string{"Hồ Chí Minh", "hcm", "hue", "Huế VN", "HN", "--", "nowhere"}},
				{"city", `city_key(o.shipping_address->>'city') = city_key(@city)`, []string{"Hồ Chí Minh", "hcm", "Hà Nội"}},
				{"state", `CASE @state WHEN 'cancelled' THEN o.cancelled_at IS NOT NULL WHEN 'valid' THEN o.cancelled_at IS NULL ELSE o.cancelled_at IS NULL AND (o.closed_at IS NULL) = (@state = 'open') END`, []string{"valid", "open", "archived", "cancelled"}},
				{"financial", `o.financial_status = @financial`, []string{"pending", "paid", "refunded"}},
				{"fulfillment", `o.fulfillment_status = @fulfillment`, []string{"unfulfilled", "fulfilled"}},
				{"delivery", `o.id IN (SELECT order_id FROM fulfillment WHERE delivery_status = @delivery)`, []string{"in_transit", "delivered", "refused"}},
				{"needs", `CASE @needs WHEN 'payment' THEN b.balance < 0 WHEN 'refund' THEN b.balance > 0 WHEN 'return' THEN o.id IN (SELECT order_id FROM order_return WHERE status IN ('open', 'requested'))
					ELSE o.cancelled_at IS NULL AND o.closed_at IS NULL AND o.fulfillment_status IN ('unfulfilled', 'partially_fulfilled') END`, []string{"shipping", "payment", "refund", "return"}},
				{"customerId", `o.customer_id = @customerId::bigint`, number("customer")},
				{"channelId", `o.channel_id = @channelId::bigint`, number("channel")},
				{"productId", `o.id IN (SELECT order_id FROM order_line WHERE product_id = @productId::bigint)`, number("product")},
				{"variantId", `o.id IN (SELECT order_id FROM order_line WHERE variant_id = @variantId::bigint)`, number("product_variant")},
				{"categoryId", `o.id IN (SELECT l.order_id FROM order_line l JOIN product p ON p.id = l.product_id WHERE p.category_id = @categoryId::bigint)`, number("category")},
				{"from", `(o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= @from::date`, []string{time.Now().AddDate(0, 0, -20).Format(time.DateOnly), time.Now().AddDate(0, 0, -60).Format(time.DateOnly)}},
				{"to", `(o.created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= @to::date`, []string{time.Now().AddDate(0, 0, -10).Format(time.DateOnly), time.Now().Format(time.DateOnly)}},
			},
			texts:  `concat_ws(' ', o.number, c.last_name, c.first_name, c.last_name, o.shipping_address->>'last_name', o.shipping_address->>'first_name', o.shipping_address->>'last_name')`,
			emails: []string{"o.email"}, phones: []string{"o.phone", "c.phone", "o.shipping_address->>'phone'"},
		},
		{
			path: "customers",
			sql: `SELECT c.id, coalesce(nullif(concat_ws(' ', c.last_name, c.first_name), ''), c.email, c.phone, '') AS name, c.email, c.phone, c.state, c.created_at,
				(SELECT count(*) FROM orders WHERE customer_id = c.id AND cancelled_at IS NULL) AS "orderCount",
				coalesce((SELECT sum(CASE WHEN t.kind = 'refund' THEN -t.amount ELSE t.amount END) FROM payment_transaction t JOIN orders o ON o.id = t.order_id
					WHERE o.customer_id = c.id AND t.status = 'success' AND t.kind IN ('sale', 'capture', 'refund')), 0) AS spent FROM customer c`,
			sorts: map[string]string{"": "created_at", "createdAt": "created_at", "name": `name COLLATE "vi-x-icu"`, "orderCount": `"orderCount"`, "spent": "spent"},
			filters: []filter{
				{"groupId", `customer_in_group(c.id, @groupId::bigint)`, number("customer_group")},
				{"state", `c.state = @state`, []string{"guest", "active", "disabled"}},
			},
			texts: `concat_ws(' ', c.last_name, c.first_name, c.last_name)`, emails: []string{"c.email"}, phones: []string{"c.phone"},
		},
		{
			path: "inventory",
			sql: `SELECT i.id, p.id AS "productId", p.title AS "productTitle", v.title AS "variantTitle", coalesce(i.sku, '') AS sku, v.oversell,
				s.available, s.committed, s.unavailable, s.on_hand AS "onHand", s.incoming, s.sold
				FROM inventory_item i JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id ` + inventory.Stock,
			sorts: map[string]string{"": `"productTitle" COLLATE "vi-x-icu"`, "product": `"productTitle" COLLATE "vi-x-icu"`, "sku": "sku", "available": "available", "onHand": `"onHand"`},
			filters: []filter{
				{"locationId", `true`, number("location")},
				{"low", inventory.Low, []string{"true"}},
				{"idle", `s.idle`, []string{"true"}},
			},
			texts: `concat_ws(' ', p.title, v.title, i.sku)`,
		},
	}
	searches := []string{"nguyen", "Trần", "an", "ao", "ÁO", "#1", "1", "zzzz", " ", "%", "'", "090", "example.com"}
	var contacts []string
	if err := app.pool.QueryRow(t.Context(), `SELECT array_agg(x) FROM (SELECT unnest(ARRAY[replace(phone, '+84', '0'), upper(email)]) AS x FROM customer ORDER BY id LIMIT 4) c WHERE x IS NOT NULL`).Scan(&contacts); err != nil {
		t.Fatal(err)
	}
	searches = append(searches, contacts...)

	// unmask puts the real contact back where someone who may not see it got a masked one.
	unmask := func(shown *string, contact string) {
		if contact == "" || !strings.Contains(contact, "@") && strings.Trim(contact, "+0123456789 .-()") != "" {
			return
		}
		if *shown == contact || !strings.Contains(*shown, "•") {
			t.Errorf("%s is shown as %s", contact, *shown)
		}
		*shown = contact
	}
	random := rand.New(rand.NewPCG(67, 1))
	pick := func(from []string) string { return from[random.IntN(len(from))] }
	for _, who := range []struct {
		role            string
		b               *browser
		contacts, costs bool
	}{
		{"admin", admin, true, true},
		{"no costs", app.staff(t, "nocosts", "orders.view", "customers.view", "inventory.view", "contacts.view"), true, false},
		{"no contacts", app.staff(t, "nocontacts", "orders.view", "customers.view", "inventory.view", "costs.view"), false, true},
	} {
		for _, list := range lists {
			rows := 0
			for range 25 {
				size, sorts := 1+random.IntN(40), slices.Sorted(maps.Keys(list.sorts))
				sort, dir := pick(sorts), pick([]string{"asc", "desc"})
				params := url.Values{"sort": {sort}, "dir": {dir}, "pageSize": {fmt.Sprint(size)}}
				where := []string{"true"}
				args := pgx.NamedArgs{"costs": who.costs, "contacts": who.contacts, "location": 0, "size": size, "q": "", "phone": "", "full_phones": []string{}, "full_email": ""}
				if list.path == "inventory" {
					where = []string{"i.tracked AND p.status <> 'archived'"}
				}
				for range random.IntN(3) {
					f := list.filters[random.IntN(len(list.filters))]
					if params.Has(f.param) {
						continue
					}
					value := pick(f.values)
					params.Set(f.param, value)
					args[f.param] = value
					if f.param == "locationId" {
						args["location"] = value
					}
					where = append(where, f.where)
				}
				if random.IntN(3) == 0 {
					q := pick(searches)
					params.Set("q", q)
					args["q"], args["phone"] = q, phone.Find(q, "VN").Part
					if strings.HasPrefix(q, "0") && len(q) == 10 {
						args["full_phones"] = []string{"+84" + q[1:]}
					}
					if customer.ValidEmail(q) {
						args["full_email"] = strings.ToLower(q)
					}
					found := `strpos(search_text(` + list.texts + `), search_text(@q)) > 0`
					if list.emails != nil {
						found += ` OR ` + customer.ContactMatches(list.emails, list.phones)
					}
					if list.path == "orders" {
						found += ` OR o.id IN (SELECT order_id FROM fulfillment WHERE strpos(lower(tracking_number), lower(@q)) > 0)`
					}
					where = append(where, found)
				}
				var want page
				all := list.sql + ` WHERE (` + strings.Join(where, ") AND (") + `)`
				if err := app.pool.QueryRow(t.Context(), `SELECT count(*) FROM (`+all+`) t`, args).Scan(&want.Total); err != nil {
					t.Fatalf("%s: %v", params.Encode(), err)
				}
				want.PageCount = (want.Total + size - 1) / size
				n := 1 + random.IntN(want.PageCount+1) // Also the page after the last.
				params.Set("page", fmt.Sprint(n))
				args["skip"] = (n - 1) * size
				if err := app.pool.QueryRow(t.Context(), fmt.Sprintf(`SELECT coalesce(json_agg(t), '[]') FROM (SELECT * FROM (%s) t ORDER BY %s %s, id %s LIMIT @size OFFSET @skip) t`,
					all, list.sorts[sort], dir, dir), args).Scan(&want.Items); err != nil {
					t.Fatalf("%s: %v", params.Encode(), err)
				}
				var got page
				path := "/v1/" + list.path + "?" + params.Encode()
				who.b.want(200, "GET", path, "").decode(t, &got)
				if !who.contacts && len(got.Items) == len(want.Items) {
					for i := range got.Items {
						g, w := &got.Items[i], want.Items[i]
						unmask(&g.Name, w.Name)
						unmask(&g.Customer, w.Customer)
						unmask(&g.Phone, w.Phone)
						unmask(&g.Email, w.Email)
					}
				}
				if !reflect.DeepEqual(got, want) {
					t.Errorf("%s, %s:\n got %+v\nwant %+v", who.role, path, got, want)
				}
				rows += len(want.Items)
			}
			if rows < 50 {
				t.Errorf("%s, %s: only %d rows compared", who.role, list.path, rows)
			}
		}
	}
}

// An order whose city is written another way while the list is being read stays in it.
func checkListSnapshot(t *testing.T, app *testApp, b *browser) {
	t.Helper()
	type page struct{ Total int }
	var before, during page
	b.want(200, "GET", "/v1/orders?city=hcm", "").decode(t, &before)
	if before.Total == 0 {
		t.Fatal("no orders to Hồ Chí Minh")
	}
	tx, err := app.pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(t.Context()) }()
	// The list looks up the cities, and then waits for this lock to count.
	if _, err := tx.Exec(t.Context(), `LOCK TABLE order_line`); err != nil {
		t.Fatal(err)
	}
	answer := make(chan response, 1)
	go func() { answer <- b.do("GET", "/v1/orders?city=hcm", "") }()
	for waiting, since := false, time.Now(); !waiting; time.Sleep(5 * time.Millisecond) {
		if time.Since(since) > 5*time.Second {
			t.Fatal("the list doesn't wait for the lock")
		}
		if err := tx.QueryRow(t.Context(), `SELECT EXISTS (SELECT 1 FROM pg_locks WHERE relation = 'order_line'::regclass AND NOT granted)`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := tx.Exec(t.Context(), `UPDATE orders SET shipping_address = jsonb_set(shipping_address, '{city}', '"SÀI GÒN!"') WHERE city_key(shipping_address->>'city') = 'ho chi minh'`); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(t.Context()); err != nil {
		t.Fatal(err)
	}
	if (<-answer).decode(t, &during); during != before {
		t.Errorf("%d orders to Hồ Chí Minh while their city changed, want %d", during.Total, before.Total)
	}
}
