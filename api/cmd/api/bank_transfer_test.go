package main

import (
	"bytes"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"
	"time"
	"uuid"

	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/apipay/apipaytest"
	"github.com/vanthao03596/bodego/api/internal/config"
	"github.com/vanthao03596/bodego/api/internal/order"
	"github.com/vanthao03596/bodego/api/internal/payment"
	"github.com/vanthao03596/bodego/api/internal/secret"
	"github.com/vanthao03596/bodego/api/internal/store"
)

var secretsKey = bytes.Repeat([]byte{7}, 32)

func withApipay(s *apipaytest.Server) func(*config.Config) {
	return func(c *config.Config) {
		c.SecretsKey, c.WatcherURLs = secretsKey, map[string]string{"apipay": s.URL}
	}
}

const connectionPath = "/v1/bank-connection"

type connection struct {
	Available, Connected, Automatic, Test, Reports bool
	Watcher, Key, Account, Problem, ReportTo       string
	CheckedAt                                      *time.Time
}

// connectApipay is what an admin does in the panel. It returns the connection.
func connectApipay(t *testing.T, b *browser, key, bank string) (c connection) {
	t.Helper()
	b.want(200, "PUT", connectionPath, fmt.Sprintf(`{"watcher":"apipay","accessKey":%q,"secretKey":%q,"bankId":%q,"bankBin":"970422","bankName":"MB"}`, key, apipaytest.SecretKey, bank)).decode(t, &c)
	return c
}

type received struct {
	ID            int64
	Amount        int64
	Content       string
	BankReference string
	OrderNumber   *string
	Ignored       bool
}

func transfers(t *testing.T, b *browser, query string) (items []received) {
	t.Helper()
	var list struct{ Items []received }
	b.want(200, "GET", "/v1/bank-transfers?"+query, "").decode(t, &list)
	return list.Items
}

// owing is a new order of 140,000 that waits for a bank transfer, and what its customer writes on it.
func owing(t *testing.T, b *browser, p productDetail) (o orderDetail, code string) {
	t.Helper()
	o = place(t, b, strings.Replace(draft(p.Variants[0].ID, 1, 1, ""), `"cod"`, `"bank_transfer"`, 1))
	return o, "DH" + strings.TrimPrefix(o.Number, "#")
}

func (b *browser) order(id int64) (o orderDetail) {
	b.t.Helper()
	b.want(200, "GET", fmt.Sprintf("/v1/orders/%d", id), "").decode(b.t, &o)
	return o
}

func TestConnectingApipay(t *testing.T) {
	bank := apipaytest.New(t)
	app := newTestApp(t, withApipay(bank))
	b := app.login(t, "alice")
	var c connection
	b.want(200, "GET", connectionPath, "").decode(t, &c)
	if !c.Available || c.Connected || c.Watcher != "" || c.ReportTo != "" {
		t.Errorf("a new shop: %+v", c)
	}
	b.want(404, "PATCH", connectionPath, `{"automatic":true}`)
	b.want(404, "DELETE", connectionPath, "")
	app.browser(t).want(404, "POST", "/payments/apipay", "{}")

	accounts := func(key, secret string) string {
		return b.do("POST", connectionPath+"/accounts", fmt.Sprintf(`{"watcher":"apipay","accessKey":%q,"secretKey":%q}`, key, secret)).body
	}
	for name, got := range map[string]string{
		"a wrong key": accounts("other", apipaytest.SecretKey), "a wrong secret": accounts(apipaytest.Key, "other"), "half": accounts(apipaytest.Key, ""), "nothing yet": accounts("", ""),
	} {
		if !strings.Contains(got, "watcher_key_is_wrong") || !strings.Contains(got, "body.secretKey") {
			t.Errorf("%s: %s", name, got)
		}
	}
	// Customers have to pay to the virtual number, if there is one.
	if got := accounts(" "+apipaytest.Key+"\n", apipaytest.SecretKey); !strings.Contains(got, `"account":"VQRQ0001"`) || !strings.Contains(got, `"account":"99887766"`) || !strings.Contains(got, `"test":false`) {
		t.Errorf("accounts: %s", got)
	}
	bank.Break(403)
	b.says(409, "POST", connectionPath+"/accounts", fmt.Sprintf(`{"watcher":"apipay","accessKey":%q,"secretKey":%q}`, apipaytest.Key, apipaytest.SecretKey), "watcher_needs_a_plan")
	bank.Break(502)
	b.says(409, "POST", connectionPath+"/accounts", fmt.Sprintf(`{"watcher":"apipay","accessKey":%q,"secretKey":%q}`, apipaytest.Key, apipaytest.SecretKey), "watcher_didnt_answer")
	bank.Break(0)

	refuses := func(body, field string) {
		t.Helper()
		b.says(422, "PUT", connectionPath, body, "body."+field)
	}
	keys := fmt.Sprintf(`"watcher":"apipay","accessKey":%q,"secretKey":%q`, apipaytest.Key, apipaytest.SecretKey)
	refuses("{"+keys+`,"bankId":"bnk_off","bankBin":"970416","bankName":"ACB"}`, "bankId")
	refuses("{"+keys+`,"bankId":"../webhooks","bankBin":"970416","bankName":"ACB"}`, "bankId")
	refuses("{"+keys+`,"bankId":"bnk_mb","bankBin":"","bankName":""}`, "bankBin")
	if hooks := bank.Webhooks(); len(hooks) != 0 {
		t.Errorf("webhooks before there is a connection: %v", hooks)
	}

	c = connectApipay(t, b, apipaytest.Key, apipaytest.Bank)
	if !c.Connected || !c.Automatic || !c.Reports || c.Test || c.Key != "…1a2b" || c.Account != "VQRQ0001" || c.Watcher != "apipay" || c.ReportTo != app.url+"/payments/apipay" {
		t.Errorf("connected: %+v", c)
	}
	if hooks := bank.Webhooks(); len(hooks) != 1 || hooks[0].Address != app.url+"/payments/apipay" || !slices.Equal(hooks[0].Banks, []string{"bnk_mb"}) || !slices.Equal(hooks[0].Events, []string{"transaction.in"}) {
		t.Errorf("webhooks: %+v", hooks)
	}
	// The QR code is of that account now.
	b.says(200, "GET", "/v1/payment-settings", "", `"bankBin":"970422","bankName":"MB","bankAccount":"VQRQ0001","bankHolder":"NGUYEN VAN A"`)
	// Nobody finds the keys, neither here nor in a copy of the database.
	for _, secret := range []string{apipaytest.Key, apipaytest.SecretKey, "secret-of-wh_1"} {
		if strings.Contains(b.want(200, "GET", connectionPath, "").body+b.want(200, "GET", "/v1/activity", "").body, secret) {
			t.Errorf("the panel gets %s", secret)
		}
		if get[bool](t, app, `SELECT position(convert_to($1, 'UTF8') IN keys) > 0 FROM bank_connection`, secret) {
			t.Errorf("the database has %s", secret)
		}
	}

	// Changing the account doesn't take the keys again.
	b.want(200, "PUT", connectionPath, `{"watcher":"apipay","accessKey":"","secretKey":"","bankId":"bnk_mb","bankBin":"970422","bankName":"MB"}`)
	if hooks := bank.Webhooks(); len(hooks) != 1 {
		t.Errorf("webhooks after connecting again: %+v", hooks)
	}

	// The sandbox: customers keep the real account.
	if c = connectApipay(t, b, apipaytest.TestKey, apipaytest.TestBank); !c.Test || c.Key != "ak_test_…3c4d" || c.Account != "TEST00000" {
		t.Errorf("sandbox: %+v", c)
	}
	b.says(200, "GET", "/v1/payment-settings", "", "VQRQ0001")

	// A server that ApiPay can't reach asks instead.
	bank.RefuseWebhooks("webhookUrl must be https")
	if c = connectApipay(t, b, apipaytest.Key, apipaytest.Bank); !c.Connected || c.Reports || len(bank.Webhooks()) != 0 {
		t.Errorf("without a webhook: %+v, %v", c, bank.Webhooks())
	}
	bank.RefuseWebhooks("")
	connectApipay(t, b, apipaytest.Key, apipaytest.Bank)

	check := func(want string) {
		t.Helper()
		b.want(200, "POST", connectionPath+"/check", "").decode(t, &c)
		if c.Problem != want || (c.CheckedAt != nil) != (want == "") {
			t.Errorf("check: %+v, want %q", c, want)
		}
	}
	for status, problem := range map[int]string{401: "key", 403: "plan", 500: "failed"} {
		bank.Break(status)
		check(problem)
	}
	bank.Break(0)
	check("")
	app.exec(t, `UPDATE bank_connection SET bank_id = 'bnk_gone', checked_at = NULL`)
	check("account")
	app.exec(t, `UPDATE bank_connection SET bank_id = 'bnk_off'`)
	check("inactive")

	app.staff(t, "settings", "settings.edit", "orders.pay").want(403, "PUT", connectionPath, "{"+keys+`,"bankId":"bnk_mb","bankBin":"970422","bankName":"MB"}`)
	connectApipay(t, b, apipaytest.Key, apipaytest.Bank)
	b.want(204, "DELETE", connectionPath, "")
	if left := get[int](t, app, `SELECT count(*) FROM bank_connection`); left != 0 || len(bank.Webhooks()) != 0 {
		t.Errorf("after disconnecting: %d connections, %v", left, bank.Webhooks())
	}
	// A server that got another SECRETS_KEY.
	connectApipay(t, b, apipaytest.Key, apipaytest.Bank)
	app.exec(t, `UPDATE bank_connection SET keys = '\x00'`)
	check("key")
	if c = connectApipay(t, b, apipaytest.Key, apipaytest.Bank); c.Problem != "" {
		t.Errorf("with the keys again: %+v", c)
	}
}

func TestNoSecretsKey(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	var c connection
	b.want(200, "GET", connectionPath, "").decode(t, &c)
	if c.Available {
		t.Errorf("%+v", c)
	}
	b.says(409, "POST", connectionPath+"/accounts", `{"watcher":"apipay","accessKey":"a","secretKey":"b"}`, "SECRETS_KEY")
}

func TestTransfersPayForTheirOrder(t *testing.T) {
	bank := apipaytest.New(t)
	app := newTestApp(t, withApipay(bank))
	b, p, _ := openShopIn(t, app)
	connectApipay(t, b, apipaytest.Key, apipaytest.Bank)
	arrive := func(content string, amount int64) {
		t.Helper()
		id := bank.Arrive(apipaytest.Bank, content, amount)
		for range 2 { // ApiPay may tell twice.
			if got := bank.Report(id); !slices.Equal(got, []int{200}) {
				t.Fatalf("report of %q: %v", content, got)
			}
		}
	}
	o, code := owing(t, b, p)
	other, otherCode := owing(t, b, p)

	// All of it, in what banks make of it.
	arrive("MBVCB.7712.0099."+strings.ToLower(code)+".CT tu 0011 NGUYEN VAN A toi 0123456789", 140_000)
	if o = b.order(o.ID); o.FinancialStatus != "paid" || o.Paid != 140_000 || o.Balance != 0 || o.Events[0].Type != "order_sale_success" || o.Events[0].Actor != nil {
		t.Errorf("paid: %+v", o)
	}
	// In two parts, the second from someone who reads English.
	arrive(otherCode, 100_000)
	if other = b.order(other.ID); other.FinancialStatus != "partially_paid" || other.Balance != -40_000 {
		t.Errorf("partly paid: %+v", other)
	}
	arrive("Order "+strings.TrimPrefix(other.Number, "#")+" transfer", 40_000)
	if other = b.order(other.ID); other.FinancialStatus != "paid" || other.Balance != 0 {
		t.Errorf("paid in two parts: %+v", other)
	}
	// Once more, by mistake. The shop has the money, so it owes it.
	arrive(code, 140_000)
	if o = b.order(o.ID); o.Balance != 140_000 {
		t.Errorf("paid twice: %+v", o)
	}
	// Too late.
	late, lateCode := owing(t, b, p)
	b.want(200, "POST", fmt.Sprintf("/v1/orders/%d/cancel", late.ID), `{"reason":"other","restock":true}`)
	arrive(lateCode, 140_000)
	if late = b.order(late.ID); late.Balance != 140_000 {
		t.Errorf("paid after it was cancelled: %+v", late)
	}

	// Staff saw it at the bank and recorded it, and then the report comes.
	seen, seenCode := owing(t, b, p)
	id := bank.Arrive(apipaytest.Bank, seenCode, 140_000)
	b.act(&seen, "/payments", `{"key":"%s","amount":140000,"gateway":"bank_transfer"}`, uuid.New())
	bank.Report(id)
	if seen = b.order(seen.ID); seen.Paid != 140_000 {
		t.Errorf("recorded twice: %+v", seen)
	}

	if waiting := transfers(t, b, "state=waiting"); len(waiting) != 0 {
		t.Errorf("waiting: %+v", waiting)
	}
	if matched := transfers(t, b, "state=matched&sort=amount"); len(matched) != 6 || matched[0].Amount != 40_000 || *matched[0].OrderNumber != other.Number {
		t.Errorf("matched: %+v", matched)
	}
}

func TestTransfersForStaff(t *testing.T) {
	bank := apipaytest.New(t)
	app := newTestApp(t, withApipay(bank))
	b, p, _ := openShopIn(t, app)
	connectApipay(t, b, apipaytest.Key, apipaytest.Bank)
	o, code := owing(t, b, p)
	second, secondCode := owing(t, b, p)
	for _, content := range []string{
		"NGUYEN VAN A chuyen tien 0901234567", code + "0 ao thun", code + " va " + secondCode, "",
	} {
		bank.Report(bank.Arrive(apipaytest.Bank, content, 140_000))
	}
	var todo struct {
		Orders struct{ UnmatchedTransfers, UnmatchedAmount int64 }
	}
	b.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
	waiting := transfers(t, b, "state=waiting&sort=sentAt")
	if len(waiting) != 4 || todo.Orders.UnmatchedTransfers != 4 || todo.Orders.UnmatchedAmount != 560_000 || b.order(o.ID).Paid != 0 {
		t.Fatalf("waiting: %+v, %+v", waiting, todo)
	}
	var due struct{ Items []struct{ Number string } }
	b.want(200, "GET", "/v1/orders?due=140000", "").decode(t, &due)
	if len(due.Items) != 2 {
		t.Errorf("orders with this much to pay: %+v", due)
	}
	b.want(200, "GET", "/v1/orders?due=139999", "").decode(t, &due)
	if len(due.Items) != 0 {
		t.Errorf("orders with another amount: %+v", due)
	}

	path := func(i int) string { return fmt.Sprintf("/v1/bank-transfers/%d", waiting[i].ID) }
	choose := func(order int64) string { return fmt.Sprintf(`{"orderId":%d}`, order) }
	b.want(200, "POST", path(0)+"/order", choose(o.ID))
	if o = b.order(o.ID); o.FinancialStatus != "paid" || o.Events[0].Actor == nil {
		t.Errorf("chosen by staff: %+v", o)
	}
	b.says(409, "POST", path(0)+"/order", choose(second.ID), "bank_transfer_has_order")
	b.says(409, "PATCH", path(0), `{"ignored":true}`, "bank_transfer_has_order")
	b.want(404, "POST", path(1)+"/order", choose(999))
	b.want(404, "POST", "/v1/bank-transfers/999/order", choose(o.ID))
	b.want(200, "PATCH", path(1), `{"ignored":true}`)
	b.want(200, "PATCH", path(2), `{"ignored":true}`)
	b.want(200, "PATCH", path(2), `{"ignored":false}`)
	b.want(200, "POST", path(1)+"/order", choose(second.ID)) // Changed their mind.
	if left := transfers(t, b, "state=waiting"); len(left) != 2 {
		t.Errorf("left: %+v", left)
	}
	var log struct{ Total int }
	b.want(200, "GET", "/v1/activity?subject=bank-transfers", "").decode(t, &log)
	if log.Total != 5 {
		t.Errorf("%d changes in the log", log.Total)
	}

	// Who may only look sees no phone number, and can't look for one.
	viewer := app.staff(t, "viewer", "orders.view")
	if seen := transfers(t, viewer, "state=matched&sort=sentAt"); strings.Contains(seen[0].Content, "0901234567") || !strings.Contains(seen[0].Content, "NGUYEN VAN A") {
		t.Errorf("a viewer sees %q", seen[0].Content)
	}
	if len(transfers(t, viewer, "q=0901234567")) != 0 || len(transfers(t, b, "q=0901234567")) != 1 || len(transfers(t, viewer, "q="+url.QueryEscape(o.Number))) != 1 {
		t.Error("searching for a phone number")
	}
	viewer.want(403, "POST", path(2)+"/order", choose(o.ID))
	viewer.want(403, "PATCH", path(2), `{"ignored":true}`)
	b.says(422, "PATCH", "/v1/regional-settings", `{"currency":"USD"}`, "chuyển khoản")
}

func TestReportsThatDontCount(t *testing.T) {
	bank := apipaytest.New(t)
	app := newTestApp(t, withApipay(bank))
	b, p, _ := openShopIn(t, app)
	connectApipay(t, b, apipaytest.Key, apipaytest.Bank)
	_, code := owing(t, b, p)
	id := bank.Arrive(apipaytest.Bank, code, 140_000)
	data := func(name string, value any) func(map[string]any) {
		return func(event map[string]any) { event["data"].(map[string]any)[name] = value }
	}
	for name, change := range map[string]func(map[string]any){
		"a test from the dashboard": func(event map[string]any) { event["sandbox"], event["liveTest"] = true, true },
		"money out":                 func(event map[string]any) { event["event"] = "transaction.out" },
		"a payment request":         func(event map[string]any) { event["event"] = "payment_request.completed" },
		"another account":           data("bankAccountPublicId", "bnk_other"),
	} {
		if got := bank.Report(id, change); !slices.Equal(got, []int{200}) {
			t.Errorf("%s: %v", name, got)
		}
	}
	for name, value := range map[string]any{"amount": "-5", "transactionId": "", "transactionDate": "yesterday"} {
		if got := bank.Report(id, data(name, value)); !slices.Equal(got, []int{500}) {
			t.Errorf("a wrong %s: %v", name, got)
		}
	}
	visitor := app.browser(t)
	body := fmt.Sprintf(`{"event":"transaction.in","data":{"transactionId":"x","amount":"140000","content":%q,"transactionDate":"2026-12-29T00:00:00Z","bankAccountPublicId":"bnk_mb"}}`, code)
	visitor.want(400, "POST", "/payments/apipay", body)
	visitor.want(400, "POST", "/payments/apipay", body, "ApiPay-Signature", strings.Repeat("ab", 32))

	// Off: staff do it. What arrived meanwhile stays theirs when it's on again.
	b.want(200, "PATCH", connectionPath, `{"automatic":false}`)
	if got := bank.Report(id); !slices.Equal(got, []int{200}) {
		t.Errorf("while it's off: %v", got)
	}
	b.want(200, "POST", connectionPath+"/check", "")
	b.want(200, "PATCH", connectionPath, `{"automatic":true}`)
	b.want(200, "POST", connectionPath+"/check", "")
	if all := transfers(t, b, ""); len(all) != 0 {
		t.Errorf("recorded: %+v", all)
	}

	// The sandbox only pays with a test key, and only for the sandbox's account.
	connectApipay(t, b, apipaytest.TestKey, apipaytest.TestBank)
	bank.Report(id)
	bank.Report(bank.Arrive(apipaytest.TestBank, code, 140_000))
	if all := transfers(t, b, ""); len(all) != 1 {
		t.Errorf("with a test key: %+v", all)
	}
}

func TestLostReports(t *testing.T) {
	bank := apipaytest.New(t)
	app := newTestApp(t, withApipay(bank))
	b, p, _ := openShopIn(t, app)
	connectApipay(t, b, apipaytest.Key, apipaytest.Bank)
	work := func() {
		t.Helper()
		service := payment.New(app.pool, nil, app.url, nil, nil, watchers...)
		if err := payment.NewTransferWorker(service).Work(t.Context(), &river.Job[payment.TransferArgs]{}); err != nil {
			t.Error(err)
		}
	}
	work() // Without the right SECRETS_KEY it only says so.
	b.says(200, "GET", connectionPath, "", `"problem":"key"`)

	app.exec(t, `UPDATE bank_connection SET since = now() - interval '40 days'`)
	for range 120 { // More than a page.
		bank.ArriveAt(time.Now().Add(-time.Hour), apipaytest.Bank, "nothing", 1000)
	}
	bank.ArriveAt(time.Now().Add(-35*24*time.Hour), apipaytest.Bank, "too long ago", 1000)
	b.want(200, "POST", connectionPath+"/check", "")
	if n := get[int](t, app, `SELECT count(*) FROM bank_transfer`); n != 120 {
		t.Errorf("%d transfers, want 120", n)
	}

	// The job does the same by itself.
	o, code := owing(t, b, p)
	bank.Arrive(apipaytest.Bank, code, 140_000)
	app.exec(t, `UPDATE bank_connection SET checked_at = now() - interval '11 minutes'`)
	app.startJobs(t)
	for start := time.Now(); b.order(o.ID).Paid == 0; time.Sleep(20 * time.Millisecond) {
		if time.Since(start) > 10*time.Second {
			t.Fatal("nobody asked")
		}
	}
}

func TestPaidOrdersAreNotCancelled(t *testing.T) {
	bank := apipaytest.New(t)
	app := newTestApp(t, withApipay(bank))
	b, p, _ := openShopIn(t, app)
	connectApipay(t, b, apipaytest.Key, apipaytest.Bank)
	paid, code := owing(t, b, p)
	unclear, _ := owing(t, b, p)
	online := place(t, b, strings.Replace(draft(p.Variants[0].ID, 1, 1, ""), `"cod"`, `"card"`, 1))
	app.exec(t, `UPDATE orders SET created_at = now() - interval '49 hours'`)
	app.exec(t, `UPDATE bank_connection SET since = now() - interval '3 days'`)
	bank.Arrive(apipaytest.Bank, code, 140_000)
	cancelled := func(id int64) bool { return b.order(id).CancelledAt != nil }
	secrets, err := secret.NewBox(secretsKey)
	if err != nil {
		t.Fatal(err)
	}
	payments := payment.New(app.pool, &store.Store{DB: app.pool}, app.url, secrets, map[string]string{"apipay": bank.URL}, watchers...)
	cleanup := func() {
		t.Helper()
		if err := order.NewCleanupWorker(&store.Store{DB: app.pool}, 48*time.Hour, payments.CatchUp).Work(t.Context(), &river.Job[order.CleanupArgs]{}); err != nil {
			t.Fatal(err)
		}
	}

	bank.Break(http.StatusBadGateway) // Then nobody knows.
	cleanup()
	if cancelled(paid.ID) || cancelled(unclear.ID) || !cancelled(online.ID) {
		t.Error("while ApiPay is down, orders with a transfer wait, and only those")
	}
	bank.Break(0)
	bank.Arrive(apipaytest.Bank, "forgot the code", 140_000)
	cleanup()
	if b.order(paid.ID).Paid != 140_000 || cancelled(unclear.ID) {
		t.Error("an order for which money may have arrived is cancelled")
	}
	b.want(200, "PATCH", fmt.Sprintf("/v1/bank-transfers/%d", transfers(t, b, "state=waiting")[0].ID), `{"ignored":true}`)
	cleanup()
	if !cancelled(unclear.ID) {
		t.Error("an order without money is kept")
	}
	long, _ := owing(t, b, p)
	app.exec(t, `UPDATE orders SET created_at = now() - interval '73 hours' WHERE id = $1`, long.ID)
	bank.Break(http.StatusBadGateway)
	cleanup()
	if !cancelled(long.ID) {
		t.Error("an order waits for ApiPay for more than a day")
	}
}
