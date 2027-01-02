package main

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/order"
	"github.com/vanthao03596/bodego/api/internal/store"
)

type stockDetail struct {
	Levels []struct {
		LocationID, Available, Committed, Unavailable, OnHand, Incoming int64
	}
	Movements []struct {
		Reason     string
		TransferID *int64
	}
}

// stock checks an item's numbers at one location: available, committed, set aside, incoming.
func stock(t *testing.T, b *browser, item, location int64, want [4]int64) stockDetail {
	t.Helper()
	var s stockDetail
	b.want(200, "GET", fmt.Sprintf("/v1/inventory/%d", item), "").decode(t, &s)
	for _, l := range s.Levels {
		if l.LocationID != location {
			continue
		}
		if got := [4]int64{l.Available, l.Committed, l.Unavailable, l.Incoming}; got != want {
			t.Errorf("stock is %v, want %v", got, want)
		}
		if l.OnHand != l.Available+l.Committed+l.Unavailable {
			t.Errorf("on hand is %d in %+v", l.OnHand, l)
		}
	}
	return s
}

func place(t *testing.T, b *browser, body string) orderDetail {
	t.Helper()
	path := "/v1/draft-orders/" + uuid.New().String()
	var q quoteBody
	b.want(200, "PUT", path, body).decode(t, &q)
	var o orderDetail
	b.want(201, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total)).decode(t, &o)
	return o
}

// act does something to an order that has to work, and reads what it's like now.
func (b *browser) act(o *orderDetail, action, format string, args ...any) {
	b.t.Helper()
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d%s", o.ID, action), fmt.Sprintf(format, args...)).decode(b.t, o)
}

// ship sends some of an order's first line.
func (b *browser) ship(o *orderDetail, quantity int64) {
	b.t.Helper()
	lot := o.FulfillmentOrders[0]
	b.act(o, "/fulfillments", `{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":%d}]}`, uuid.New(), lot.ID, lot.Lines[0].ID, quantity)
}

// From an empty shop to a refunded return, only with what the panel can do.
func TestShopFromFirstProductToRefund(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	var category, location, channel, collection ref
	var p productDetail
	b.want(201, "POST", "/v1/categories", `{"name":"Shirts"}`).decode(t, &category)
	b.want(409, "POST", "/v1/categories", `{"name":"shirts"}`)
	b.want(201, "POST", "/v1/channels", `{"name":"Facebook"}`).decode(t, &channel)
	newProduct := func(handle string) string {
		return fmt.Sprintf(`{"title":"Tee","handle":%q,"status":"active","categoryId":%d,"channels":[{"channelId":%d}],"options":[],
		"variants":[{"optionValues":[],"price":100000,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false,"initialStock":10}]}`, handle, category.ID, channel.ID)
	}
	b.says(422, "POST", "/v1/products", newProduct("tee"), "địa điểm trước")
	b.want(201, "POST", "/v1/locations", `{"name":"Main","priority":1}`).decode(t, &location)
	b.want(201, "POST", "/v1/products", newProduct("tee")).decode(t, &p)
	item := p.Variants[0].InventoryItemID
	stock(t, b, item, location.ID, [4]int64{10, 0, 0, 0})

	b.want(201, "POST", "/v1/shipping-zones", `{"name":"VN","regions":[{"country":"VN","city":"*"}],
		"methods":[{"name":"Standard","active":true,"rateBasis":"flat","freeFrom":null,"minDays":1,"maxDays":3,"rates":[{"fromValue":0,"price":30000}]}]}`)
	b.want(201, "POST", "/v1/collections", fmt.Sprintf(`{"title":"Shirts","handle":"shirts","matchType":"all",
		"conditions":[{"field":"category","attributeKey":null,"relation":"eq","value":"%d"}],"includedIds":[],"excludedIds":[]}`, category.ID)).decode(t, &collection)
	b.want(409, "DELETE", fmt.Sprintf("/v1/categories/%d", category.ID), "")
	b.want(201, "POST", "/v1/discounts", fmt.Sprintf(`{"title":"Shirts","method":"code","kind":"amount_off_products","valueType":"percentage","value":1000,
		"getsAll":false,"gets":[{"type":"collection","id":%d}],"codes":["SHIRT"],"startsAt":"2020-01-01T00:00:00Z"}`, collection.ID))

	body := strings.Replace(draft(p.Variants[0].ID, 3, 1, `"SHIRT"`), `"cod"`, fmt.Sprintf(`"bank_transfer","channelId":%d`, channel.ID), 1)
	o := place(t, b, body)
	if o.Total != 327_000 || o.Channel == nil || *o.Channel != "Facebook" || o.Note != "call first" { // 300,000 - 10% + 10% tax + 30,000
		t.Fatalf("placed: %+v", o)
	}
	stock(t, b, item, location.ID, [4]int64{7, 3, 0, 0})

	path := fmt.Sprintf("/v1/orders/%d", o.ID)
	b.act(&o, "/payments", `{"key":"%s","amount":327000,"gateway":"bank_transfer"}`, uuid.New())
	line := o.FulfillmentOrders[0].Lines[0].ID
	b.ship(&o, 3)
	stock(t, b, item, location.ID, [4]int64{7, 0, 0, 0})
	if o.FinancialStatus != "paid" || o.FulfillmentStatus != "fulfilled" {
		t.Fatalf("shipped: %+v", o)
	}

	// The customer asks to send one back. Nothing can come in before that's approved.
	ask := fmt.Sprintf(`{"key":"%%s","items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"too_small"}],"shippingFee":0,"requested":true}`, o.Fulfillments[0].ID, line)
	b.act(&o, "/returns", ask, uuid.New())
	if o.ReturnStatus != "requested" {
		t.Errorf("asked: %+v", o)
	}
	b.want(200, "POST", fmt.Sprintf("%s/returns/%d/decline", path, o.Returns[0].ID), `{"reason":"worn"}`).decode(t, &o)
	b.want(409, "POST", fmt.Sprintf("%s/returns/%d/approve", path, o.Returns[0].ID), `{}`)
	b.act(&o, "/returns", ask, uuid.New())
	back := fmt.Sprintf("/returns/%d", o.Returns[1].ID)
	receipt := fmt.Sprintf(`{"key":"%s","locationId":%d,"items":[{"returnLineId":%d,"quantity":1,"restock":true}]}`, uuid.New(), location.ID, o.Returns[1].Lines[0].ID)
	b.want(409, "POST", path+back+"/receipts", receipt)
	b.act(&o, back+"/approve", `{}`)
	b.act(&o, back+"/receipts", "%s", receipt)
	b.act(&o, "/refunds", `{"key":"%s","amount":99000,"keepOwing":false}`, uuid.New())
	if o.Balance != 0 || o.Returns[0].Status != "declined" || o.Returns[1].Status != "closed" || o.FinancialStatus != "partially_refunded" {
		t.Errorf("in the end: %+v", o)
	}
	stock(t, b, item, location.ID, [4]int64{8, 0, 0, 0})
}

func TestProductGoesOnSaleOnItsDate(t *testing.T) {
	b, p, _ := openShop(t)
	channel := ref{ID: 1}
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	sell := func(at time.Time) {
		b.want(200, "PATCH", path, fmt.Sprintf(`{"channels":[{"channelId":%d,"publishAt":%q}]}`, channel.ID, at.Format(time.RFC3339)))
	}
	found := func() (list struct{ Total int }) {
		b.want(200, "GET", fmt.Sprintf("/v1/variants?channelId=%d", channel.ID), "").decode(t, &list)
		return list
	}
	order := strings.Replace(draft(p.Variants[0].ID, 1, 1, ""), `"cod"`, fmt.Sprintf(`"cod","channelId":%d`, channel.ID), 1)
	cart := "/v1/draft-orders/" + uuid.New().String()

	sell(time.Now().Add(time.Hour))
	if n := found().Total; n != 0 {
		t.Errorf("%d variants on sale too early", n)
	}
	b.want(409, "PUT", cart, order)
	b.want(200, "PUT", cart, draft(p.Variants[0].ID, 1, 1, "")) // Without a channel anything goes.
	sell(time.Now().Add(-time.Hour))
	if n := found().Total; n != 2 {
		t.Errorf("%d variants on sale", n)
	}
	b.want(200, "PUT", cart, order)
}

func TestCollectingAnOrder(t *testing.T) {
	b, p, location := openShop(t)
	pickup := fmt.Sprintf(`{"phone":"0901234567","lines":[{"variantId":%d,"quantity":%%d}],"paymentMethod":"cash","pickupLocationId":%d}`, p.Variants[0].ID, location.ID)
	b.want(422, "PUT", "/v1/draft-orders/"+uuid.New().String(), fmt.Sprintf(pickup, 1))
	b.want(200, "PATCH", fmt.Sprintf("/v1/locations/%d", location.ID), `{"pickup":true}`)
	o := place(t, b, fmt.Sprintf(pickup, 2))
	if o.Total != 220_000 || o.FulfillmentOrders[0].DeliveryMethod != "pickup" || o.ShippingAddress != nil {
		t.Errorf("placed: %+v", o)
	}
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/items", o.ID), fmt.Sprintf(`{"key":"%s","variantId":%d,"quantity":1}`, uuid.New(), p.Variants[0].ID)).decode(t, &o)
	if len(o.FulfillmentOrders) != 1 || len(o.FulfillmentOrders[0].Lines) != 2 {
		t.Errorf("the new item isn't collected with the rest: %+v", o.FulfillmentOrders)
	}

	// Nobody hands this one to a carrier along with other orders.
	b.says(200, "POST", "/v1/orders/batch/shipments", fmt.Sprintf(`{"key":"%s","items":[{"orderId":%d}]}`, uuid.New(), o.ID), "Mở đơn để giao cho khách")

	// Blocked customers can't order, also not by typing their phone number again.
	b.want(200, "PATCH", fmt.Sprintf("/v1/customers/%d", *o.CustomerID), `{"state":"disabled"}`)
	b.says(409, "PUT", "/v1/draft-orders/"+uuid.New().String(), fmt.Sprintf(pickup, 1), "bị chặn")
}

func TestChangingAPlacedOrder(t *testing.T) {
	b, p, location := openShop(t)
	o := placeOrder(t, b, p.Variants[0].ID, 1) // 100,000 + 10% + 30,000
	path := fmt.Sprintf("/v1/orders/%d", o.ID)
	b.want(200, "POST", path+"/payments", fmt.Sprintf(`{"key":"%s","amount":140000,"gateway":"cash"}`, uuid.New()))
	add := fmt.Sprintf(`{"key":"%s","variantId":%d,"quantity":2}`, uuid.New(), p.Variants[0].ID)
	b.want(200, "POST", path+"/items", add)
	b.want(200, "POST", path+"/items", add).decode(t, &o)
	if len(o.Lines) != 2 || o.Balance != -220_000 || o.FinancialStatus != "partially_paid" {
		t.Errorf("after adding, twice by accident: %+v", o)
	}
	b.want(409, "POST", path+"/items", fmt.Sprintf(`{"key":"%s","variantId":%d,"quantity":8}`, uuid.New(), p.Variants[0].ID))
	stock(t, b, p.Variants[0].InventoryItemID, location.ID, [4]int64{7, 3, 0, 0})

	b.want(200, "PATCH", path, `{"phone":"0911111111","note":"new note","shippingAddress":{"address1":"2 Y","city":"HCM","country":"VN"}}`).decode(t, &o)
	if o.Note != "new note" || o.Phone != "+84911111111" || o.ShippingAddress["address1"] != "2 Y" || o.BillingAddress["address1"] != "1 X" {
		t.Errorf("after the correction: %+v", o)
	}
	b.want(422, "PATCH", path, `{"phone":null,"email":null}`)

	b.want(200, "POST", path+"/fulfillments", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":1}],"trackingNumber":"WRONG"}`,
		uuid.New(), o.FulfillmentOrders[0].ID, o.FulfillmentOrders[0].Lines[0].ID)).decode(t, &o)
	b.want(200, "PATCH", fmt.Sprintf("%s/fulfillments/%d", path, o.Fulfillments[0].ID), `{"carrier":"GHN","trackingNumber":"RIGHT"}`).decode(t, &o)
	if o.Fulfillments[0].TrackingNumber != "RIGHT" {
		t.Errorf("tracking: %+v", o.Fulfillments)
	}
	for q, want := range map[string]int{"right": 1, "WRONG": 0} {
		var found struct {
			Items []struct{ Phone, City, Note string }
		}
		b.want(200, "GET", "/v1/orders?q="+q, "").decode(t, &found)
		if len(found.Items) != want || want == 1 && fmt.Sprint(found.Items[0]) != "{+84911111111 HCM new note}" {
			t.Errorf("searching for %s: %+v", q, found.Items)
		}
	}
	b.want(404, "PATCH", fmt.Sprintf("/v1/orders/%d/fulfillments/%d", o.ID+1, o.Fulfillments[0].ID), `{"carrier":"","trackingNumber":""}`)
}

func TestTransfersAndSetAside(t *testing.T) {
	b, p, main := openShop(t)
	var second ref
	b.want(201, "POST", "/v1/locations", `{"name":"Second","priority":2}`).decode(t, &second)
	item := p.Variants[0].InventoryItemID
	aside := func(status int, delta int) {
		t.Helper()
		b.want(status, "POST", fmt.Sprintf("/v1/inventory/%d/set-aside", item), fmt.Sprintf(`{"key":"%s","locationId":%d,"delta":%d,"reason":"quality_check"}`, uuid.New(), main.ID, delta))
	}
	aside(200, 4)
	aside(409, 7)
	aside(200, -1)
	aside(409, -4)
	stock(t, b, item, main.ID, [4]int64{7, 0, 3, 0})

	type transfer struct {
		ID     int64
		Status string
		Lines  []struct{ ID, Quantity, Received int64 }
	}
	send := func(from string, quantity int) string {
		return fmt.Sprintf(`{"key":"%s","fromLocationId":%s,"toLocationId":%d,"reference":"T","expectedOn":"2030-01-02","items":[{"inventoryItemId":%d,"quantity":%d}]}`, uuid.New(), from, second.ID, item, quantity)
	}
	from := fmt.Sprint(main.ID)
	b.want(409, "POST", "/v1/transfers", send(from, 8)) // The three set aside don't count.
	b.want(422, "POST", "/v1/transfers", send(fmt.Sprint(second.ID), 1))
	var tr transfer
	body := send(from, 5)
	b.want(201, "POST", "/v1/transfers", body).decode(t, &tr)
	b.want(201, "POST", "/v1/transfers", body)
	stock(t, b, item, main.ID, [4]int64{2, 0, 3, 0})
	stock(t, b, item, second.ID, [4]int64{0, 0, 0, 5})
	path := fmt.Sprintf("/v1/transfers/%d", tr.ID)
	receive := fmt.Sprintf(`{"key":"%s","items":[{"lineId":%d,"quantity":3}]}`, uuid.New(), tr.Lines[0].ID)
	b.want(200, "POST", path+"/receive", receive)
	b.want(200, "POST", path+"/receive", receive)
	b.want(409, "POST", path+"/receive", fmt.Sprintf(`{"key":"%s","items":[{"lineId":%d,"quantity":3}]}`, uuid.New(), tr.Lines[0].ID))
	stock(t, b, item, second.ID, [4]int64{3, 0, 0, 2})
	b.want(200, "POST", path+"/cancel", "").decode(t, &tr)
	if tr.Status != "received" || tr.Lines[0].Received != 3 {
		t.Errorf("closed: %+v", tr)
	}
	s := stock(t, b, item, main.ID, [4]int64{4, 0, 3, 0})
	if s.Movements[0].Reason != "transfer_cancelled" || s.Movements[0].TransferID == nil {
		t.Errorf("history: %+v", s.Movements[0])
	}
	stock(t, b, item, second.ID, [4]int64{3, 0, 0, 0})

	b.want(201, "POST", "/v1/transfers", send("null", 20)).decode(t, &tr)
	b.want(200, "POST", fmt.Sprintf("/v1/transfers/%d/receive", tr.ID), fmt.Sprintf(`{"key":"%s","items":[{"lineId":%d,"quantity":20}]}`, uuid.New(), tr.Lines[0].ID)).decode(t, &tr)
	if tr.Status != "received" {
		t.Errorf("from a supplier: %+v", tr)
	}
	stock(t, b, item, second.ID, [4]int64{23, 0, 0, 0})
	var list struct{ Total int }
	b.want(200, "GET", "/v1/transfers?status=received&q=second&sort=expectedOn", "").decode(t, &list)
	if list.Total != 2 {
		t.Errorf("%d transfers", list.Total)
	}
}

func TestDraftsAndAbandonedCarts(t *testing.T) {
	app := newTestApp(t)
	b, p, _ := openShopIn(t, app)
	id := uuid.New().String()
	b.want(200, "PUT", "/v1/draft-orders/"+id, draft(p.Variants[0].ID, 2, 1, ""))
	cart := uuid.New().String()
	app.exec(t, `INSERT INTO cart (id, currency, email, updated_at) VALUES ($1, 'VND', 'lost@example.com', now() - interval '2 hours')`, cart)
	app.exec(t, `INSERT INTO cart_line (cart_id, variant_id, quantity, properties) VALUES ($1, $2, 1, '{"Name":"An"}')`, cart, p.Variants[0].ID)
	for kind, want := range map[string]string{"draft": id, "abandoned": cart} {
		var list struct {
			Items []struct {
				ID       string
				Subtotal int64
			}
		}
		b.want(200, "GET", "/v1/draft-orders?kind="+kind, "").decode(t, &list)
		if len(list.Items) != 1 || list.Items[0].ID != want || list.Items[0].Subtotal == 0 {
			t.Errorf("%s: %+v", kind, list)
		}
	}
	var saved struct {
		Email string
		Draft bool
		Lines []struct {
			Quantity   int64
			Properties map[string]string
		}
	}
	b.want(200, "GET", "/v1/draft-orders/"+cart, "").decode(t, &saved)
	if saved.Draft || saved.Email != "lost@example.com" || saved.Lines[0].Properties["Name"] != "An" {
		t.Errorf("cart: %+v", saved)
	}
	// Staff can't change or delete what a customer is doing.
	b.want(409, "PUT", "/v1/draft-orders/"+cart, draft(p.Variants[0].ID, 1, 1, ""))
	b.want(404, "DELETE", "/v1/draft-orders/"+cart, "")
	b.want(204, "DELETE", "/v1/draft-orders/"+id, "")
	b.want(404, "GET", "/v1/draft-orders/"+id, "")
}

// noCatchUp is for a shop whose staff record transfers by hand.
// A price for four counts for two and two of the same product, in the list of drafts as in the draft.
func TestDraftListHasTheTotalOfTheDraft(t *testing.T) {
	app := newTestApp(t)
	b, p, _ := openShopIn(t, app)
	m := p.Variants[0].ID
	b.want(201, "POST", "/v1/price-lists", fmt.Sprintf(`{"name":"Bulk","adjustmentBps":0,"assignments":[{"channelId":null,"groupId":null,"priority":1}],"prices":[{"variantId":%d,"minQty":4,"price":70000}]}`, m))
	var draft quoteBody
	b.want(200, "PUT", "/v1/draft-orders/"+uuid.New().String(), fmt.Sprintf(`{"paymentMethod":"cod","lines":[{"variantId":%d,"quantity":2,"properties":{"note":"A"}},{"variantId":%d,"quantity":2,"properties":{"note":"B"}}]}`, m, m)).decode(t, &draft)
	var list struct{ Items []struct{ Subtotal int64 } }
	b.want(200, "GET", "/v1/draft-orders", "").decode(t, &list)
	if draft.Subtotal != 280_000 || len(list.Items) != 1 || list.Items[0].Subtotal != draft.Subtotal {
		t.Errorf("the draft says %d, the list %+v", draft.Subtotal, list.Items)
	}
}

func noCatchUp(context.Context) error { return nil }

func TestUnpaidOrdersAreCancelled(t *testing.T) {
	app := newTestApp(t)
	b, p, location := openShopIn(t, app)
	pay := func(method string) int64 {
		return place(t, b, strings.Replace(draft(p.Variants[0].ID, 1, 1, ""), `"cod"`, `"`+method+`"`, 1)).ID
	}
	late, cod, paid := pay("bank_transfer"), pay("cod"), pay("bank_transfer")
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/payments", paid), fmt.Sprintf(`{"key":"%s","amount":140000,"gateway":"bank_transfer"}`, uuid.New()))
	app.exec(t, `UPDATE orders SET created_at = now() - interval '3 days'`)
	recent := pay("bank_transfer")
	for _, after := range []time.Duration{0, 48 * time.Hour} { // 0 leaves them all alone.
		if err := order.NewCleanupWorker(&store.Store{DB: app.pool}, after, noCatchUp).Work(t.Context(), &river.Job[order.CleanupArgs]{}); err != nil {
			t.Fatal(err)
		}
		for id, cancelled := range map[int64]bool{late: after > 0, cod: false, paid: false, recent: false} {
			var o orderDetail
			b.want(200, "GET", fmt.Sprintf("/v1/orders/%d", id), "").decode(t, &o)
			if (o.CancelledAt != nil) != cancelled {
				t.Errorf("after %v, order %d: %+v", after, id, o)
			}
		}
	}
	stock(t, b, p.Variants[0].InventoryItemID, location.ID, [4]int64{7, 3, 0, 0})
}

// The job has its list of orders to cancel already when the customer of one opens the page to pay.
func TestUnpaidOrderStaysWhileItsCustomerPays(t *testing.T) {
	app := newTestApp(t)
	b, p, _ := openShopIn(t, app)
	id := place(t, b, strings.Replace(draft(p.Variants[0].ID, 1, 1, ""), `"cod"`, `"bank_transfer"`, 1)).ID
	var link struct{ URL string }
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/payment-link", id), "").decode(t, &link)
	app.exec(t, `UPDATE orders SET created_at = now() - interval '3 days'`)
	cleanUp := func(meanwhile func(context.Context) error) {
		t.Helper()
		if err := order.NewCleanupWorker(&store.Store{DB: app.pool}, 48*time.Hour, meanwhile).Work(t.Context(), &river.Job[order.CleanupArgs]{}); err != nil {
			t.Error(err)
		}
		if o := b.order(id); o.CancelledAt != nil {
			t.Fatalf("cancelled while its customer pays: %+v", o)
		}
	}
	if err := pgx.BeginFunc(t.Context(), app.pool, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `SELECT pg_advisory_xact_lock(hashtextextended('payment', $1))`, id)
		cleanUp(noCatchUp) // The page is being opened.
		return err
	}); err != nil {
		t.Fatal(err)
	}
	cleanUp(func(context.Context) error {
		app.browser(t).want(200, "POST", strings.TrimPrefix(link.URL, app.url), "")
		return nil
	})
}

func TestOneUnpaidOrderDoesNotBlockTheOthers(t *testing.T) {
	app := newTestApp(t)
	b, p, _ := openShopIn(t, app)
	unpaid := func() int64 {
		return place(t, b, strings.Replace(draft(p.Variants[0].ID, 1, 1, ""), `"cod"`, `"bank_transfer"`, 1)).ID
	}
	broken, late := unpaid(), unpaid()
	app.exec(t, `UPDATE orders SET created_at = now() - interval '3 days'`)
	app.exec(t, fmt.Sprintf(`
		CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'BROKEN'; END $$;
		CREATE TRIGGER refuse BEFORE INSERT ON refund FOR EACH ROW WHEN (NEW.order_id = %d) EXECUTE FUNCTION refuse()`, broken))
	worker := order.NewCleanupWorker(&store.Store{DB: app.pool}, 48*time.Hour, noCatchUp)
	// An error would make River retry each minute's job again and again, next to the new ones.
	if err := worker.Work(t.Context(), &river.Job[order.CleanupArgs]{}); err != nil {
		t.Errorf("cleanup: %v", err)
	}
	for id, cancelled := range map[int64]bool{broken: false, late: true} {
		var o orderDetail
		b.want(200, "GET", fmt.Sprintf("/v1/orders/%d", id), "").decode(t, &o)
		if (o.CancelledAt != nil) != cancelled {
			t.Errorf("order %d: %+v", id, o)
		}
	}
}
