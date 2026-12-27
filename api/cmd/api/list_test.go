package main

import (
	"cmp"
	"fmt"
	"net/url"
	"slices"
	"testing"
	"time"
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
