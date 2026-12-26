package main

import (
	"fmt"
	"strings"
	"testing"
	"uuid"
)

func (a *testApp) allow(t *testing.T, role string, permissions ...string) {
	t.Helper()
	if _, err := a.pool.Exec(t.Context(), `UPDATE staff_role SET permissions = $2 WHERE name = $1`, role, permissions); err != nil {
		t.Fatal(err)
	}
}

// Another email address hands the account over to whoever has it.
func TestChangedEmailMovesTheAccount(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	bob := app.staff(t, "bob", "orders.view")
	var me ref
	bob.want(200, "GET", "/v1/me", "").decode(t, &me)
	path := fmt.Sprintf("/v1/users/%d", me.ID)

	alice.want(200, "PATCH", path, `{"email":"BOB@example.com"}`) // The same address.
	bob.want(200, "GET", "/v1/me", "")

	if body := alice.want(200, "PATCH", path, `{"email":"carol@example.com"}`).body; !strings.Contains(body, `"invited"`) {
		t.Errorf("after the change: %s", body)
	}
	bob.want(401, "GET", "/v1/me", "")
	app.idp.LoginAs("bob")
	app.browser(t).wantLoginError("/auth/login", "no_access")
	var carol ref
	app.login(t, "carol").want(200, "GET", "/v1/me", "").decode(t, &carol)
	if carol.ID != me.ID {
		t.Errorf("Carol is %d, not %d", carol.ID, me.ID)
	}
	// The only admin can't lock everyone out with a typo.
	alice.want(409, "PATCH", "/v1/users/1", `{"email":"alcie@example.com"}`)
	alice.want(200, "GET", "/v1/me", "")
}

func TestDisablingEndsSessions(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	bob := app.staff(t, "bob", "orders.view")
	var me ref
	bob.want(200, "GET", "/v1/me", "").decode(t, &me)
	path := fmt.Sprintf("/v1/users/%d", me.ID)
	alice.want(200, "PATCH", path, `{"status":"disabled"}`)
	alice.want(200, "PATCH", path, `{"status":"active"}`)
	bob.want(401, "GET", "/v1/me", "")
	app.login(t, "bob").want(200, "GET", "/v1/me", "")
}

func TestMaskedContactsCannotBeGuessed(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	alice.want(201, "POST", "/v1/customers", `{"firstName":"Lan","phone":"0905554567"}`)
	viewer := app.staff(t, "looker", "customers.view", "orders.view")
	number := func(i int) string { return fmt.Sprintf("?q=09%04d4567", i) }
	for i := range 100 {
		viewer.want(200, "GET", "/v1/customers"+number(i), "")
	}
	for _, path := range []string{"/v1/customers", "/v1/customers/export", "/v1/orders", "/v1/draft-orders"} {
		want := 429
		if strings.HasSuffix(path, "export") {
			want = 403
		}
		viewer.want(want, "GET", path+number(555), "")
	}
	viewer.want(429, "GET", "/v1/customers?q=lan@example.com", "")
	// What they looked up before, and names, still work.
	viewer.want(200, "GET", "/v1/customers"+number(5), "")
	viewer.want(200, "GET", "/v1/customers?q=lan", "")
	for i := range 102 {
		alice.want(200, "GET", "/v1/customers"+number(i), "")
	}
	if _, err := app.pool.Exec(t.Context(), `UPDATE contact_lookup SET at = at - interval '25 hours'`); err != nil {
		t.Fatal(err)
	}
	viewer.want(200, "GET", "/v1/customers"+number(555), "")
}

func TestNotesAreHidden(t *testing.T) {
	app := newTestApp(t)
	alice, p, _ := openShopIn(t, app)
	o := placeOrder(t, alice, p.Variants[0].ID, 2)
	path := fmt.Sprintf("/v1/orders/%d", o.ID)
	alice.want(200, "PATCH", path, `{"note":"Số 5 Lý Thường Kiệt"}`)
	if _, err := app.pool.Exec(t.Context(), `UPDATE order_line SET properties = '{"note":"Khắc tên Mai, gọi 0987 111 222"}'`); err != nil {
		t.Fatal(err)
	}
	fo := o.FulfillmentOrders[0]
	alice.want(200, "POST", path+"/fulfillments", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":2}]}`, uuid.New(), fo.ID, fo.Lines[0].ID)).decode(t, &o)
	alice.want(200, "POST", path+"/returns", fmt.Sprintf(`{"key":"%s","shippingFee":0,"requested":true,"items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"other","note":"Rách tay, 1.500.000 đ, mai@example.com"}]}`,
		uuid.New(), o.Fulfillments[0].ID, fo.Lines[0].ID)).decode(t, &o)
	alice.want(200, "POST", fmt.Sprintf("%s/returns/%d/decline", path, o.Returns[0].ID), `{"reason":"Đã gọi +84987111222"}`)
	alice.want(200, "POST", path+"/payments", fmt.Sprintf(`{"key":"%s","amount":%d,"gateway":"cash"}`, uuid.New(), o.Total))
	alice.want(200, "POST", path+"/refunds", fmt.Sprintf(`{"key":"%s","amount":1000,"keepOwing":false,"reason":"Chuyển cho 0987.111.222"}`, uuid.New()))
	draftPath := "/v1/draft-orders/" + uuid.New().String()
	alice.want(200, "PUT", draftPath, strings.NewReplacer(`"shippingMethodId":0`, `"shippingMethodId":null`, "call first", "goi 0987111222").Replace(draft(p.Variants[0].ID, 1, 0, "")))

	viewer := app.staff(t, "looker", "orders.view", "export")
	for _, url := range []string{path, "/v1/orders", "/v1/orders/export", draftPath} {
		body := viewer.want(200, "GET", url, "").body
		for _, secret := range []string{"Lý Thường Kiệt", "987 111", "987111", "987.111", "mai@example"} {
			if strings.Contains(body, secret) {
				t.Errorf("%s shows %q", url, secret)
			}
		}
	}
	// What's needed to handle the product stays.
	body := viewer.want(200, "GET", path, "").body
	for _, text := range []string{"Khắc tên Mai", "Rách tay, 1.500.000 đ", "Chuyển cho"} {
		if !strings.Contains(body, text) {
			t.Errorf("%q is gone", text)
		}
	}
	var found struct{ Total int }
	viewer.want(200, "GET", "/v1/draft-orders?q=goi", "").decode(t, &found)
	if found.Total != 0 {
		t.Error("a hidden note can be searched")
	}
	alice.want(200, "GET", "/v1/draft-orders?q=goi", "").decode(t, &found)
	if found.Total != 1 {
		t.Error("an admin can't search notes")
	}
	if !strings.Contains(alice.want(200, "GET", path, "").body, "Lý Thường Kiệt") {
		t.Error("the note is hidden from an admin")
	}
}

func TestMaskedAddressIsNotSaved(t *testing.T) {
	alice := newTestApp(t).login(t, "alice")
	alice.want(422, "POST", "/v1/customers", `{"firstName":"Mai","addresses":[{"phone":"09••••5678","city":"Huế"}]}`)
	alice.want(422, "POST", "/v1/customers", `{"firstName":"Mai","addresses":[{"address1":"••••","city":"Huế"}]}`)
}

// A page that never showed the cost leaves it out, and that doesn't clear it.
func TestCostLeftOutStays(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	variant := `{"optionValues":[],"price":100,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false%s}`
	var p struct {
		ID       int64
		Variants []struct{ ID int64 }
	}
	alice.want(201, "POST", "/v1/products", `{"title":"Áo","handle":"ao","status":"active","options":[],"variants":[`+fmt.Sprintf(variant, `,"unitCost":40`)+`]}`).decode(t, &p)
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	editor := app.staff(t, "stylist", "products.view", "products.edit")
	if body := editor.want(200, "GET", path, "").body; strings.Contains(body, "unitCost") {
		t.Errorf("a hidden cost looks like none: %s", body)
	}
	app.allow(t, "stylist", "products.view", "products.edit", "costs.view")
	body := editor.want(200, "PATCH", path, `{"options":[],"variants":[`+fmt.Sprintf(variant, fmt.Sprintf(`,"id":%d`, p.Variants[0].ID))+`]}`).body
	if !strings.Contains(body, `"unitCost":40`) {
		t.Errorf("the cost is gone: %s", body)
	}
}

func TestVariantInStockNeedsDelete(t *testing.T) {
	app := newTestApp(t)
	alice, p, _ := openShopIn(t, app) // 10 M, no L.
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	only := func(i int, size string, tracked bool) string {
		return fmt.Sprintf(`{"options":[{"name":"Size","values":["%s"]}],"variants":[{"id":%d,"optionValues":["%s"],"price":1,"tracked":%t,"requiresShipping":true,"taxable":true,"oversell":false}]}`,
			size, p.Variants[i].ID, size, tracked)
	}
	editor := app.staff(t, "stylist", "products.view", "products.edit")
	editor.want(403, "PATCH", path, only(1, "L", true))
	editor.want(200, "PATCH", path, only(0, "M", false)) // L was never in stock.
	editor.want(403, "PATCH", path, `{"options":[{"name":"Size","values":["S"]}],"variants":[{"optionValues":["S"],"price":1,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false}]}`)
	alice.want(200, "PATCH", path, `{"options":[{"name":"Size","values":["S"]}],"variants":[{"optionValues":["S"],"price":1,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false}]}`)
}

func TestLogForgetsDeletedCustomers(t *testing.T) {
	alice := newTestApp(t).login(t, "alice")
	var mai, lan ref
	alice.want(201, "POST", "/v1/customers", `{"firstName":"Mai"}`).decode(t, &mai)
	alice.want(201, "POST", "/v1/customers", `{"firstName":"Lan"}`).decode(t, &lan)
	alice.want(204, "DELETE", fmt.Sprintf("/v1/customers/%d", mai.ID), "")
	body := alice.want(200, "GET", "/v1/activity", "").body
	if strings.Contains(body, "Mai") || !strings.Contains(body, "Lan") || !strings.Contains(body, `"delete"`) {
		t.Errorf("the log: %s", body)
	}
}
