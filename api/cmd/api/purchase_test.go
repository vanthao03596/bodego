package main

import (
	"fmt"
	"net/url"
	"slices"
	"strings"
	"testing"
	"uuid"
)

type purchaseOrder struct {
	ID, SupplierID, Goods, Tax, Total       int64
	Quantity, Received, Rejected, Cancelled int64
	Name, Status, Reference                 string
	ExpectedOn                              *string
	TransferID                              *int64
	Lines                                   []purchaseLine
	Charges                                 []struct{ Amount int64 }
}

type purchaseLine struct {
	ID, InventoryItemID, Quantity, UnitCost, LandedUnitCost, Received int64
}

type arrival struct {
	ID, PurchaseOrderID                     int64
	Status, Reference                       string
	Supplier                                *string
	Received, Rejected, Cancelled, Quantity int64
	Lines                                   []struct{ ID, Quantity, Remaining int64 }
	Receipts                                []struct {
		Lines []struct {
			Accepted, Rejected, Cancelled int64
			Note                          string
			CostBefore, CostAfter         *int64
		}
	}
}

// keyed is what to send to make something once.
func keyed(fields string) string { return fmt.Sprintf(`{"key":"%s",%s}`, uuid.New(), fields) }

func costOf(t *testing.T, b *browser, p productDetail, variant int) int64 {
	t.Helper()
	var now struct{ Variants []struct{ UnitCost *int64 } }
	b.want(200, "GET", fmt.Sprintf("/v1/products/%d", p.ID), "").decode(t, &now)
	if now.Variants[variant].UnitCost == nil {
		return -1
	}
	return *now.Variants[variant].UnitCost
}

func TestPurchaseOrder(t *testing.T) {
	app := newTestApp(t)
	b, p, main := openShopIn(t, app)
	m, l := p.Variants[0].InventoryItemID, p.Variants[1].InventoryItemID
	var supplier struct {
		ref
		PaymentTerms string
		OrderCount   int
	}
	b.want(201, "POST", "/v1/suppliers", `{"name":" Tân Bình ","phone":"028 3811","paymentTerms":"net30"}`).decode(t, &supplier)
	b.want(409, "POST", "/v1/suppliers", `{"name":"TÂN BÌNH"}`)
	b.want(422, "POST", "/v1/suppliers", `{"name":" "}`)
	b.want(422, "POST", "/v1/suppliers", `{"name":"X","email":"nobody"}`)

	lines := func(m1, l1, cost int64) string {
		return fmt.Sprintf(`"lines":[{"inventoryItemId":%d,"supplierSku":"TB-1","quantity":%d,"unitCost":%d,"taxRateBps":887.5},{"inventoryItemId":%d,"quantity":%d,"unitCost":70000,"taxRateBps":800}]`, m, m1, cost, l, l1)
	}
	header := fmt.Sprintf(`"supplierId":%d,"toLocationId":%d,"reference":"HD-1","expectedOn":"2030-01-02",`, supplier.ID, main.ID)
	b.want(422, "POST", "/v1/purchase-orders", keyed(strings.TrimSuffix(header, ",")))
	b.want(422, "POST", "/v1/purchase-orders", keyed(header+`"lines":[]`))
	b.want(422, "POST", "/v1/purchase-orders", keyed(header+lines(1, 1, 80000)+`,"charges":[{"kind":"discount","amount":150001}]`))
	b.want(422, "POST", "/v1/purchase-orders", keyed(header+lines(1_000_000, 1, 1_000_000_000_000)))
	b.want(422, "POST", "/v1/purchase-orders", keyed(lines(1, 1, 80000)))

	var o purchaseOrder
	written := keyed(header + lines(9, 5, 80000))
	b.want(201, "POST", "/v1/purchase-orders", written).decode(t, &o)
	name := o.Name
	// Its answer was lost, so it's sent again.
	var again purchaseOrder
	b.want(201, "POST", "/v1/purchase-orders", written).decode(t, &again)
	if again.ID != o.ID {
		t.Errorf("sent twice: %d and %d", o.ID, again.ID)
	}
	path := fmt.Sprintf("/v1/purchase-orders/%d", o.ID)
	if o.Status != "draft" || o.TransferID != nil || o.Name != fmt.Sprintf("#PO%d", o.ID) {
		t.Errorf("a draft: %+v", o)
	}
	stock(t, b, m, main.ID, [4]int64{10, 0, 0, 0})

	// Changing the lines keeps the ones that stay.
	first := o.Lines[0].ID
	seen := opened(t, b, path, "lines", "charges")
	change := "{" + lines(10, 5, 80000) + `,"charges":[{"kind":"shipping","amount":50000}]`
	b.want(200, "PATCH", path, change+`,"seen":`+seen+"}").decode(t, &o)
	b.want(409, "PATCH", path, change+`,"seen":`+seen+"}")
	if o.Lines[0].ID != first || o.Goods != 1_150_000 || o.Tax != 71_000+28_000 || o.Total != 1_299_000 || o.Lines[0].LandedUnitCost != 83_478 || o.Lines[1].LandedUnitCost != 73_043 {
		t.Errorf("after the change: %+v", o)
	}

	b.want(200, "PATCH", path, `{"place":true}`).decode(t, &o)
	b.want(200, "PATCH", path, `{"place":true}`)
	if o.Status != "ordered" || o.TransferID == nil {
		t.Fatalf("ordered: %+v", o)
	}
	stock(t, b, m, main.ID, [4]int64{10, 0, 0, 10})
	b.want(409, "PATCH", path, "{"+lines(1, 1, 1)+"}")
	b.want(409, "DELETE", path, "")
	b.want(409, "DELETE", fmt.Sprintf("/v1/suppliers/%d", supplier.ID), "")
	b.want(200, "PATCH", path, `{"reference":"HD-2","expectedOn":null,"paymentTerms":null}`).decode(t, &o)

	// The goods: two broken, some late and some extra.
	transfer := fmt.Sprintf("/v1/transfers/%d", *o.TransferID)
	var tr arrival
	b.want(200, "GET", transfer, "").decode(t, &tr)
	if tr.Reference != "HD-2" || tr.PurchaseOrderID != o.ID || tr.Supplier == nil || *tr.Supplier != "Tân Bình" {
		t.Errorf("the transfer: %+v", tr)
	}
	receive := func(status int, extra bool, items string) {
		t.Helper()
		res := b.want(status, "POST", transfer+"/receive", fmt.Sprintf(`{"key":"%s","allowExtra":%t,"items":[%s]}`, uuid.New(), extra, items))
		if status == 200 {
			tr = arrival{}
			res.decode(t, &tr)
		}
	}
	if _, err := app.pool.Exec(t.Context(), `UPDATE inventory_item SET unit_cost = 60000 WHERE id = $1`, m); err != nil {
		t.Fatal(err)
	}
	receive(422, false, fmt.Sprintf(`{"lineId":%d,"quantity":0}`, tr.Lines[0].ID))
	receive(200, false, fmt.Sprintf(`{"lineId":%d,"quantity":6,"rejected":2,"note":"torn"}`, tr.Lines[0].ID))
	stock(t, b, m, main.ID, [4]int64{16, 0, 0, 2})
	// Ten at 60,000 and six at 83,478.26.
	if got := costOf(t, b, p, 0); got != 68_804 {
		t.Errorf("average cost: %d", got)
	}
	if r := tr.Receipts[0].Lines[0]; tr.Status != "in_transit" || r.Accepted != 6 || r.Rejected != 2 || r.Note != "torn" || *r.CostBefore != 60_000 || *r.CostAfter != 68_804 {
		t.Errorf("the first receipt: %+v", tr)
	}
	b.want(200, "GET", path, "").decode(t, &o)
	if o.Status != "partial" || o.Received != 6 || o.Rejected != 2 {
		t.Errorf("partly received: %+v", o)
	}
	receive(409, false, fmt.Sprintf(`{"lineId":%d,"quantity":7}`, tr.Lines[1].ID))
	receive(200, true, fmt.Sprintf(`{"lineId":%d,"quantity":7}`, tr.Lines[1].ID))
	if got := costOf(t, b, p, 1); got != 73_043 {
		t.Errorf("cost of what had none: %d", got)
	}
	b.want(200, "POST", transfer+"/cancel", "").decode(t, &tr)
	stock(t, b, m, main.ID, [4]int64{16, 0, 0, 0})
	stock(t, b, l, main.ID, [4]int64{7, 0, 0, 0})
	b.want(200, "GET", path, "").decode(t, &o)
	if o.Status != "received" || o.Received != 13 || o.Rejected != 2 || o.Cancelled != 2 || o.Quantity != 15 {
		t.Errorf("done: %+v", o)
	}

	// The next order starts with what this supplier asked for.
	var items struct {
		Items []struct {
			ID, OnHand  int64
			SupplierSKU string
			UnitCost    *int64
			TaxRateBps  *float64
		}
	}
	b.want(200, "GET", fmt.Sprintf("/v1/purchase-items?supplierId=%d&q=tb-1", supplier.ID), "").decode(t, &items)
	if len(items.Items) != 1 || items.Items[0].ID != m || *items.Items[0].UnitCost != 80_000 || *items.Items[0].TaxRateBps != 887.5 || items.Items[0].OnHand != 16 {
		t.Errorf("to order: %+v", items)
	}
	b.want(200, "GET", "/v1/purchase-items?q=tee", "").decode(t, &items)
	if len(items.Items) != 2 || items.Items[0].TaxRateBps != nil {
		t.Errorf("from nobody: %+v", items)
	}

	// A deleted product can't be ordered, also when the draft is older.
	b.want(201, "POST", "/v1/purchase-orders", keyed(header+lines(1, 1, 1))).decode(t, &o)
	b.want(204, "DELETE", fmt.Sprintf("/v1/products/%d", p.ID), "")
	path = fmt.Sprintf("/v1/purchase-orders/%d", o.ID)
	if res := b.want(422, "PATCH", path, `{"place":true}`); !strings.Contains(res.body, "Tee, M; Tee, L") {
		t.Error(res.body)
	}
	b.want(200, "PATCH", path, `{"note":"later"}`)
	b.want(422, "PATCH", path, "{"+lines(1, 1, 1)+"}")

	var list struct {
		Total int
		Items []purchaseOrder
	}
	for query, want := range map[string]int{"": 2, "?status=received": 1, "?status=received&status=draft": 2, "?q=" + url.QueryEscape(strings.ToLower(name)): 1, "?q=tan+binh": 2, "?q=hd-2": 1, "?supplierId=99": 0} {
		b.want(200, "GET", "/v1/purchase-orders"+query, "").decode(t, &list)
		if list.Total != want {
			t.Errorf("%q: %d orders, want %d", query, list.Total, want)
		}
	}
	b.want(204, "DELETE", path, "")
	b.want(404, "GET", path, "")

	// What the log says: who changed what, but not what follows from that.
	var log struct {
		Items []struct {
			Action, Title string
			Details       struct {
				Changes []struct{ Field, Item, Kind string }
			}
		}
	}
	b.want(200, "GET", "/v1/activity?subject=purchase-orders&dir=asc", "").decode(t, &log)
	var said []string
	for _, e := range log.Items {
		for _, c := range e.Details.Changes {
			said = append(said, strings.TrimSpace(c.Field+" "+c.Item))
		}
	}
	if want := []string{"charges", "quantity Tee / M", "status", "expectedOn", "reference", "note"}; !slices.Equal(said, want) || log.Items[0].Title != name {
		t.Errorf("logged %q about %s", said, log.Items[0].Title)
	}
}

func TestDraftTransfer(t *testing.T) {
	b, p, main := openShop(t)
	var second, supplier ref
	b.want(201, "POST", "/v1/locations", `{"name":"Second","priority":2}`).decode(t, &second)
	b.want(201, "POST", "/v1/suppliers", `{"name":"S"}`).decode(t, &supplier)
	item := p.Variants[0].InventoryItemID
	body := func(rest string, quantity int) string {
		return fmt.Sprintf(`{"key":"%s","toLocationId":%d,"items":[{"inventoryItemId":%d,"quantity":%d}],%s}`, uuid.New(), second.ID, item, quantity, rest)
	}
	edit := func(rest string, quantity int) string {
		return "{" + strings.SplitN(body(rest, quantity), ",", 2)[1] // No key.
	}
	from := fmt.Sprintf(`"fromLocationId":%d,`, main.ID)
	b.want(422, "POST", "/v1/transfers", body(from+fmt.Sprintf(`"supplierId":%d`, supplier.ID), 1))

	var tr arrival
	b.want(201, "POST", "/v1/transfers", body(from+`"draft":true`, 50)).decode(t, &tr)
	path := fmt.Sprintf("/v1/transfers/%d", tr.ID)
	stock(t, b, item, main.ID, [4]int64{10, 0, 0, 0})
	b.want(409, "POST", path+"/cancel", "")
	b.want(409, "POST", path+"/receive", fmt.Sprintf(`{"key":"%s","items":[{"lineId":%d,"quantity":1}]}`, uuid.New(), tr.Lines[0].ID))
	b.want(409, "PATCH", path, edit(from+`"reference":"T"`, 11)) // Not enough, so nothing is saved.
	b.want(200, "GET", path, "").decode(t, &tr)
	if tr.Status != "draft" || tr.Reference != "" || tr.Quantity != 50 {
		t.Errorf("after a refusal: %+v", tr)
	}
	b.want(200, "PATCH", path, edit(from+`"draft":true,"reference":"T"`, 4))
	stock(t, b, item, main.ID, [4]int64{10, 0, 0, 0})

	// Someone else saves while it's open here.
	seen := `,"seen":` + opened(t, b, path, "reference", "lines")
	b.want(200, "PATCH", path, edit(from+`"draft":true,"reference":"T"`, 8))
	b.want(409, "PATCH", path, edit(from+`"reference":"T"`+seen, 4))
	b.want(200, "GET", path, "").decode(t, &tr)
	if tr.Status != "draft" || tr.Quantity != 8 {
		t.Errorf("after someone else saved: %+v", tr)
	}

	b.want(200, "PATCH", path, edit(from+`"reference":"T","seen":`+opened(t, b, path, "reference", "lines"), 4)).decode(t, &tr)
	if tr.Status != "in_transit" || tr.Lines[0].Remaining != 4 {
		t.Errorf("sent: %+v", tr)
	}
	stock(t, b, item, main.ID, [4]int64{6, 0, 0, 0})
	stock(t, b, item, second.ID, [4]int64{0, 0, 0, 4})
	b.want(409, "PATCH", path, edit(from+`"draft":true`, 1))
	b.want(409, "DELETE", path, "")

	// Between locations nothing can be extra: it would have to come off the other one's stock.
	arrived := func(quantity, rejected int) string {
		return fmt.Sprintf(`{"key":"%s","allowExtra":true,"items":[{"lineId":%d,"quantity":%d,"rejected":%d,"note":"wet"}]}`, uuid.New(), tr.Lines[0].ID, quantity, rejected)
	}
	b.want(409, "POST", path+"/receive", arrived(5, 0))
	b.want(200, "POST", path+"/receive", arrived(3, 1)).decode(t, &tr)
	if r := tr.Receipts[0].Lines[0]; tr.Status != "received" || r.Note != "wet" || r.CostAfter != nil {
		t.Errorf("received: %+v", tr)
	}
	stock(t, b, item, second.ID, [4]int64{3, 0, 0, 0})
	stock(t, b, item, main.ID, [4]int64{6, 0, 0, 0})

	b.want(201, "POST", "/v1/transfers", body(fmt.Sprintf(`"draft":true,"supplierId":%d`, supplier.ID), 5)).decode(t, &tr)
	path = fmt.Sprintf("/v1/transfers/%d", tr.ID)
	b.want(409, "DELETE", fmt.Sprintf("/v1/suppliers/%d", supplier.ID), "")
	b.want(204, "DELETE", path, "")
	b.want(404, "GET", path, "")
	b.want(404, "DELETE", path, "")
	b.want(404, "PATCH", path, edit(`"draft":true`, 1))
	b.want(204, "DELETE", fmt.Sprintf("/v1/suppliers/%d", supplier.ID), "")
}

// The people in the warehouse take in what was ordered, without seeing what it cost.
func TestReceivingWithoutCosts(t *testing.T) {
	app := newTestApp(t)
	alice, p, main := openShopIn(t, app)
	var supplier ref
	alice.want(201, "POST", "/v1/suppliers", `{"name":"S"}`).decode(t, &supplier)
	var o purchaseOrder
	order := keyed(fmt.Sprintf(`"supplierId":%d,"toLocationId":%d,"place":true,"lines":[{"inventoryItemId":%d,"quantity":2,"unitCost":12345}]`, supplier.ID, main.ID, p.Variants[0].InventoryItemID))
	alice.want(201, "POST", "/v1/purchase-orders", order).decode(t, &o)

	bob := app.staff(t, "bob", "inventory.view", "inventory.transfer", "products.view")
	for _, path := range []string{"/v1/purchase-orders", fmt.Sprintf("/v1/purchase-orders/%d", o.ID), "/v1/suppliers", "/v1/purchase-items"} {
		bob.want(403, "GET", path, "")
	}
	path := fmt.Sprintf("/v1/transfers/%d", *o.TransferID)
	var tr arrival
	bob.want(200, "GET", path, "").decode(t, &tr)
	receive := fmt.Sprintf(`{"key":"%s","items":[{"lineId":%d,"quantity":2}]}`, uuid.New(), tr.Lines[0].ID)
	if body := bob.want(200, "POST", path+"/receive", receive).body; strings.Contains(body, "12345") || !strings.Contains(body, `"costAfter":null`) {
		t.Errorf("Bob sees %s", body)
	}
	if body := alice.want(200, "GET", path, "").body; !strings.Contains(body, `"costAfter":12345`) {
		t.Errorf("Alice sees %s", body)
	}

	carol := app.staff(t, "carol", "purchases.view", "costs.view", "inventory.view", "products.view")
	carol.want(200, "GET", "/v1/purchase-orders", "")
	carol.want(403, "POST", "/v1/purchase-orders", order)
	carol.want(403, "POST", "/v1/suppliers", `{"name":"T"}`)
	carol.want(403, "GET", "/v1/purchase-items", "")
}
