package main

import (
	"fmt"
	"testing"
	"uuid"

	"github.com/vanthao03596/tanstack-admin/api/internal/store"
)

// An order counts for whoever placed it in the panel, also after they leave.
func TestSalesByStaff(t *testing.T) {
	app := newTestApp(t)
	alice, p, _ := openShopIn(t, app)
	lan := app.staff(t, "lan", "orders.view", "orders.edit", "reports.view")

	path := "/v1/draft-orders/" + uuid.New().String()
	body := draft(p.Variants[0].ID, 1, 1, "")
	var q quoteBody
	alice.want(200, "PUT", path, body).decode(t, &q)
	total := fmt.Sprintf(`{"total":%d}`, q.Total)
	type made struct {
		ID     int64
		Staff  *string
		Events []struct{ Type string }
	}
	var order made
	// Lan places the draft that Alice started. Placing it again changes nothing.
	lan.want(201, "POST", path+"/place", total)
	alice.want(201, "POST", path+"/place", total).decode(t, &order)
	notes := 0
	for _, e := range order.Events {
		if e.Type == "order_created_in_admin" {
			notes++
		}
	}
	if order.Staff == nil || *order.Staff != "lan" || notes != 1 {
		t.Errorf("made by %v, noted %d times", order.Staff, notes)
	}
	place(t, alice, body)

	// A customer's own order is nobody's, even if staff send it again.
	cart := uuid.New().String()
	alice.want(200, "PUT", "/v1/draft-orders/"+cart, body)
	if _, err := app.pool.Exec(t.Context(), `UPDATE cart SET draft = false WHERE id = $1`, cart); err != nil {
		t.Fatal(err)
	}
	if _, _, err := (&store.Store{DB: app.pool}).Checkout(t.Context(), cart, q.Total); err != nil {
		t.Fatal(err)
	}
	var own made
	lan.want(201, "POST", "/v1/draft-orders/"+cart+"/place", total).decode(t, &own)
	if own.Staff != nil {
		t.Errorf("the customer's order was made by %s", *own.Staff)
	}

	var before salesReport
	alice.want(200, "GET", "/v1/reports/sales?by=staff&range=7d", "").decode(t, &before)
	if before.Total != 3 || before.Totals.Orders != 3 {
		t.Fatalf("sales by staff: %+v", before)
	}
	var id int64
	for _, row := range before.Items {
		if row.Orders != 1 || (row.StaffID == nil) != (row.Name == nil) {
			t.Errorf("row %+v", row)
		}
		if row.Name != nil && *row.Name == "lan" {
			id = *row.StaffID
		}
	}
	alice.want(204, "DELETE", fmt.Sprintf("/v1/users/%d", id), "")
	var after salesReport
	alice.want(200, "GET", "/v1/reports/sales?by=staff&range=7d", "").decode(t, &after)
	if fmt.Sprint(names(after)) != fmt.Sprint(names(before)) {
		t.Errorf("after lan left: %v, before: %v", names(after), names(before))
	}
	var makers struct {
		Items []struct {
			ID   int64
			Name string
		}
	}
	alice.want(200, "GET", "/v1/orders/staff", "").decode(t, &makers)
	if len(makers.Items) != 2 || makers.Items[1].ID != id || makers.Items[1].Name != "lan" {
		t.Errorf("makers: %+v", makers)
	}
	var list struct {
		Total int64
		Items []made
	}
	alice.want(200, "GET", fmt.Sprintf("/v1/orders?staffId=%d", id), "").decode(t, &list)
	if list.Total != 1 || list.Items[0].ID != order.ID || list.Items[0].Staff == nil || *list.Items[0].Staff != "lan" {
		t.Errorf("the orders of lan: %+v", list)
	}
}

// names are the rows of a report, by id.
func names(r salesReport) map[string]string {
	all := map[string]string{}
	for _, row := range r.Items {
		all[row.ID] = ""
		if row.Name != nil {
			all[row.ID] = *row.Name
		}
	}
	return all
}
