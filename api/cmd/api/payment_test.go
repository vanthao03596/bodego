package main

import (
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/config"
	"github.com/vanthao03596/bodego/api/internal/email/smtptest"
	"github.com/vanthao03596/bodego/api/internal/payment/stripetest"
)

// paying is an order as someone who still has to pay sees it.
type paying struct {
	storeOrder
	PayOnline, Processing bool
	Transfer              *struct{ BankBin, BankName, Account, Holder, Guide string }
}

func TestPaymentSettings(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	if _, err := staff.app.pool.Exec(t.Context(), `DELETE FROM payment_setting; INSERT INTO payment_setting DEFAULT VALUES`); err != nil {
		t.Fatal(err)
	}
	const path = "/v1/payment-settings"
	offers := func(want ...string) {
		t.Helper()
		var shop struct{ PaymentMethods []string }
		visitor.want(200, "GET", "/v1/store/shop", "").decode(t, &shop)
		if strings.Join(shop.PaymentMethods, " ") != strings.Join(want, " ") {
			t.Errorf("the website offers %q, want %q", shop.PaymentMethods, want)
		}
	}
	refuses := func(body, field string) {
		t.Helper()
		if res := staff.want(422, "PATCH", path, body); !strings.Contains(res.body, "body."+field) {
			t.Errorf("%s: %s", body, res.body)
		}
	}
	offers("cod") // A new shop.
	refuses(`{"bankTransfer":true}`, "bankBin")
	refuses(`{"bankTransfer":true,"bankBin":"970436"}`, "bankAccount")
	refuses(`{"bankTransfer":true,"bankBin":"970436","bankAccount":"01 23/45"}`, "bankAccount")
	refuses(`{"bankBin":"9704"}`, "bankBin")
	if res := staff.want(409, "PATCH", path, `{"cod":false}`); !strings.Contains(res.body, "ít nhất một") {
		t.Errorf("no way to pay: %s", res.body)
	}
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, p.Variants[0].ID)).decode(t, &c)
	order := fmt.Sprintf(`{"details":%s,"paymentMethod":"bank_transfer","total":%d}`, receiver, c.Total)
	visitor.want(409, "POST", "/v1/store/carts/"+c.ID+"/order", order)

	staff.want(200, "PATCH", path, `{"cod":false,"online":true,"bankTransfer":true,"bankBin":"970436","bankName":"Vietcombank","bankAccount":"0123 456.789","bankHolder":" SHOP ","seen":{"cod":true}}`)
	staff.want(409, "PATCH", path, `{"cod":false,"seen":{"cod":true}}`)
	offers("bank_transfer", "online")
	var o paying
	visitor.want(200, "POST", "/v1/store/carts/"+c.ID+"/order", order).decode(t, &o)
	if to := o.Transfer; to == nil || to.BankBin != "970436" || to.Account != "0123456789" || to.Holder != "SHOP" || o.PayOnline {
		t.Errorf("order: %+v", o)
	}
	o = paying{}
	visitor.want(200, "POST", "/v1/store/orders/lookup", fmt.Sprintf(`{"number":%q,"phone":"0901234567"}`, o.Number+"#1001")).decode(t, &o)
	if o.Transfer != nil {
		t.Error("who looks an order up sees the account")
	}

	// Where the money goes is not for everyone who can change settings.
	app := staff.app
	app.staff(t, "settings", "settings.edit").want(403, "PATCH", path, `{"cod":true}`)
	app.staff(t, "payments", "payments.edit").want(200, "PATCH", path, `{"cod":true}`)
	var log struct{ Total int }
	staff.want(200, "GET", "/v1/activity?subject=payment-settings", "").decode(t, &log)
	if log.Total != 2 {
		t.Errorf("%d changes in the log", log.Total)
	}

	// VietQR is for đồng. Everyone else writes down where the money goes.
	if _, err := app.pool.Exec(t.Context(), `UPDATE regional_setting SET country = 'SG', currency = 'SGD'`); err != nil {
		t.Fatal(err)
	}
	offers("cod", "online")
	refuses(`{"cod":true}`, "transferGuide")
	staff.want(200, "PATCH", path, `{"transferGuide":"PayNow UEN 201912345K\nDBS 123-456789-0"}`)
	offers("cod", "bank_transfer", "online")
	visitor.want(200, "GET", "/v1/store/carts/"+c.ID+"/order", "").decode(t, &o)
	if to := o.Transfer; to == nil || to.BankBin != "" || to.Account != "" || !strings.HasPrefix(to.Guide, "PayNow") {
		t.Errorf("transfer in Singapore: %+v", to)
	}
}

func TestNoGateway(t *testing.T) {
	staff, visitor, p := openWebsite(t, func(c *config.Config) { c.PaymentGateway = "" })
	if res := staff.want(422, "PATCH", "/v1/payment-settings", `{"online":true}`); !strings.Contains(res.body, "body.online") {
		t.Errorf("online without a gateway: %s", res.body)
	}
	staff.want(200, "PATCH", "/v1/payment-settings", `{"online":false}`)
	path, _ := buy(t, visitor, p.Variants[0].ID, 1, "", "cod")
	var page struct{ URL string }
	visitor.want(200, "POST", path+"/payment", "").decode(t, &page)
	if page.URL != "https://shop.example/don-hang/"+strings.Split(path, "/")[4] {
		t.Errorf("nothing to pay online, but sent to %s", page.URL)
	}
}

func withStripe(s *stripetest.Server) func(*config.Config) {
	return func(c *config.Config) {
		c.PaymentGateway = "stripe"
		c.Stripe = config.Stripe{SecretKey: stripetest.Key, WebhookSecret: stripetest.Secret, APIURL: s.URL}
	}
}

// report sends one of Stripe's reports.
func (a *testApp) report(t *testing.T, status int, event, id, state string) {
	t.Helper()
	body, signature := stripetest.Report(event, id, state, time.Now())
	a.browser(t).want(status, "POST", "/payments/stripe", body, "Stripe-Signature", signature)
}

func TestStripe(t *testing.T) {
	stripe, mail := stripetest.New(t), smtptest.New(t)
	staff, visitor, p := openWebsite(t, withEmails(mail), withStripe(stripe))
	app := staff.app
	app.startJobs(t)
	visitor.c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	path, _ := buy(t, visitor, p.Variants[0].ID, 1, "an@example.com", "online")
	own := website + "/don-hang/" + strings.Split(path, "/")[4]
	var o paying
	visitor.want(200, "GET", path, "").decode(t, &o)
	if o.PaymentMethod != "online" || !o.PayOnline || o.Due != 140_000 {
		t.Fatalf("order: %+v", o)
	}

	var page, again struct{ URL string }
	visitor.want(200, "POST", path+"/payment", "").decode(t, &page)
	visitor.want(200, "POST", path+"/payment", "").decode(t, &again) // A second tap.
	if page != again || page.URL != "https://checkout.stripe.test/cs_test_1" || len(stripe.Pages()) != 1 {
		t.Fatalf("pages: %v, %v", page, again)
	}
	form := stripe.Pages()[0]
	for name, want := range map[string]string{
		"mode": "payment", "line_items[0][price_data][currency]": "vnd", "line_items[0][price_data][unit_amount]": "140000", "customer_email": "an@example.com",
		"line_items[0][price_data][product_data][name]": "Đơn hàng " + o.Number, "cancel_url": own, "locale": "vi",
	} {
		if form.Get(name) != want {
			t.Errorf("%s is %q, want %q", name, form.Get(name), want)
		}
	}

	// They come back before Stripe has reported, and then it does so twice.
	session := stripe.End("paid")
	if res := visitor.want(303, "GET", "/payments/stripe/return?session_id="+session, ""); res.header.Get("Location") != own {
		t.Errorf("after paying: %s", res.header.Get("Location"))
	}
	for range 2 {
		app.report(t, 200, "checkout.session.completed", session, "complete")
	}
	visitor.want(200, "GET", path, "").decode(t, &o)
	if !o.Paid || o.Due != 0 || o.PayOnline {
		t.Errorf("paid order: %+v", o)
	}
	visitor.want(200, "POST", path+"/payment", "").decode(t, &again)
	if again.URL != own {
		t.Errorf("paying again leads to %s", again.URL)
	}
	// Only now: before, there might not have been an order.
	says(t, mail.Next(t), "an@example.com", "Đã nhận đơn "+o.Number, "Shop đã nhận được tiền.", own, "nhận khoảng", "!chưa trả")
	mail.None(t)

	// Nobody else can say so.
	body, signature := stripetest.Report("checkout.session.completed", session, "complete", time.Now())
	visitor.want(400, "POST", "/payments/stripe", body)
	visitor.want(400, "POST", "/payments/stripe", body+" ", "Stripe-Signature", signature)
	old, signature := stripetest.Report("checkout.session.completed", session, "complete", time.Now().Add(-time.Hour))
	visitor.want(400, "POST", "/payments/stripe", old, "Stripe-Signature", signature)
	visitor.want(404, "GET", "/payments/stripe/return?session_id=cs_made_up", "")
	visitor.want(404, "GET", "/payments/stripe/return?session_id=../refunds", "")
	app.report(t, 200, "customer.created", "cus_1", "")
}

func TestStripeTakesDays(t *testing.T) {
	stripe := stripetest.New(t)
	staff, visitor, p := openWebsite(t, withStripe(stripe))
	app := staff.app
	path, _ := buy(t, visitor, p.Variants[0].ID, 1, "an@nowhere.invalid", "online")
	start := func() (url string) {
		t.Helper()
		var page struct{ URL string }
		visitor.want(200, "POST", path+"/payment", "").decode(t, &page)
		return page.URL
	}
	start()
	if forms := stripe.Pages(); len(forms) != 2 || forms[1].Has("customer_email") {
		t.Errorf("an address that Stripe doesn't like: %v", forms)
	}
	session := stripe.End("processing")
	app.report(t, 200, "checkout.session.completed", session, "complete")
	var o paying
	visitor.want(200, "GET", path, "").decode(t, &o)
	if !o.Processing || o.PayOnline || o.Due == 0 {
		t.Errorf("while the bank confirms: %+v", o)
	}
	if url := start(); !strings.HasPrefix(url, "https://shop.example/") {
		t.Errorf("a second page while the bank confirms: %s", url)
	}
	stripe.End("failed")
	app.report(t, 200, "checkout.session.async_payment_failed", session, "complete")
	o = paying{}
	visitor.want(200, "GET", path, "").decode(t, &o)
	if o.Processing || !o.PayOnline {
		t.Errorf("after the bank said no: %+v", o)
	}

	// The price went up while a page was open: it closes, and the next one is for all of it.
	start()
	var detail orderDetail
	staff.want(200, "POST", "/v1/orders/1/items", fmt.Sprintf(`{"key":"%s","variantId":%d,"quantity":1}`, uuid.New(), p.Variants[0].ID)).decode(t, &detail)
	start()
	forms := stripe.Pages()
	if got := forms[len(forms)-1].Get("line_items[0][price_data][unit_amount]"); got != fmt.Sprint(-detail.Balance) {
		t.Errorf("the new page is for %s, want %d", got, -detail.Balance)
	}

	// Stripe is down.
	staff.want(200, "POST", "/v1/orders/1/items", fmt.Sprintf(`{"key":"%s","variantId":%d,"quantity":1}`, uuid.New(), p.Variants[0].ID))
	stripe.Break(true)
	if res := visitor.want(409, "POST", path+"/payment", ""); !strings.Contains(res.body, "Chưa mở được trang thanh toán") {
		t.Errorf("without Stripe: %s", res.body)
	}
	stripe.Break(false)

	// The customer pays and closes the window, and the report gets lost. The shop asks by itself.
	stripe.End("expired")
	start()
	stripe.End("paid")
	if _, err := app.pool.Exec(t.Context(), `UPDATE payment_attempt SET check_at = now() - interval '1 minute' WHERE state = 'open'`); err != nil {
		t.Fatal(err)
	}
	app.startJobs(t)
	for start := time.Now(); !o.Paid; time.Sleep(20 * time.Millisecond) {
		visitor.want(200, "GET", path, "").decode(t, &o)
		if time.Since(start) > 10*time.Second {
			t.Fatal("nobody noticed the payment")
		}
	}
	var open int
	if err := app.pool.QueryRow(t.Context(), `SELECT count(*) FROM payment_attempt WHERE state IN ('open', 'processing')`).Scan(&open); err != nil || open != 0 {
		t.Errorf("%d attempts are still open: %v", open, err)
	}
}

func TestStripeRefunds(t *testing.T) {
	stripe := stripetest.New(t)
	staff, visitor, p := openWebsite(t, withStripe(stripe))
	app := staff.app
	path, _ := buy(t, visitor, p.Variants[0].ID, 2, "", "online")
	visitor.want(200, "POST", path+"/payment", "")
	app.report(t, 200, "checkout.session.completed", stripe.End("paid"), "complete")
	var o orderDetail
	const order = "/v1/orders/1"
	refund := func(status int, key uuid.UUID, amount int64, more string) response {
		t.Helper()
		res := staff.want(status, "POST", order+"/refunds", fmt.Sprintf(`{"key":"%s","amount":%d,"keepOwing":false%s}`, key, amount, more))
		staff.want(200, "GET", order, "").decode(t, &o)
		return res
	}

	stripe.RefuseRefunds("Your account cannot currently make live charges.")
	if res := refund(409, uuid.New(), 10_000, ""); !strings.Contains(res.body, "cannot currently") || o.Refunded != 0 {
		t.Errorf("a refusal: %s, %+v", res.body, o)
	}
	stripe.RefuseRefunds("")
	stripe.Break(true)
	refund(409, uuid.New(), 10_000, "")
	stripe.Break(false)

	key := uuid.New()
	refund(200, key, 10_000, "")
	refund(200, key, 10_000, "")
	if sent := stripe.Refunds(); len(sent) != 1 || sent[0].Get("payment_intent") != "pi_cs_test_1" || sent[0].Get("amount") != "10000" || o.Refunded != 10_000 {
		t.Fatalf("refunds: %v, %+v", sent, o)
	}
	refund(200, uuid.New(), 10_000, "") // The same amount again is another refund.
	refund(200, uuid.New(), 5_000, `,"refundOutside":true`)
	if sent := stripe.Refunds(); len(sent) != 2 || o.Refunded != 25_000 {
		t.Fatalf("refunds: %v, %+v", sent, o)
	}

	// Days later the bank sends one of them back: the shop owes it again, and can try again.
	for range 2 {
		app.report(t, 200, "refund.failed", "re_2", "failed")
	}
	app.report(t, 200, "refund.updated", "re_1", "succeeded")
	app.report(t, 200, "refund.failed", "re_other", "failed")
	staff.want(200, "GET", order, "").decode(t, &o)
	if o.Refunded != 15_000 || o.Balance != 10_000 {
		t.Errorf("after a refund came back: refunded %d, balance %d", o.Refunded, o.Balance)
	}
	refund(200, uuid.New(), 10_000, "")
	if sent := stripe.Refunds(); len(sent) != 3 || o.Balance != 0 {
		t.Errorf("trying again: %v, %+v", sent, o)
	}

	// With a return, in the same step. Looking at what it would cost gives nothing back.
	fulfillment := o.FulfillmentOrders[0]
	staff.want(200, "POST", order+"/fulfillments", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":2}]}`, uuid.New(), fulfillment.ID, fulfillment.Lines[0].ID)).decode(t, &o)
	staff.want(200, "POST", order+"/returns", fmt.Sprintf(`{"key":"%s","items":[{"fulfillmentId":%d,"fulfillmentOrderLineId":%d,"quantity":1,"reason":"other"}],"shippingFee":0}`, uuid.New(), o.Fulfillments[0].ID, fulfillment.Lines[0].ID)).decode(t, &o)
	back := fmt.Sprintf("%s/returns/%d/receipts", order, o.Returns[0].ID)
	items := fmt.Sprintf(`"locationId":1,"items":[{"returnLineId":%d,"quantity":1,"restock":true}]`, o.Returns[0].Lines[0].ID)
	var result struct{ Balance int64 }
	staff.want(200, "POST", back+"/preview", "{"+items+"}").decode(t, &result)
	if len(stripe.Refunds()) != 3 || result.Balance <= 0 {
		t.Fatalf("preview: %+v, %v", result, stripe.Refunds())
	}
	body := fmt.Sprintf(`{"key":"%s","refund":%d,%s}`, uuid.New(), result.Balance, items)
	for range 2 {
		staff.want(200, "POST", back, body).decode(t, &o)
	}
	if sent := stripe.Refunds(); len(sent) != 4 || sent[3].Get("amount") != fmt.Sprint(result.Balance) || o.Balance != 0 {
		t.Errorf("with a return: %v, %+v", sent, o)
	}
}
