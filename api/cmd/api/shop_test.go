package main

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/demo"
	"github.com/vanthao03596/bodego/api/internal/store"
)

type ref struct{ ID int64 }

type orderDetail struct {
	ID                                               int64
	Number                                           string
	FinancialStatus, FulfillmentStatus, ReturnStatus string
	Total, CurrentTotal, Paid, Refunded, Balance     int64
	Expected, ArrivedDue                             int64
	CustomerID                                       *int64
	Channel                                          *string
	CancelledAt                                      *string
	Note, Phone, DeliveryStatus                      string
	ShippingAddress, BillingAddress                  map[string]string
	Lines                                            []struct {
		ID, Quantity, Removed, Discount int64
	}
	FulfillmentOrders []struct {
		ID             int64
		Location       string
		DeliveryMethod string
		Movable        bool
		Parcel         *int64
		Due            int64
		Lines          []struct{ ID, Remaining, Worth int64 }
		Coming         []struct {
			TransferID, Quantity, Missing int64
			From                          string
		}
	}
	Fulfillments []struct {
		ID             int64
		TrackingNumber string
		DeliveryStatus string
		Cancellable    bool
		Parcel         *int64
		Due            int64
		Lines          []struct{ Quantity, Returned int64 }
	}
	Returns []struct {
		ID, Value      int64
		Status         string
		ExchangeSentAt *time.Time
		Lines          []struct{ ID, Quantity, Received int64 }
		Exchange       []struct {
			VariantID, Quantity, UnitPrice, Total int64
			Location                              *string
		}
	}
	Events []struct {
		Type  string
		Actor *string
	}
}

type quoteBody struct {
	Subtotal, DiscountTotal, ShippingTotal, TaxTotal, Total int64
	NeedsShipping, OneLocation                              bool
	Lines                                                   []struct{ Available *int64 }
	Codes                                                   []struct {
		Code, Reason string
		Applied      bool
	}
	ShippingOptions []struct{ MethodID, Price int64 }
}

const product = `{"title":"Tee","handle":"tee","status":"active","attributes":{"material":"Cotton"},
	"options":[{"name":"Size","values":["M","L"]}],
	"variants":[
		{"optionValues":["M"],"price":100000,"sku":"TEE-M","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false,"weightG":200},
		{"optionValues":["L"],"price":120000,"sku":"TEE-L","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false,"weightG":220}],
	"channels":[]}`

type productDetail struct {
	ID       int64
	Title    string
	Variants []struct {
		ID, InventoryItemID, Price int64
		Title, SKU                 string
		Available                  int64
	}
}

// openShop logs Alice in to a shop with one product, 10 M in stock and one
// shipping method for 30,000.
func openShop(t *testing.T) (*browser, productDetail, ref) {
	t.Helper()
	return openShopIn(t, newTestApp(t))
}

func openShopIn(t *testing.T, app *testApp) (*browser, productDetail, ref) {
	t.Helper()
	b := app.login(t, "alice")
	var p productDetail
	b.want(201, "POST", "/v1/products", product).decode(t, &p)
	var location ref
	b.want(201, "POST", "/v1/locations", `{"name":"Main","priority":1}`).decode(t, &location)
	b.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", p.Variants[0].InventoryItemID),
		fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":10,"reason":"received"}`, uuid.New(), location.ID))
	b.want(201, "POST", "/v1/shipping-zones", `{"name":"VN","regions":[{"country":"VN","city":"*"}],
		"methods":[{"name":"Standard","active":true,"rateBasis":"flat","freeFrom":null,"minDays":1,"maxDays":3,"rates":[{"fromValue":0,"price":30000}]}]}`)
	return b, p, location
}

func draft(variant, quantity, method int64, codes string) string {
	return fmt.Sprintf(`{"email":"Buyer@example.com","phone":"0901234567","address":{"first_name":"A","last_name":"B","address1":"1 X","city":"HN","country":"VN"},
		"lines":[{"variantId":%d,"quantity":%d}],"codes":[%s],"shippingMethodId":%d,"paymentMethod":"cod","note":"call first"}`, variant, quantity, codes, method)
}

// placeOrder creates an order the way the page does: ask the price, then place it.
func placeOrder(t *testing.T, b *browser, variant, quantity int64) orderDetail {
	t.Helper()
	path := "/v1/draft-orders/" + uuid.New().String()
	var q quoteBody
	b.want(200, "PUT", path, strings.Replace(draft(variant, quantity, 0, ""), `"shippingMethodId":0`, `"shippingMethodId":null`, 1)).decode(t, &q)
	if !q.NeedsShipping || len(q.ShippingOptions) != 1 {
		t.Fatalf("first quote: %+v", q)
	}
	b.want(200, "PUT", path, draft(variant, quantity, q.ShippingOptions[0].MethodID, "")).decode(t, &q)
	b.want(409, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total-1))
	var o, again orderDetail
	b.want(201, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total)).decode(t, &o)
	b.want(201, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total)).decode(t, &again)
	if o.ID != again.ID || o.Total != q.Total {
		t.Fatalf("quote %+v, order %+v, again %+v", q, o, again)
	}
	b.want(409, "PUT", path, draft(variant, 1, q.ShippingOptions[0].MethodID, ""))
	return o
}

func TestShippingFindsCityHoweverItIsWritten(t *testing.T) {
	b, p, _ := openShop(t)
	b.want(201, "POST", "/v1/shipping-zones", `{"name":"City","regions":[{"country":"VN","city":"Hồ Chí Minh"}],
		"methods":[{"name":"Local","active":true,"rateBasis":"flat","freeFrom":null,"minDays":1,"maxDays":1,"rates":[{"fromValue":0,"price":15000}]}]}`)
	for city, price := range map[string]int64{
		"Hồ Chí Minh": 15_000, "TP.HCM": 15_000, "tp. hồ chí minh": 15_000, "Thanh pho Ho Chi Minh": 15_000, "Sài Gòn": 15_000,
		"Hà Nội": 30_000, "": 30_000,
	} {
		body := strings.Replace(draft(p.Variants[0].ID, 1, 0, ""), `"shippingMethodId":0`, `"shippingMethodId":null`, 1)
		body = strings.Replace(body, `"city":"HN"`, fmt.Sprintf(`"city":%q`, city), 1)
		var q quoteBody
		b.want(200, "PUT", "/v1/draft-orders/"+uuid.New().String(), body).decode(t, &q)
		if len(q.ShippingOptions) != 1 || q.ShippingOptions[0].Price != price {
			t.Errorf("%q: %+v", city, q.ShippingOptions)
		}
	}
}

func TestOrderFromDraftToRefund(t *testing.T) {
	b, p, location := openShop(t)
	o := placeOrder(t, b, p.Variants[0].ID, 3)
	if o.Total != 360_000 || o.FinancialStatus != "pending" || o.FulfillmentStatus != "unfulfilled" || o.CustomerID == nil { // 300,000 + 10% + 30,000
		t.Fatalf("placed: %+v", o)
	}
	path := fmt.Sprintf("/v1/orders/%d", o.ID)

	// One of the three can't be sent. The rest is paid, twice by accident.
	line := o.FulfillmentOrders[0].Lines[0].ID
	b.act(&o, "/removals", `{"key":"%s","items":[{"fulfillmentOrderLineId":%d,"quantity":1}],"restock":true,"reason":"customer"}`, uuid.New(), line)
	if o.CurrentTotal != 250_000 || o.Lines[0].Removed != 1 {
		t.Fatalf("after the removal: %+v", o)
	}
	pay := fmt.Sprintf(`{"key":"%s","amount":250000,"gateway":"cash"}`, uuid.New())
	b.act(&o, "/payments", "%s", pay)
	b.act(&o, "/payments", "%s", pay)
	if o.Paid != 250_000 || o.Balance != 0 || o.FinancialStatus != "paid" {
		t.Fatalf("after paying: %+v", o)
	}
	b.want(409, "POST", path+"/payments", strings.Replace(pay, "250000", "1000", 1))

	for _, parcel := range []string{"X1", "X2"} {
		b.act(&o, "/fulfillments", `{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":1}],"carrier":"GHN","trackingNumber":"%s"}`,
			uuid.New(), o.FulfillmentOrders[0].ID, line, parcel)
	}
	if o.FulfillmentStatus != "fulfilled" || o.FulfillmentOrders[0].Lines[0].Remaining != 0 {
		t.Fatalf("after shipping: %+v", o)
	}
	b.want(409, "POST", path+"/cancel", `{"reason":"customer","restock":true}`)

	b.act(&o, "/returns", `{"key":"%s","items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"too_small"}],"shippingFee":0}`,
		uuid.New(), o.Fulfillments[0].ID, line)
	returned := fmt.Sprintf("/returns/%d", o.Returns[0].ID)
	b.act(&o, returned+"/receipts", `{"key":"%s","locationId":%d,"items":[{"returnLineId":%d,"quantity":1,"restock":true}]}`,
		uuid.New(), location.ID, o.Returns[0].Lines[0].ID)
	if o.Balance != 110_000 || o.Returns[0].Status != "closed" || o.Lines[0].Removed != 1 {
		t.Fatalf("after the return: %+v", o)
	}
	if o.Fulfillments[0].Lines[0].Returned != 1 || o.Fulfillments[1].Lines[0].Returned != 0 {
		t.Fatalf("returned from the other parcel: %+v", o.Fulfillments)
	}

	// A return of one order can't be reached through another.
	other := placeOrder(t, b, p.Variants[0].ID, 1)
	b.want(404, "POST", fmt.Sprintf("/v1/orders/%d%s/close", other.ID, returned), "")

	b.act(&o, "/refunds", `{"key":"%s","amount":110000,"keepOwing":false}`, uuid.New())
	if o.Refunded != 110_000 || o.Balance != 0 {
		t.Fatalf("after the refund: %+v", o)
	}
	b.want(422, "POST", path+"/refunds", fmt.Sprintf(`{"key":"%s","amount":999999,"keepOwing":false}`, uuid.New()))
	for _, e := range o.Events {
		if e.Type != "order_placed" && (e.Actor == nil || *e.Actor == "") {
			t.Errorf("nobody is named for %s", e.Type)
		}
	}

	b.act(&o, "/archive", `{"archived":true}`)
	var list struct{ Total int }
	b.want(200, "GET", "/v1/orders?state=archived&financial=partially_refunded&fulfillment=fulfilled&q=buyer", "").decode(t, &list)
	if list.Total != 1 {
		t.Errorf("found %d archived orders", list.Total)
	}

	b.want(200, "GET", fmt.Sprintf("/v1/products/%d", p.ID), "").decode(t, &p)
	if p.Variants[0].Available != 8 { // 10, one with the customer, one in the other order.
		t.Errorf("available = %d", p.Variants[0].Available)
	}
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/cancel", other.ID), `{"reason":"customer","restock":true}`).decode(t, &other)
	if other.FinancialStatus != "voided" {
		t.Errorf("after cancelling: %+v", other)
	}
}

// A draft says whether one location can send everything.
func TestDraftStock(t *testing.T) {
	b, p, _ := openShop(t)
	path := "/v1/draft-orders/" + uuid.New().String()
	quote := func(quantities ...int) quoteBody {
		t.Helper()
		var lines []string
		for i, n := range quantities {
			lines = append(lines, fmt.Sprintf(`{"variantId":%d,"quantity":%d}`, p.Variants[i].ID, n))
		}
		var q quoteBody
		b.want(200, "PUT", path, `{"paymentMethod":"cod","lines":[`+strings.Join(lines, ",")+`]}`).decode(t, &q)
		return q
	}
	if q := quote(10); !q.OneLocation || *q.Lines[0].Available != 10 {
		t.Errorf("10 of 10: %+v", q)
	}
	if q := quote(11); q.OneLocation || *q.Lines[0].Available != 10 {
		t.Errorf("11 of 10: %+v", q)
	}
	var second ref
	b.want(201, "POST", "/v1/locations", `{"name":"Second","priority":2,"pickup":true}`).decode(t, &second)
	for i, delta := range []int{4, 3} {
		b.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", p.Variants[i].InventoryItemID),
			fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":%d,"reason":"received"}`, uuid.New(), second.ID, delta))
	}
	if q := quote(11); q.OneLocation || *q.Lines[0].Available != 10 {
		t.Errorf("11 of 10 + 4: %+v", q)
	}
	if q := quote(4, 3); !q.OneLocation {
		t.Errorf("all in the second: %+v", q)
	}
	if q := quote(5, 3); q.OneLocation || *q.Lines[0].Available != 10 || *q.Lines[1].Available != 3 {
		t.Errorf("in two places: %+v", q)
	}
	// Only what's there can be collected there.
	var q quoteBody
	b.want(200, "PUT", path, fmt.Sprintf(`{"paymentMethod":"cash","pickupLocationId":%d,"lines":[{"variantId":%d,"quantity":5}]}`, second.ID, p.Variants[0].ID)).decode(t, &q)
	if q.OneLocation || *q.Lines[0].Available != 4 {
		t.Errorf("5 of 4 at the counter: %+v", q)
	}
}

// Ordering, buying and moving a product refer to it. Saving it meanwhile has to
// go on, as the two could also wait for each other.
func TestSaveProductWhileItIsReferredTo(t *testing.T) {
	app := newTestApp(t)
	b, p, _ := openShopIn(t, app)
	tx, err := app.pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(t.Context()) }()
	for _, sql := range []string{`SET idle_in_transaction_session_timeout = '3s'`, `SELECT 1 FROM inventory_item FOR KEY SHARE`} { // As a foreign key does.
		if _, err := tx.Exec(t.Context(), sql); err != nil {
			t.Fatal(err)
		}
	}
	b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"options":[{"name":"Size","values":["M"]}],"variants":[
		{"id":%d,"optionValues":["M"],"price":100000,"sku":"TEE-MEDIUM","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false,"weightG":200}]}`, p.Variants[0].ID))
	if err := tx.Commit(t.Context()); err != nil {
		t.Errorf("saving the product waited: %v", err)
	}
}

func TestDraftRefusals(t *testing.T) {
	b, p, _ := openShop(t)
	path := "/v1/draft-orders/" + uuid.New().String()
	var q quoteBody
	b.want(200, "PUT", path, draft(p.Variants[0].ID, 11, 1, `"NOPE"`)).decode(t, &q)
	if len(q.Codes) != 1 || q.Codes[0].Applied || q.Codes[0].Reason != "NOT_FOUND" {
		t.Errorf("codes = %+v", q.Codes)
	}
	b.says(409, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total), "đủ hàng")
	b.want(422, "PUT", path, `{"lines":[],"paymentMethod":"cod"}`)
	b.want(422, "PUT", path, strings.Replace(draft(p.Variants[0].ID, 1, 1, ""), "0901234567", "12", 1))
	b.want(404, "POST", "/v1/draft-orders/"+uuid.New().String()+"/place", `{"total":1}`)

	// An order needs a way to reach the customer.
	noContact := strings.NewReplacer("Buyer@example.com", "", "0901234567", "").Replace(draft(p.Variants[0].ID, 1, 1, ""))
	b.want(200, "PUT", path, noContact).decode(t, &q)
	b.want(422, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total))
}

func TestProducts(t *testing.T) {
	b, p, _ := openShop(t)
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	if p.Variants[0].Title != "M" || p.Variants[1].SKU != "TEE-L" {
		t.Errorf("created %+v", p)
	}
	b.says(409, "POST", "/v1/products", product, `"location":"body.handle"`)
	// Each combination once, and one value for every option.
	for _, variants := range []string{`[]`, `[{"optionValues":["M"],"price":1,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false},
		{"optionValues":["M"],"price":1,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false}]`} {
		b.want(422, "POST", "/v1/products", fmt.Sprintf(`{"title":"X","handle":"x","status":"draft","options":[{"name":"Size","values":["M"]}],"variants":%s}`, variants))
	}

	// A change of the title alone leaves the variants as they are.
	var after productDetail
	b.want(200, "PATCH", path, `{"title":"Tee 2"}`).decode(t, &after)
	if after.Title != "Tee 2" || len(after.Variants) != 2 || after.Variants[0].ID != p.Variants[0].ID || after.Variants[0].Available != 10 {
		t.Errorf("after the title: %+v", after)
	}

	// Drop L, add a color; M keeps its identity and its stock.
	b.want(200, "PATCH", path, fmt.Sprintf(`{"options":[{"name":"Size","values":["M"]},{"name":"Color","values":["Red","Blue"]}],"variants":[
		{"id":%d,"optionValues":["M","Red"],"price":110000,"sku":"TEE-M","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false},
		{"optionValues":["M","Blue"],"price":110000,"sku":"TEE-L","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false}]}`, p.Variants[0].ID)).decode(t, &after)
	if len(after.Variants) != 2 || after.Variants[0].ID != p.Variants[0].ID || after.Variants[0].Available != 10 || after.Variants[1].Title != "M / Blue" {
		t.Errorf("after the options: %+v", after)
	}

	b.want(204, "DELETE", path, "")
	b.want(404, "GET", path, "")
}

func TestProductSaveFailsInOrder(t *testing.T) {
	app := newTestApp(t)
	b := app.login(t, "alice")
	variant := func(size, sku string, more string) string {
		return fmt.Sprintf(`{"optionValues":[%q],"price":1000,"sku":%q,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false%s}`, size, sku, more)
	}
	body := func(handle string, variants ...string) string {
		return fmt.Sprintf(`{"title":"A","handle":%q,"options":[{"name":"Size","values":["S","M","L"]}],"variants":[%s]}`, handle, strings.Join(variants, ","))
	}
	const stock = `,"initialStock":5`
	// Nowhere to put the stock, in a variant before the one with a taken SKU, and after it.
	b.says(422, "POST", "/v1/products", body("a", variant("S", "A", stock), variant("M", "B", ""), variant("L", "B", "")), "Hãy thêm một địa điểm")
	b.says(409, "POST", "/v1/products", body("a", variant("S", "A", ""), variant("M", "A", ""), variant("L", "B", stock)), "SKU")

	b.want(201, "POST", "/v1/locations", `{"name":"Main","priority":1}`)
	var p productDetail
	b.want(201, "POST", "/v1/products", body("a", variant("S", "A", stock), variant("M", "B", ""), variant("L", "C", `,"initialStock":7`))).decode(t, &p)
	if v := p.Variants; v[0].Available != 5 || v[1].Available != 0 || v[2].Available != 7 || v[2].Title != "L" || v[2].SKU != "C" {
		t.Errorf("created: %+v", p)
	}

	path := fmt.Sprintf("/v1/products/%d", p.ID)
	id := func(i int) string { return fmt.Sprintf(`,"id":%d`, p.Variants[i].ID) }
	writer := app.staff(t, "writer", "products.view", "products.edit")
	writer.says(403, "PATCH", path, strings.Replace(body("a", variant("S", "A", id(0)), variant("XL", "D", stock), variant("M", "C", id(1)), variant("L", "C", id(2))), `"L"]`, `"L","XL"]`, 1), "nhập tồn kho")
	b.says(409, "PATCH", path, body("a", variant("S", "A", id(0)), variant("M", "A", id(1)), variant("L", "C", id(2))), "SKU")
	b.says(409, "PATCH", path, body("a", variant("S", "A", id(0)), variant("M", "B", id(1)), variant("L", "C", id(2)+`,"imageIds":["00000000-0000-4000-8000-000000000000"]`)), "Ảnh của biến thể")

	// None of that changed anything. Two swap their SKU and all change places, but keep their stock.
	var after productDetail
	b.want(200, "GET", path, "").decode(t, &after)
	if fmt.Sprint(after) != fmt.Sprint(p) {
		t.Errorf("after the errors: %+v, before: %+v", after, p)
	}
	b.want(200, "PATCH", path, body("a", variant("L", "A", id(2)), variant("M", "B", id(1)), variant("S", "C", id(0)))).decode(t, &after)
	for i, want := range []struct {
		sku       string
		available int64
	}{{"A", 7}, {"B", 0}, {"C", 5}} {
		if v := after.Variants[i]; v.ID != p.Variants[2-i].ID || v.SKU != want.sku || v.Available != want.available {
			t.Errorf("after the swap: %+v", after)
		}
	}
}

func TestProductBatch(t *testing.T) {
	b, p, _ := openShop(t)
	var other productDetail
	b.want(201, "POST", "/v1/products", strings.NewReplacer(`"tee"`, `"cap"`, `"TEE-M"`, `"CAP-M"`, `"TEE-L"`, `"CAP-L"`).Replace(product)).decode(t, &other)
	var category, channel ref
	b.want(201, "POST", "/v1/categories", `{"name":"Tops"}`).decode(t, &category)
	b.want(201, "POST", "/v1/channels", `{"name":"Fair"}`).decode(t, &channel)
	change := func(status int, fields string) (out struct{ Changed int }) {
		t.Helper()
		res := b.want(status, "POST", "/v1/products/batch", fmt.Sprintf(`{"productIds":[%d,%d,999999],%s}`, p.ID, other.ID, fields))
		if status == 200 {
			res.decode(t, &out)
		}
		return out
	}
	found := func(query string, want int) {
		t.Helper()
		var list struct{ Total int }
		b.want(200, "GET", "/v1/products?"+query, "").decode(t, &list)
		if list.Total != want {
			t.Errorf("%s finds %d products", query, list.Total)
		}
	}
	inCategory, onChannel := fmt.Sprintf("status=archived&categoryId=%d", category.ID), fmt.Sprintf("channelId=%d", channel.ID)

	if out := change(200, fmt.Sprintf(`"status":"archived","categoryId":%d`, category.ID)); out.Changed != 2 {
		t.Errorf("changed %d", out.Changed)
	}
	found(inCategory, 2)
	b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"channels":[{"channelId":%d,"publishAt":"2100-01-01T00:00:00Z"}]}`, channel.ID))
	change(200, fmt.Sprintf(`"addChannelId":%d`, channel.ID))
	found(onChannel, 2)
	var planned struct{ Channels []struct{ PublishAt string } }
	b.want(200, "GET", fmt.Sprintf("/v1/products/%d", p.ID), "").decode(t, &planned)
	if planned.Channels[0].PublishAt > "2100" {
		t.Errorf("still planned: %+v", planned)
	}
	change(200, fmt.Sprintf(`"removeChannelId":%d`, channel.ID))
	found(onChannel, 0)
	found(inCategory, 2) // The rest stays as it is.
	change(200, `"categoryId":null`)
	found(inCategory, 0)

	// Each product has its own entry in the log, and only when it changed.
	logged := func() (n int) {
		t.Helper()
		var log struct{ Total int }
		b.want(200, "GET", "/v1/activity?subject=products", "").decode(t, &log)
		return log.Total
	}
	b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"draft"}`)
	was := logged()
	change(200, `"status":"draft"`)
	if n := logged() - was; n != 1 {
		t.Errorf("%d new entries in the log, want 1", n)
	}

	change(422, `"status":"gone"`)
	change(422, `"status":null`)
	change(409, `"status":"active","categoryId":999999`)
	found("status=active", 0)
}

// A bulk change of many products takes seconds. Customers can order them in the
// meantime, while other changes to the same products wait their turn.
func TestOrderDuringProductBatch(t *testing.T) {
	b, p, _ := openShop(t)
	var category, channel ref
	b.want(201, "POST", "/v1/categories", `{"name":"Tops"}`).decode(t, &category)
	b.want(201, "POST", "/v1/channels", `{"name":"Fair"}`).decode(t, &channel)
	product := fmt.Sprintf("/v1/products/%d", p.ID)

	for i, change := range []struct{ name, fields string }{
		{"category", fmt.Sprintf(`"categoryId":%d`, category.ID)},
		{"add channel", fmt.Sprintf(`"addChannelId":%d`, channel.ID)},
		{"remove channel", fmt.Sprintf(`"removeChannelId":%d`, channel.ID)},
		{"status", `"status":"archived"`}, // Last: it can't be ordered after this.
	} {
		t.Run(change.name, func(t *testing.T) {
			b := &browser{t: t, app: b.app, c: b.c}
			// Holds up the bulk change at its last step, the job that rebuilds the collections. A connection
			// of its own leaves those of the pool to the API.
			conn, err := pgx.ConnectConfig(t.Context(), b.app.pool.Config().ConnConfig)
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = conn.Close(context.Background()) }()
			tx, err := conn.Begin(t.Context())
			if err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec(t.Context(), `LOCK TABLE river_job IN EXCLUSIVE MODE`); err != nil {
				t.Fatal(err)
			}
			// waiting returns once so many requests wait for a lock.
			waiting := func(want int) {
				t.Helper()
				for range 200 {
					if get[int](t, b.app, `SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`) == want {
						return
					}
					time.Sleep(25 * time.Millisecond)
				}
				t.Fatalf("never %d requests that wait", want)
			}

			body := fmt.Sprintf(`{"productIds":[%d],%s}`, p.ID, change.fields)
			var wait sync.WaitGroup
			defer wait.Wait()
			defer func() { _ = tx.Rollback(context.Background()) }()
			var first, second, edit atomic.Int64
			wait.Go(func() { first.Store(int64(b.do("POST", "/v1/products/batch", body).status)) })
			waiting(1)

			placeOrder(t, b, p.Variants[0].ID, 1)

			wait.Go(func() { second.Store(int64(b.do("POST", "/v1/products/batch", body).status)) })
			waiting(2)
			wait.Go(func() { edit.Store(int64(b.do("PATCH", product, `{"title":"`+change.name+`"}`).status)) })
			waiting(3)
			if first.Load() != 0 || second.Load() != 0 || edit.Load() != 0 {
				t.Errorf("done before the first bulk change: %d %d %d", first.Load(), second.Load(), edit.Load())
			}
			if err := tx.Rollback(t.Context()); err != nil {
				t.Fatal(err)
			}
			wait.Wait()
			if first.Load() != 200 || second.Load() != 200 || edit.Load() != 200 {
				t.Errorf("answers: %d %d %d", first.Load(), second.Load(), edit.Load())
			}
			// The second bulk change looked after the first one was done, so it had nothing left to change.
			logged := get[int](t, b.app, `SELECT count(*) FROM activity WHERE action = 'update' AND subject = 'products'`)
			if want := 2 * (i + 1); logged != want {
				t.Errorf("logged %d changes, want %d: each time one of the bulk changes and the title", logged, want)
			}
		})
	}
}

func TestCollections(t *testing.T) {
	b, p, _ := openShop(t)
	type collection struct {
		ID, Total int64
		Products  []ref
	}
	var c collection
	b.want(201, "POST", "/v1/collections", `{"title":"Cotton","handle":"cotton","matchType":"all",
		"conditions":[{"field":"attribute","attributeKey":"material","relation":"eq","value":"Cotton"}],"includedIds":[],"excludedIds":[]}`).decode(t, &c)
	if c.Total != 1 || c.Products[0].ID != p.ID {
		t.Errorf("created %+v", c)
	}
	path := fmt.Sprintf("/v1/collections/%d", c.ID)
	var other productDetail
	b.want(201, "POST", "/v1/products", strings.NewReplacer(`"tee"`, `"tee-2"`, "TEE-", "TEE2-").Replace(product)).decode(t, &other)
	b.want(200, "PATCH", path, fmt.Sprintf(`{"includedIds":[%d],"order":[%d,%d]}`, other.ID, other.ID, p.ID)).decode(t, &c)
	b.want(200, "PATCH", path, `{"title":"Cotton things"}`).decode(t, &c)
	if c.Total != 2 || c.Products[0].ID != other.ID {
		t.Errorf("after moving a product up: %+v", c)
	}
	b.want(200, "PATCH", path, fmt.Sprintf(`{"includedIds":[],"excludedIds":[%d,%d]}`, p.ID, other.ID)).decode(t, &c)
	if c.Total != 0 {
		t.Errorf("after excluding: %+v", c)
	}
	b.want(422, "PATCH", path, `{"conditions":[{"field":"price","relation":"gt","value":"cheap"}]}`)
	b.want(204, "DELETE", path, "")
}

// Saving products queues work for those products only, and nothing when it fails.
func TestCollectionJobs(t *testing.T) {
	b, p, _ := openShop(t)
	var other productDetail
	b.want(201, "POST", "/v1/products", strings.NewReplacer(`"tee"`, `"tee-2"`, "TEE-", "TEE2-").Replace(product)).decode(t, &other)
	b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"title":"Hat"}`)
	b.want(409, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"handle":"tee-2"}`)
	b.want(200, "POST", "/v1/products/batch", fmt.Sprintf(`{"productIds":[%d,%d,999999],"status":"draft"}`, other.ID, p.ID))
	b.want(409, "POST", "/v1/products/batch", fmt.Sprintf(`{"productIds":[%d],"categoryId":999999}`, p.ID))
	rows, err := b.app.pool.Query(t.Context(), `SELECT args->>'productIds' FROM river_job WHERE kind = 'collections_rebuild' ORDER BY id`)
	if err != nil {
		t.Fatal(err)
	}
	got, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	want := []string{fmt.Sprintf("[%d]", p.ID), fmt.Sprintf("[%d]", other.ID), fmt.Sprintf("[%d]", p.ID), fmt.Sprintf("[%d, %d]", p.ID, other.ID)}
	if !slices.Equal(got, want) {
		t.Errorf("jobs for %q, want %q", got, want)
	}
}

func TestDiscounts(t *testing.T) {
	b, p, _ := openShop(t)
	var d struct {
		ID     int64
		Status string
		Codes  []string
	}
	b.want(201, "POST", "/v1/discounts", `{"title":"Ten","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,
		"getsAll":true,"codes":["TEN"],"startsAt":"2020-01-01T00:00:00Z"}`).decode(t, &d)
	if d.Status != "active" || len(d.Codes) != 1 {
		t.Errorf("created %+v", d)
	}
	b.want(409, "POST", "/v1/discounts", `{"title":"Ten","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,
		"getsAll":true,"codes":["ten"],"startsAt":"2020-01-01T00:00:00Z"}`)

	path := "/v1/draft-orders/" + uuid.New().String()
	var q quoteBody
	b.want(200, "PUT", path, draft(p.Variants[0].ID, 2, 1, `"ten"`)).decode(t, &q)
	if q.DiscountTotal != 20_000 || !q.Codes[0].Applied {
		t.Errorf("quote %+v", q)
	}
	b.want(201, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total))

	discount := fmt.Sprintf("/v1/discounts/%d", d.ID)
	b.want(409, "DELETE", discount, "")
	b.want(200, "POST", discount+"/end", "").decode(t, &d)
	if d.Status != "expired" {
		t.Errorf("after ending: %+v", d)
	}
}

func TestCustomers(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	var g ref
	b.want(201, "POST", "/v1/customer-groups", `{"name":"VIP"}`).decode(t, &g)
	var c struct {
		ID       int64
		Email    *string
		Phone    *string
		GroupIDs []int64
	}
	b.want(201, "POST", "/v1/customers", fmt.Sprintf(`{"firstName":"An","phone":"0901 234 567","groupIds":[%d]}`, g.ID)).decode(t, &c)
	if c.Phone == nil || *c.Phone != "+84901234567" || len(c.GroupIDs) != 1 || c.Email != nil {
		t.Errorf("created %+v", c)
	}
	b.says(409, "POST", "/v1/customers", `{"firstName":"B","phone":"+84901234567"}`, "body.phone")
	path := fmt.Sprintf("/v1/customers/%d", c.ID)
	var book struct {
		Addresses []struct{ City string }
	}
	b.want(200, "PATCH", path, `{"addresses":[{"city":"Huế","country":"VN"},{},{"city":"Vinh"}]}`).decode(t, &book)
	if len(book.Addresses) != 2 || book.Addresses[0].City != "Huế" || book.Addresses[1].City != "Vinh" {
		t.Errorf("addresses: %+v", book)
	}
	b.want(200, "PATCH", path, `{"email":"an@example.com","phone":null}`).decode(t, &c)
	if c.Phone != nil || c.Email == nil {
		t.Errorf("changed %+v", c)
	}
	b.want(204, "DELETE", path, "")
	b.want(204, "DELETE", fmt.Sprintf("/v1/customer-groups/%d", g.ID), "")
}

func TestStockCannotGoBelowZero(t *testing.T) {
	b, p, location := openShop(t)
	path := fmt.Sprintf("/v1/inventory/%d", p.Variants[0].InventoryItemID)
	b.want(422, "POST", path+"/adjustments", fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":-11,"reason":"damaged"}`, uuid.New(), location.ID))
	b.want(409, "DELETE", fmt.Sprintf("/v1/locations/%d", location.ID), "")
}

func TestCountStock(t *testing.T) {
	b, p, location := openShop(t)
	item := p.Variants[0].InventoryItemID
	count := func(key string, was, counted int) string {
		t.Helper()
		var out struct {
			Results []struct {
				ID    int64
				Error *string
			}
		}
		b.want(200, "POST", "/v1/inventory/counts", fmt.Sprintf(`{"key":"%s","locationId":%d,"reason":"correction","items":[{"id":%d,"was":%d,"counted":%d}]}`,
			key, location.ID, item, was, counted)).decode(t, &out)
		if len(out.Results) != 1 || out.Results[0].ID != item {
			t.Fatalf("results: %+v", out)
		}
		if out.Results[0].Error == nil {
			return ""
		}
		return *out.Results[0].Error
	}
	onHand := func() int64 {
		var s struct{ Levels []struct{ OnHand int64 } }
		b.want(200, "GET", fmt.Sprintf("/v1/inventory/%d", item), "").decode(t, &s)
		return s.Levels[0].OnHand
	}

	key := uuid.New().String()
	for range 2 { // Sending it again changes nothing and says the same.
		if message := count(key, 10, 7); message != "" || onHand() != 7 {
			t.Errorf("%d on hand, %q", onHand(), message)
		}
	}
	if message := count(uuid.New().String(), 10, 12); !strings.Contains(message, "đổi thành 7") || onHand() != 7 {
		t.Errorf("an old count: %d on hand, %q", onHand(), message)
	}
	if message := count(uuid.New().String(), 7, 0); message != "" || onHand() != 0 {
		t.Errorf("nothing left: %d on hand, %q", onHand(), message)
	}
}

// demoShop is the API with the example shop in it. Filling it takes seconds, one order after the
// other, so its tests are a few large ones: more than one, or they would hold up all the others.
func demoShop(t *testing.T) (*testApp, *browser) {
	t.Helper()
	app := newTestApp(t)
	app.taxes(t, 1000, true)
	if err := demo.Fill(t.Context(), app.pool, &store.Store{DB: app.pool}); err != nil {
		t.Fatal(err)
	}
	return app, app.login(t, "alice")
}

// leaveGaps gives the orders what real ones have: one line in five orders without a cost, like those
// from before costs were kept, orders without a channel or city, and one city written in two ways.
func (a *testApp) leaveGaps(t *testing.T) {
	t.Helper()
	a.exec(t, `
		UPDATE order_line SET unit_cost = NULL WHERE id IN (SELECT min(id) FROM order_line WHERE order_id % 5 = 0 GROUP BY order_id);
		UPDATE orders SET channel_id = CASE WHEN id % 7 <> 0 THEN channel_id END,
			shipping_address = CASE id % 7 WHEN 0 THEN NULL WHEN 1 THEN shipping_address || '{"city":"TP.HCM"}' WHEN 2 THEN shipping_address || '{"city":"Hồ Chí Minh"}' ELSE shipping_address END`)
}

func TestDemoShop(t *testing.T) {
	app, b := demoShop(t)
	if err := demo.Fill(t.Context(), app.pool, &store.Store{DB: app.pool}); err != demo.ErrNotEmpty { //nolint:errorlint // Returned as is.
		t.Errorf("second time: %v", err)
	}
	if left := b.want(200, "GET", "/v1/translations?language=en", "").body; strings.Count(left, `"count":0}`) != 8 {
		t.Errorf("the example shop isn't all in English: %s", left)
	}
	type summary struct {
		Sales, Orders struct{ Current, Previous int64 }
		Profit        *struct{ Current, Sales, UnknownCost int64 }
		Breakdown     struct{ Goods, Discounts, Returns, Shipping, Tax, Adjustments, Total int64 }
		Points        []struct {
			Date, Until                  string
			Hour                         *int
			Sales, Orders, PreviousSales int64
		}
		Channels    []struct{ ID, Sales, Orders int64 }
		BestSellers []struct {
			ImageID *string
			Profit  *int64
		}
		Returning, Refused, Returned struct{ Count, Of struct{ Current int64 } }
	}
	// Each number on the to-do list opens a list with exactly that many rows.
	var todo struct {
		Orders struct {
			ToShip, LateToShip, Unpaid, DeliveredUnpaid, Owed, OpenReturns, RefusedReturns, AskedReturns, AbandonedCarts int
			LateUntil                                                                                                    string
		}
		Stock struct {
			Low, Idle int
			IdleValue *int
		}
	}
	b.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
	// So does each tab above the orders.
	var counts struct{ Shipping, Payment, InTransit, Refund, Return int }
	b.want(200, "GET", "/v1/orders/counts", "").decode(t, &counts)
	for query, count := range map[string]int{
		"needs=shipping": counts.Shipping, "needs=payment": counts.Payment, "delivery=in_transit": counts.InTransit,
		"needs=refund": counts.Refund, "needs=return": counts.Return,
	} {
		var list struct{ Total int }
		b.want(200, "GET", "/v1/orders?"+query, "").decode(t, &list)
		if list.Total != count || count == 0 {
			t.Errorf("orders?%s has %d rows, the tab says %d", query, list.Total, count)
		}
	}
	for path, want := range map[string]int{
		"orders?needs=shipping": todo.Orders.ToShip, "orders?needs=shipping&to=" + todo.Orders.LateUntil: todo.Orders.LateToShip,
		"orders?needs=payment": todo.Orders.Unpaid, "orders?needs=payment&delivery=delivered": todo.Orders.DeliveredUnpaid,
		"orders?needs=refund": todo.Orders.Owed, "orders?needs=return": todo.Orders.OpenReturns, "orders?needs=return&delivery=refused": todo.Orders.RefusedReturns, "orders?needs=answer": todo.Orders.AskedReturns,
		"draft-orders?kind=abandoned": todo.Orders.AbandonedCarts, "inventory?low=true": todo.Stock.Low, "inventory?idle=true": todo.Stock.Idle,
	} {
		var list struct{ Total int }
		b.want(200, "GET", "/v1/"+path, "").decode(t, &list)
		if list.Total != want || want == 0 {
			t.Errorf("%s has %d rows, the dashboard says %d", path, list.Total, want)
		}
	}
	if todo.Stock.IdleValue == nil || *todo.Stock.IdleValue == 0 {
		t.Errorf("stock: %+v", todo.Stock)
	}
	for period, points := range map[string]int{
		"today": 24, "7d": 7, "30d": 30, "90d": 90, "30d&channelId=1": 30, "30d&compare=year": 30, "month": 0, "last_month": 0,
		// Longer than the shop exists, by month.
		"30d&from=" + shopDay(t, -299): 0,
	} {
		var s summary
		b.want(200, "GET", "/v1/dashboard/summary?range="+period, "").decode(t, &s)
		if points == 0 {
			points = len(s.Points)
		}
		oneDay := period == "today" || period == "month" && strings.HasSuffix(shopDay(t, 0), "-01")
		if len(s.Points) != points || (s.Points[0].Hour != nil) != oneDay {
			t.Fatalf("%s: points = %+v", period, s.Points)
		}
		var sales, orders, previous int64
		for _, p := range s.Points {
			sales, orders, previous = sales+p.Sales, orders+p.Orders, previous+p.PreviousSales
		}
		// The chart shows all of the period before; the comparison stops at this time of day.
		if sales != s.Sales.Current || orders != s.Orders.Current || previous < s.Sales.Previous && period != "last_month" {
			t.Errorf("%s: sales %d of %d, orders %d of %d, before %d of %d", period, sales, s.Sales.Current, orders, s.Orders.Current, s.Sales.Previous, previous)
		}
		if period == "30d" && (orders == 0 || s.Orders.Previous == 0 || len(s.BestSellers) < 5 || s.BestSellers[0].ImageID == nil || s.BestSellers[0].Profit == nil) {
			t.Errorf("summary = %+v", s)
		}
		if d := s.Breakdown; d.Goods-d.Discounts-d.Returns != s.Sales.Current || s.Sales.Current+d.Shipping+d.Tax-d.Adjustments != d.Total {
			t.Errorf("%s: %d in sales don't add up: %+v", period, s.Sales.Current, d)
		}
		if s.Profit == nil || s.Profit.UnknownCost == 0 && s.Profit.Sales != s.Sales.Current || s.Profit.Current > s.Profit.Sales {
			t.Errorf("%s: profit %+v of %d", period, s.Profit, s.Sales.Current)
		}
		// The numbers open a list of exactly those orders.
		channel := ""
		if _, id, ok := strings.Cut(period, "&channelId="); ok {
			channel = "&channelId=" + id
		}
		var list struct{ Total int64 }
		b.want(200, "GET", "/v1/orders?state=valid&from="+s.Points[0].Date+"&to="+s.Points[points-1].Until+channel, "").decode(t, &list)
		if list.Total != orders {
			t.Errorf("%s: %d orders in the list, %d on the dashboard", period, list.Total, orders)
		}
		var ofChannels, ordersOfChannels int64
		for _, c := range s.Channels {
			ofChannels, ordersOfChannels = ofChannels+c.Sales, ordersOfChannels+c.Orders
		}
		if one := channel != ""; !one && (ofChannels != sales || ordersOfChannels != orders) || one && (len(s.Channels) < 2 || s.Orders.Current >= ordersOfChannels) {
			t.Errorf("%s: %d of %d in %+v", period, sales, ofChannels, s.Channels)
		}
		for name, rate := range map[string]struct{ Count, Of struct{ Current int64 } }{"returning": s.Returning, "refused": s.Refused, "returned": s.Returned} {
			if rate.Count.Current > rate.Of.Current || rate.Of.Current > orders || period == "90d" && rate.Count.Current == 0 {
				t.Errorf("%s: %s %+v", period, name, rate)
			}
		}
		if period == "7d" {
			day := s.Points[3]
			b.want(200, "GET", "/v1/orders?state=valid&from="+day.Date+"&to="+day.Date, "").decode(t, &list)
			if list.Total != day.Orders {
				t.Errorf("%s: %d orders in the list, %d in the chart", day.Date, list.Total, day.Orders)
			}
		}
	}
	b.want(422, "GET", "/v1/orders?from=26/12/2026", "")
	app.leaveGaps(t)
	// These only read, so they don't wait for each other.
	for name, check := range map[string]func(*testing.T, *testApp, *browser){
		"sales": checkSalesReport, "money": checkMoneyReports, "stock": checkStockReports, "orders": checkOrderReports,
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			check(t, app, &browser{t: t, app: app, c: b.c})
		})
	}
}

func TestDemoShopLists(t *testing.T) {
	app, b := demoShop(t)
	app.leaveGaps(t)
	// Every list works with every way of sorting that the panel offers.
	for path, sorts := range map[string][]string{
		"orders": {"createdAt", "total", "customer"}, "products": {"title"}, "price-lists": {"name", "adjustmentBps"}, "channels": {"name"}, "collections": {"title"}, "customers": {"name", "createdAt", "spent"},
		"discounts": {"title", "startsAt"}, "inventory": {"product", "available"}, "transfers": {"createdAt", "expectedOn"}, "purchase-orders": {"createdAt", "expectedOn", "supplier", "total"}, "suppliers": {"name", "orderCount"}, "draft-orders": {"updatedAt", "customer", "subtotal"}, "categories": {"name"}, "customer-groups": {"name"}, "locations": {"name"}, "users": {"name", "email", "createdAt"},
		"reports/sales":  {"name", "orders", "quantity", "returned", "goods", "discounts", "returns", "sales", "previousSales", "cost", "profit", "margin"},
		"reports/unpaid": {"createdAt", "deliveredAt", "total", "owed"}, "reports/payments/entries": {"at", "amount"}, "reports/tax/entries": {"at", "revenue", "tax", "total"},
		"reports/stock":        {"name", "sku", "opening", "in", "out", "closing", "received", "returned", "shipped", "transferred", "adjusted", "value"},
		"reports/stock-health": {"name", "sku", "available", "incoming", "onHand", "sold", "daysLeft", "lastSoldAt", "value"},
		"reports/returns":      {"name", "orders", "cancelled", "refused", "returned", "exchanged", "cancelledGoods", "returnedGoods"},
		"reports/discounts":    {"title", "code", "orders", "products", "shipping", "amount", "sales"},
	} {
		for _, sort := range sorts {
			b.want(200, "GET", "/v1/"+path+"?sort="+sort+"&dir=desc&page=1&pageSize=10&q=a", "")
		}
	}
	checkLists(t, app, b)
	checkSearch(t, b)
	checkRandomLists(t, app, b)
	checkListSnapshot(t, app, b)
}
