package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"net/mail"
	"strings"
	"testing"
	"time"
	"uuid"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"
	"github.com/vanthao03596/bodego/api/internal/config"
	"github.com/vanthao03596/bodego/api/internal/email"
	"github.com/vanthao03596/bodego/api/internal/email/smtptest"
	"github.com/vanthao03596/bodego/api/internal/payment/stripetest"
)

const website = "https://shop.example.com"

func withEmails(server *smtptest.Server) func(*config.Config) {
	return func(c *config.Config) {
		c.Shop.WebURL, c.Shop.CancelUnpaidAfter = website, 24*time.Hour
		c.Email = config.Email{Host: "127.0.0.1", Port: server.Port, From: mail.Address{Name: "Tiệm Áo", Address: "don@example.com"}}
	}
}

// says checks what a customer reads in both forms of an email. A line that starts with ! must not be there.
func says(t *testing.T, m smtptest.Email, to, subject string, lines ...string) {
	t.Helper()
	if m.To != to || m.Subject != subject {
		t.Errorf("to %s: %q, want %s: %q", m.To, m.Subject, to, subject)
	}
	for _, line := range lines {
		line = strings.ReplaceAll(line, " ₫", "\u00a0₫") // Never on the next line.
		line, unwanted := strings.CutPrefix(line, "!")
		for form, body := range map[string]string{"text": m.Text, "HTML": html.UnescapeString(m.HTML)} {
			if strings.Contains(body, line) == unwanted {
				t.Errorf("%s: %q in the %s: %t\n%s", subject, line, form, !unwanted, m.Text)
			}
		}
	}
}

// buy orders on the website the way its page does, and returns the address of the order.
func buy(t *testing.T, visitor *browser, variant, quantity int64, to, payment string) (order string, placed storeOrder) {
	t.Helper()
	return buyFor(t, visitor, variant, quantity, strings.Replace(receiver, "{", fmt.Sprintf(`{"email":%q,`, to), 1), payment)
}

func buyFor(t *testing.T, visitor *browser, variant, quantity int64, details, payment string) (order string, placed storeOrder) {
	t.Helper()
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":%d}`, variant, quantity)).decode(t, &c)
	order = "/v1/store/carts/" + c.ID + "/order"
	visitor.want(200, "POST", order, fmt.Sprintf(`{"details":%s,"paymentMethod":%q,"total":%d}`, details, payment, c.Total)).decode(t, &placed)
	return order, placed
}

func TestCustomersHearAboutTheirOrder(t *testing.T) {
	server := smtptest.New(t)
	staff, visitor, p := openWebsite(t, withEmails(server))
	app := staff.app
	app.startJobs(t)
	const to = "an@example.com"
	order, placed := buy(t, visitor, p.Variants[0].ID, 3, "AN@Example.com", "cod")
	page := website + "/don-hang/" + strings.Split(order, "/")[4]
	m := server.Next(t)
	says(t, m, to, "Đã nhận đơn "+placed.Number, "Bạn trả 360.000 ₫ cho người giao", page, "Tee", "M. Số lượng 3", "300.000 ₫",
		"Nguyễn Thị An, 0901 234 567, 12 Trần Phú, Phường Ba Đình, Hà Nội", "nhận khoảng", "!gọi trước")
	if m.From != `Tiệm Áo <don@example.com>` && m.From != `"Tiệm Áo" <don@example.com>` {
		t.Errorf("from %s", m.From)
	}
	var seen struct{ Email string }
	visitor.want(200, "GET", order, "").decode(t, &seen)
	if seen.Email != to {
		t.Errorf("the page of the order says %q", seen.Email)
	}
	visitor.want(200, "POST", "/v1/store/orders/lookup", fmt.Sprintf(`{"number":%q,"phone":"0901234567"}`, placed.Number)).decode(t, &seen)
	if seen.Email != "" {
		t.Errorf("who looks the order up sees %q", seen.Email)
	}

	// Two parcels, each with its own email, and none for a request that is sent again.
	var orders struct{ Items []struct{ ID int64 } }
	staff.want(200, "GET", "/v1/orders", "").decode(t, &orders)
	path := fmt.Sprintf("/v1/orders/%d", orders.Items[0].ID)
	var o orderDetail
	staff.want(200, "GET", path, "").decode(t, &o)
	line := o.FulfillmentOrders[0].Lines[0].ID
	ship := func(quantity int, tracking string) string {
		return fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":%d}],"carrier":"GHN","trackingNumber":%q}`,
			uuid.New(), o.FulfillmentOrders[0].ID, line, quantity, tracking)
	}
	first := ship(1, "GHN1")
	for range 2 {
		staff.want(200, "POST", path+"/fulfillments", first)
	}
	says(t, server.Next(t), to, "Một phần đơn "+placed.Number+" đang trên đường tới bạn", "Số lượng 1", "GHN1", "Những món còn lại", "Đơn còn 360.000 ₫")
	staff.want(200, "POST", path+"/fulfillments", ship(2, "GHN2")).decode(t, &o)
	says(t, server.Next(t), to, "Một phần đơn "+placed.Number+" đang trên đường tới bạn", "Số lượng 2", "GHN2", "!Những món còn lại")

	// The answers to what the customer asked for.
	staff.want(200, "PATCH", "/v1/return-settings", `{"days":7}`)
	parcel := o.Fulfillments[1].ID
	staff.want(200, "POST", fmt.Sprintf("%s/fulfillments/%d/delivery", path, parcel), `{"status":"delivered"}`)
	for range 2 {
		visitor.want(200, "POST", order+"/returns", fmt.Sprintf(`{"key":"%s","items":[{"parcelId":%d,"lineId":%d,"quantity":1,"reason":"other"}]}`, uuid.New(), parcel, line))
	}
	staff.want(200, "GET", path, "").decode(t, &o)
	answer := func(i int, what, body string) {
		t.Helper()
		staff.want(200, "POST", fmt.Sprintf("%s/returns/%d/%s", path, o.Returns[i].ID, what), body)
	}
	answer(0, "approve", `{"shippingFee":15000}`)
	says(t, server.Next(t), to, "Shop đã duyệt yêu cầu trả hàng "+placed.Number+"-R1", "ghi "+placed.Number+"-R1", "15.000 ₫", "Shop hoàn tiền sau khi")
	answer(1, "decline", `{"reason":"Áo đã giặt"}`)
	says(t, server.Next(t), to, "Shop không nhận yêu cầu trả hàng "+placed.Number+"-R2", "Lý do: Áo đã giặt", "Số lượng 1")

	// Staff see what was sent, and only some of them to whom.
	looker := app.staff(t, "looker", "orders.view")
	for start := time.Now(); strings.Count(staff.want(200, "GET", path, "").body, `"order_email_sent"`) != 5; time.Sleep(20 * time.Millisecond) {
		if time.Since(start) > 10*time.Second {
			t.Fatal("the order doesn't say which emails were sent")
		}
	}
	if body := looker.want(200, "GET", path, "").body; strings.Contains(body, to) || !strings.Contains(body, `"about":"order_placed"`) {
		t.Errorf("without contacts.view: %s", body)
	}

	// An order that staff enter has no page of its own, and what a customer collects isn't on its way.
	entered := placeOrder(t, staff, p.Variants[0].ID, 1)
	says(t, server.Next(t), "buyer@example.com", "Đã nhận đơn "+entered.Number, website+"/tra-cuu-don?ma="+entered.Number[1:], "!/don-hang/")
	_, unpaid := buy(t, visitor, p.Variants[0].ID, 1, to, "bank_transfer")
	says(t, server.Next(t), to, "Đơn "+unpaid.Number+" đang chờ chuyển khoản", "Bạn chuyển khoản 140.000 ₫", "Mã QR", "Hãy chuyển trước", "!nhận khoảng")
	app.exec(t, `UPDATE regional_setting SET currency = 'SGD'`) // No QR codes there.
	staff.want(200, "PATCH", "/v1/payment-settings", `{"transferGuide":"PayNow"}`)
	_, unpaid = buy(t, visitor, p.Variants[0].ID, 1, to, "bank_transfer")
	says(t, server.Next(t), to, "Đơn "+unpaid.Number+" đang chờ chuyển khoản", "Trang đơn hàng có cách chuyển", "!Mã QR")
	server.None(t)
}

// What a mail server refuses is tried again, unless there is no such address. Staff read about that one.
func TestEmailsThatDontArrive(t *testing.T) {
	server := smtptest.New(t)
	staff, visitor, p := openWebsite(t, withEmails(server))
	app := staff.app
	worker, err := email.NewWorker(app.pool, email.Config{Host: "127.0.0.1", Port: server.Port, From: mail.Address{Name: "Shop", Address: "don@example.com"}, WebURL: website})
	if err != nil {
		t.Fatal(err)
	}
	work := func(attempt int) error { // The newest job.
		t.Helper()
		args := get[[]byte](t, app, `SELECT args FROM river_job WHERE kind = 'order_email' ORDER BY id DESC LIMIT 1`)
		job := river.Job[email.Args]{JobRow: &rivertype.JobRow{Attempt: attempt, MaxAttempts: 12}}
		if err := json.Unmarshal(args, &job.Args); err != nil {
			t.Fatal(err)
		}
		return worker.Work(t.Context(), &job)
	}
	noted := func(want string) {
		t.Helper()
		if got := get[string](t, app, `SELECT coalesce(string_agg(type || ' ' || (payload->>'to'), ', ' ORDER BY id), '') FROM order_event
			WHERE order_id = (SELECT max(id) FROM orders) AND type LIKE 'order_email%'`); got != want {
			t.Errorf("the order says %q, want %q", got, want)
		}
	}
	buy(t, visitor, p.Variants[0].ID, 1, "later@example.com", "cod")
	if err := work(1); err == nil || strings.Contains(err.Error(), "later@") || !strings.Contains(err.Error(), "451") {
		t.Errorf("a busy server: %v", err)
	}
	noted("")
	for range 2 { // The second time after the API was stopped before it could finish the job.
		if err := work(2); err != nil {
			t.Error(err)
		}
	}
	server.Next(t)
	server.None(t)
	noted("order_email_sent later@example.com")

	var cancelled *river.JobCancelError
	buy(t, visitor, p.Variants[0].ID, 1, "nobody@example.com", "cod")
	if err := work(1); !errors.As(err, &cancelled) {
		t.Errorf("no such address: %v", err)
	}
	noted("order_email_failed nobody@example.com")

	// Cancelled before the email went out.
	buy(t, visitor, p.Variants[0].ID, 1, "an@example.com", "cod")
	app.exec(t, `SELECT cancel_order(max(id)) FROM orders`)
	if err := work(1); err != nil {
		t.Error(err)
	}
	server.None(t)

	// Nobody has to leave an address, but one with a mistake is worth a question.
	count := func() int {
		t.Helper()
		return get[int](t, app, `SELECT count(*) FROM river_job WHERE kind = 'order_email'`)
	}
	before := count()
	buy(t, visitor, p.Variants[0].ID, 1, " ", "cod")
	if count() != before {
		t.Error("an email to nobody")
	}
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, p.Variants[0].ID)).decode(t, &c)
	wrong := strings.Replace(receiver, "{", `{"email":"an@gmail",`, 1)
	visitor.want(200, "PUT", "/v1/store/carts/"+c.ID+"/details", wrong) // Still being typed.
	visitor.says(422, "POST", "/v1/store/carts/"+c.ID+"/order", fmt.Sprintf(`{"details":%s,"paymentMethod":"cod","total":%d}`, wrong, c.Total), "body.email")
}

// The money can arrive before the first job runs, such as after a restart. Then both jobs find a paid order.
func TestPaidOrdersGetOneEmail(t *testing.T) {
	stripe, server := stripetest.New(t), smtptest.New(t)
	staff, visitor, p := openWebsite(t, withEmails(server), withStripe(stripe))
	app := staff.app
	worker, err := email.NewWorker(app.pool, email.Config{Host: "127.0.0.1", Port: server.Port, From: mail.Address{Name: "Shop", Address: "don@example.com"}, WebURL: website})
	if err != nil {
		t.Fatal(err)
	}
	path, _ := buy(t, visitor, p.Variants[0].ID, 1, "an@example.com", "online")
	visitor.want(200, "POST", path+"/payment", "")
	app.report(t, 200, "checkout.session.completed", stripe.End("paid"), "complete")

	// They run side by side, so the one about placing the order can also be the last.
	events := get[[]int64](t, app, `SELECT array_agg((args->>'event_id')::bigint ORDER BY id DESC) FROM river_job WHERE kind = 'order_email'`)
	if len(events) != 2 {
		t.Fatalf("%d jobs, want one about the order and one about the money", len(events))
	}
	for _, event := range events {
		if err := worker.Work(t.Context(), &river.Job[email.Args]{JobRow: &rivertype.JobRow{Attempt: 1, MaxAttempts: 12}, Args: email.Args{EventID: event}}); err != nil {
			t.Error(err)
		}
	}
	says(t, server.Next(t), "an@example.com", "Đã nhận đơn #1001", "Shop đã nhận được tiền.")
	server.None(t)
}

// Someone who ordered with only a phone number is the same customer when they add an email address.
func TestCustomersAreFoundByEmailAndPhone(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	customers := map[string]int64{}
	for _, order := range []struct{ email, phone, same string }{
		{"", "0901234567", ""},
		{"an@example.com", "0901234567", "0901234567"},
		{"binh@example.com", "0907654321", ""},
		{"binh@example.com", "0901234567", "binh@example.com0907654321"}, // Sent to someone else.
		{"", "0907654321", "binh@example.com0907654321"},
	} {
		details := strings.Replace(strings.Replace(receiver, "{", fmt.Sprintf(`{"email":%q,`, order.email), 1), "0901 234 567", order.phone, 1)
		buyFor(t, visitor, p.Variants[0].ID, 1, details, "cod")
		id := get[int64](t, staff.app, `SELECT customer_id FROM orders ORDER BY id DESC LIMIT 1`)
		if order.same == "" {
			customers[order.email+order.phone] = id
		} else if id != customers[order.same] {
			t.Errorf("%+v: customer %d, want one of %v", order, id, customers)
		}
	}
	// Without a mail server nobody is promised an email.
	var shop struct{ Emails bool }
	visitor.want(200, "GET", "/v1/store/shop", "").decode(t, &shop)
	if jobs := get[int](t, staff.app, `SELECT count(*) FROM river_job WHERE kind = 'order_email'`); jobs > 0 || shop.Emails {
		t.Errorf("without a mail server: %d emails, %+v", jobs, shop)
	}
	// What an order says doesn't change a customer that is there already.
	if email := get[*string](t, staff.app, `SELECT email FROM customer WHERE phone = '+84901234567'`); email != nil {
		t.Errorf("email %q", *email)
	}
}
