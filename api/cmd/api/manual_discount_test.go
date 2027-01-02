package main

import (
	"fmt"
	"strings"
	"testing"
	"uuid"
)

// A regular customer pays less, and so does whoever takes a shirt with a scratch.
func TestManualDiscount(t *testing.T) {
	app := newTestApp(t)
	app.taxes(t, 1000, true)
	alice, p, location := openShopIn(t, app)
	m, l := p.Variants[0], p.Variants[1]
	alice.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", l.InventoryItemID), fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":5,"reason":"received"}`, uuid.New(), location.ID))
	lan, hoa := app.staff(t, "lan", "orders.view", "orders.edit", "contacts.view"), app.staff(t, "hoa", "orders.view", "orders.edit", "orders.discount", "contacts.view")

	order := func(lines, discount string) string {
		body := draft(m.ID, 1, 1, "")
		start, end := strings.Index(body, `"lines"`), strings.Index(body, `"codes"`)
		return body[:start] + fmt.Sprintf(`"lines":[%s],"discount":%s,`, lines, discount) + body[end:]
	}
	line := func(variant, quantity int64, discount string) string {
		return fmt.Sprintf(`{"variantId":%d,"quantity":%d,"discount":%s}`, variant, quantity, discount)
	}
	const scratched, regular, tenth = `{"type":"fixed","value":20000,"reason":" Scratched "}`, `{"type":"fixed","value":50000,"reason":"Regular"}`, `{"type":"percentage","value":1000}`

	// Two M, one of them scratched, and two L: 440.000.
	lines := line(m.ID, 1, scratched) + "," + line(m.ID, 1, "null") + "," + line(l.ID, 2, "null")
	path := "/v1/draft-orders/" + uuid.New().String()
	var q struct {
		quoteBody
		ManualTotal int64
		Lines       []struct{ Discount int64 }
	}
	hoa.want(200, "PUT", path, order(lines, regular)).decode(t, &q)
	if q.ManualTotal != 70_000 || q.DiscountTotal != 70_000 || q.Total != 400_000 || len(q.Lines) != 3 {
		t.Fatalf("quote: %+v", q)
	}
	var saved struct {
		Discount *struct {
			Type, Reason string
			Value        int64
		}
		Lines []struct {
			Discount *struct{ Reason string }
		}
	}
	lan.want(200, "GET", path, "").decode(t, &saved)
	if saved.Discount == nil || saved.Discount.Value != 50_000 || saved.Lines[0].Discount == nil || saved.Lines[0].Discount.Reason != "Scratched" || saved.Lines[1].Discount != nil {
		t.Fatalf("saved: %+v", saved)
	}

	// Lan may not take money off, but can finish what Hoa started. Alice, who may, saves it too, and it stays Hoa's.
	another := "/v1/draft-orders/" + uuid.New().String()
	lan.says(403, "PUT", another, order(line(m.ID, 1, "null"), regular), "bớt thêm tiền")
	lan.want(403, "PUT", another, order(line(m.ID, 1, scratched), "null"))
	lan.want(200, "PUT", path, order(lines, regular))
	lan.want(403, "PUT", path, order(lines, tenth))
	lan.want(403, "PUT", path, order(lines, strings.Replace(regular, "Regular", "Friend", 1)))
	lan.want(403, "PUT", path, order(line(m.ID, 2, scratched), regular))
	lan.want(403, "PUT", path, order(line(l.ID, 1, scratched), regular))
	lan.want(200, "PUT", path, order(lines+","+line(l.ID, 1, "null"), regular)) // An amount stays what it was.
	alice.want(200, "PUT", path, order(lines, regular))
	for _, wrong := range []string{`{"type":"percentage","value":10001}`, `{"type":"fixed","value":0}`, `{"type":"free","value":1}`} {
		hoa.want(422, "PUT", path, order(lines, wrong))
	}

	type detail struct {
		orderDetail
		DiscountTotal int64
		Discounts     []struct {
			Title  string
			Amount int64
			Staff  *string
			LineID *int64
		}
	}
	var o detail
	lan.want(201, "POST", path+"/place", `{"total":400000}`).decode(t, &o)
	if len(o.Discounts) != 2 || o.Total != 400_000 {
		t.Fatalf("order: %+v", o)
	}
	first, whole := o.Discounts[0], o.Discounts[1]
	if first.Title != "Scratched" || first.Amount != 20_000 || value(first.Staff) != "hoa" || first.LineID == nil || *first.LineID != o.Lines[0].ID ||
		whole.Title != "Regular" || whole.Amount != 50_000 || value(whole.Staff) != "hoa" || whole.LineID != nil {
		t.Errorf("discounts: %+v", o.Discounts)
	}
	// The order says what was off each line, as the draft did, with its share of what was off the whole order.
	off := int64(0)
	for i, l := range o.Lines {
		if off += l.Discount; l.Discount != q.Lines[i].Discount {
			t.Errorf("line %d: %d off, and %d in the draft", i, l.Discount, q.Lines[i].Discount)
		}
	}
	if off != 70_000 {
		t.Errorf("off all lines: %d", off)
	}

	// A percentage grows with the order, so Lan can't add to one.
	path = "/v1/draft-orders/" + uuid.New().String()
	hoa.want(200, "PUT", path, order(line(l.ID, 1, "null"), tenth))
	lan.want(403, "PUT", path, order(line(l.ID, 2, "null"), tenth))
	lan.want(200, "PUT", path, order(line(l.ID, 2, "null"), "null"))
	lan.want(403, "PUT", path, order(line(l.ID, 2, "null"), tenth))
	place(t, alice, order(line(l.ID, 1, "null"), tenth)) // 12.000 off.

	// The report has a row for each who took money off, also after they leave.
	alice.want(204, "DELETE", fmt.Sprintf("/v1/users/%d", get[int64](t, app, `SELECT id FROM users WHERE name = 'hoa'`)), "")
	var report struct {
		Items []struct {
			Title             string
			Manual, Automatic bool
			Orders, Amount    int64
		}
	}
	for _, by := range []string{"code", "discount"} {
		alice.want(200, "GET", "/v1/reports/discounts?range=7d&sort=amount&dir=desc&by="+by, "").decode(t, &report)
		if len(report.Items) != 2 || report.Items[0].Title != "hoa" || report.Items[0].Orders != 1 || report.Items[0].Amount != 70_000 || report.Items[1].Amount != 12_000 || !report.Items[1].Manual || report.Items[1].Automatic {
			t.Errorf("by %s: %+v", by, report.Items)
		}
	}
	viewer := app.staff(t, "looker", "orders.view")
	app.exec(t, `UPDATE discount_application SET title = 'Hỏi 0987111222' WHERE order_id = $1`, o.ID)
	if body := viewer.want(200, "GET", fmt.Sprintf("/v1/orders/%d", o.ID), "").body; strings.Contains(body, "0987111222") || !strings.Contains(body, "Hỏi") {
		t.Error("the reason shows a phone number, or not at all")
	}
}
