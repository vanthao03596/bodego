package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/auth/fakeidp"
	"github.com/vanthao03596/bodego/api/internal/config"
	"github.com/vanthao03596/bodego/api/internal/postgres/pgtest"
	"github.com/vanthao03596/bodego/api/internal/storefront"
)

// testApp is the whole API, wired as in production, with a real database and a
// fake identity provider.
type testApp struct {
	url  string
	idp  *fakeidp.Provider
	pool *pgxpool.Pool
	jobs *river.Client[pgx.Tx]
}

const shopTimezone = "Asia/Ho_Chi_Minh"

// shopDay is a date as the shop counts them. The computer's own date is another
// one for part of each day: in UTC, until 7 in the morning in Vietnam.
func shopDay(t *testing.T, daysFromNow int) string {
	t.Helper()
	zone, err := time.LoadLocation(shopTimezone)
	if err != nil {
		t.Fatal(err)
	}
	return time.Now().In(zone).AddDate(0, 0, daysFromNow).Format(time.DateOnly)
}

func newTestApp(t *testing.T, change ...func(*config.Config)) *testApp {
	t.Helper()
	t.Parallel()
	a := &testApp{pool: pgtest.New(t), idp: fakeidp.New(t)}
	a.taxes(t, 1000, false) // Easier to add up than what a new shop starts with.
	// Every way to pay, in any currency. A new shop only starts with cash on delivery.
	a.exec(t, `UPDATE payment_setting SET bank_transfer = true, online = true, bank_bin = '970436', bank_name = 'Vietcombank', bank_account = '0123456789',
		bank_holder = 'SHOP', transfer_guide = 'DBS 123-456789-0'`)
	a.start(t, change...)
	return a
}

// restarted is the same shop after its server got other settings.
func (a *testApp) restarted(t *testing.T, change ...func(*config.Config)) *testApp {
	t.Helper()
	b := &testApp{pool: a.pool, idp: a.idp}
	b.start(t, change...)
	return b
}

func (a *testApp) start(t *testing.T, change ...func(*config.Config)) {
	t.Helper()
	srv := httptest.NewUnstartedServer(nil)
	a.url = "http://" + srv.Listener.Addr().String()
	cfg := config.Config{
		BaseURL: a.url, OIDCIssuer: a.idp.URL, OIDCClientID: fakeidp.ClientID, OIDCClientSecret: fakeidp.ClientSecret,
		FirstAdminEmail: "alice@example.com", SessionTTL: time.Hour, PaymentGateway: "fake",
		Shop: config.Shop{WebChannel: "Website", WebURL: "https://shop.example"}, Images: config.Images{Store: "database"},
	}
	for _, f := range change {
		f(&cfg)
	}
	handler, jobs, err := build(t.Context(), cfg, a.pool)
	if err != nil {
		t.Fatal(err)
	}
	a.jobs = jobs
	cards := storefront.NewCardsWorker(a.pool, cfg.Shop.WebChannel)
	srv.Config.Handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Customers can wait a minute for new products in a list. Tests don't.
		if strings.HasPrefix(r.URL.Path, "/v1/store/") {
			if err := cards.Work(r.Context(), nil); err != nil {
				t.Error(err)
			}
		}
		handler.ServeHTTP(w, r)
	})
	srv.Start()
	t.Cleanup(srv.Close)
}

// taxes sets the tax on sales, and whether prices include it.
func (a *testApp) taxes(t *testing.T, rateBps int, included bool) {
	t.Helper()
	a.exec(t, `UPDATE tax_setting SET rate_bps = $1, sales_included = $2`, rateBps, included)
}

func (a *testApp) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := a.pool.Exec(t.Context(), sql, args...); err != nil {
		t.Fatal(err)
	}
}

func get[T any](t *testing.T, a *testApp, sql string, args ...any) (v T) {
	t.Helper()
	if err := a.pool.QueryRow(t.Context(), sql, args...).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

// startJobs runs the background jobs, such as sending emails, until the test ends.
func (a *testApp) startJobs(t *testing.T) {
	t.Helper()
	if err := a.jobs.Start(context.WithoutCancel(t.Context())); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := a.jobs.Stop(context.WithoutCancel(t.Context())); err != nil {
			t.Error(err)
		}
	})
}

// browser is an HTTP client with its own cookies.
type browser struct {
	t   *testing.T
	app *testApp
	c   *http.Client
}

func (a *testApp) browser(t *testing.T) *browser {
	t.Helper()
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	return &browser{t: t, app: a, c: &http.Client{Jar: jar, Timeout: 10 * time.Second}}
}

// login signs in as subject@example.com. Alice is the first admin; others need
// an invitation.
func (a *testApp) login(t *testing.T, subject string) *browser {
	t.Helper()
	a.idp.LoginAs(subject)
	b := a.browser(t)
	if got := b.do(http.MethodGet, "/auth/login?redirect=/v1/me", ""); got.status != http.StatusOK {
		t.Fatalf("login: %d %s", got.status, got.body)
	}
	return b
}

type response struct {
	status int
	header http.Header
	body   string
}

func (r response) decode(t *testing.T, v any) {
	t.Helper()
	if err := json.Unmarshal([]byte(r.body), v); err != nil {
		t.Fatalf("decode %q: %v", r.body, err)
	}
}

func (b *browser) do(method, path, body string, header ...string) response {
	b.t.Helper()
	req, err := http.NewRequestWithContext(b.t.Context(), method, b.app.url+path, strings.NewReader(body))
	if err != nil {
		b.t.Fatal(err)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	for i := 0; i < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	res, err := b.c.Do(req)
	if err != nil {
		b.t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		b.t.Fatal(err)
	}
	return response{res.StatusCode, res.Header, string(raw)}
}

func (b *browser) want(status int, method, path, body string, header ...string) response {
	b.t.Helper()
	got := b.do(method, path, body, header...)
	if got.status != status {
		b.t.Fatalf("%s %s: got %d, want %d: %s", method, path, got.status, status, got.body)
	}
	return got
}

// says is want for an answer that has this text in it.
func (b *browser) says(status int, method, path, body, text string) {
	b.t.Helper()
	if got := b.want(status, method, path, body); !strings.Contains(got.body, text) {
		b.t.Errorf("%s %s: %s, want it to say %q", method, path, got.body, text)
	}
}

// wantLoginError checks that a login ends on the login page with this error.
func (b *browser) wantLoginError(path, code string) {
	b.t.Helper()
	b.c.CheckRedirect = func(req *http.Request, _ []*http.Request) error {
		if req.URL.Path == "/login" {
			return http.ErrUseLastResponse
		}
		return nil
	}
	got := b.do(http.MethodGet, path, "")
	if location := got.header.Get("Location"); location != "/login?error="+code {
		b.t.Fatalf("%s ended at %d %q, want error %q", path, got.status, location, code)
	}
}

func TestLoginAndLogout(t *testing.T) {
	app := newTestApp(t)
	b := app.login(t, "alice")

	var me struct{ Email string }
	b.want(200, "GET", "/v1/me", "").decode(t, &me)
	if me.Email != "alice@example.com" {
		t.Errorf("email = %q", me.Email)
	}

	// The database must not contain anything usable as a cookie.
	if hashLen := get[int](t, app, "SELECT length(token_hash) FROM sessions"); hashLen != 32 {
		t.Errorf("token_hash length = %d", hashLen)
	}

	b.want(204, "POST", "/auth/logout", "")
	b.want(401, "GET", "/v1/me", "")
	if sessions := get[int](t, app, "SELECT count(*) FROM sessions"); sessions != 0 {
		t.Errorf("sessions after logout = %d", sessions)
	}
}

func TestLoginAgainKeepsTheSameUser(t *testing.T) {
	app := newTestApp(t)
	var first, second struct {
		ID    int64
		Email string
	}
	app.login(t, "alice").want(200, "GET", "/v1/me", "").decode(t, &first)
	app.idp.Override(map[string]any{"email": "new@example.com"})
	app.login(t, "alice").want(200, "GET", "/v1/me", "").decode(t, &second)
	if first.ID != second.ID || second.Email != "alice@example.com" {
		t.Errorf("first = %+v, second = %+v", first, second)
	}
}

func TestLoginRejectsBadTokens(t *testing.T) {
	for name, claims := range map[string]map[string]any{
		"wrong nonce":    {"nonce": "other"},
		"wrong audience": {"aud": "other-client"},
		"wrong issuer":   {"iss": "https://evil.example.com"},
		"expired":        {"exp": time.Now().Add(-time.Hour).Unix()},
	} {
		t.Run(name, func(t *testing.T) {
			app := newTestApp(t)
			app.idp.Override(claims)
			b := app.browser(t)
			b.wantLoginError("/auth/login", "failed")
			b.want(401, "GET", "/v1/me", "")
		})
	}
}

func TestCallbackRejectsForgedState(t *testing.T) {
	app := newTestApp(t)
	b := app.browser(t)
	b.wantLoginError("/auth/callback?code=x&state=y", "failed") // No login was started.

	// Start a login but come back with someone else's state.
	b.c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	b.want(302, "GET", "/auth/login", "")
	b.wantLoginError("/auth/callback?code=x&state=y", "failed")
}

func TestExpiredSession(t *testing.T) {
	app := newTestApp(t)
	b := app.login(t, "alice")
	app.exec(t, "UPDATE sessions SET expires_at = now()")
	b.want(401, "GET", "/v1/me", "")
}

// eachRoute calls check for every route of the panel. address is the path with a 1 for each part that differs.
func (b *browser) eachRoute(check func(method, path, address string)) {
	b.t.Helper()
	var spec struct {
		Paths map[string]map[string]any
	}
	b.want(200, "GET", "/openapi.json", "").decode(b.t, &spec)
	if len(spec.Paths) == 0 {
		b.t.Fatal("no paths in the OpenAPI document")
	}
	for path, ops := range spec.Paths {
		if strings.HasPrefix(path, "/v1/store/") {
			continue // For the shop's customers.
		}
		for method := range ops {
			check(strings.ToUpper(method), path, regexp.MustCompile(`\{\w+\}`).ReplaceAllString(path, "1"))
		}
	}
}

func TestEveryAPIRouteNeedsLogin(t *testing.T) {
	b := newTestApp(t).browser(t)
	b.eachRoute(func(method, path, address string) {
		if path != "/v1/language" { // For the login page.
			b.want(401, method, address, "")
		}
	})
}

func TestCrossOriginWritesAreBlocked(t *testing.T) {
	app := newTestApp(t)
	b := app.login(t, "alice")
	b.want(403, "POST", "/v1/customers", `{"firstName":"A"}`, "Sec-Fetch-Site", "cross-site")
	b.want(403, "POST", "/auth/logout", "", "Origin", "https://evil.example.com")
	b.want(200, "GET", "/v1/me", "")
}

func TestProbes(t *testing.T) {
	app := newTestApp(t)
	b := app.browser(t)
	b.want(200, "GET", "/healthz", "")
	b.want(200, "GET", "/readyz", "")
	app.pool.Close()
	b.want(200, "GET", "/healthz", "")
	b.want(503, "GET", "/readyz", "")
}

func TestOnlyInvitedPeopleGetIn(t *testing.T) {
	app := newTestApp(t)
	app.idp.LoginAs("bob") // Before the first admin.
	app.browser(t).wantLoginError("/auth/login", "no_access")

	alice := app.login(t, "alice")
	app.idp.LoginAs("bob")
	app.browser(t).wantLoginError("/auth/login", "no_access")

	alice.want(201, "POST", "/v1/users", `{"name":"Bob","email":"Bob@example.com","roleId":3,"status":"invited"}`)
	app.idp.Override(map[string]any{"email_verified": false})
	app.idp.LoginAs("bob")
	app.browser(t).wantLoginError("/auth/login", "no_access")

	app.idp.Override(nil)
	bob := app.login(t, "bob")
	var me struct {
		ID           int64
		Name, Status string
	}
	bob.want(200, "GET", "/v1/me", "").decode(t, &me)
	path := fmt.Sprintf("/v1/users/%d", me.ID)
	alice.want(200, "GET", path, "").decode(t, &me)
	if me.Status != "active" {
		t.Errorf("after the first login: %+v", me)
	}

	alice.want(200, "PATCH", path, `{"status":"disabled"}`)
	bob.want(401, "GET", "/v1/me", "")
	app.idp.LoginAs("bob")
	app.browser(t).wantLoginError("/auth/login", "no_access")

	// Coming back takes a new login: the old session stays ended.
	alice.want(200, "PATCH", path, `{"status":"active"}`)
	bob.want(401, "GET", "/v1/me", "")
	app.login(t, "bob").want(200, "GET", "/v1/me", "")

	// So does being invited again.
	alice.want(200, "PATCH", path, `{"status":"disabled"}`)
	alice.want(200, "PATCH", path, `{"status":"invited"}`)
	app.login(t, "bob").want(200, "GET", "/v1/me", "")
	alice.want(200, "GET", path, "").decode(t, &me)
	if me.Status != "active" || me.Name != "Bob" { // The provider calls him "bob".
		t.Errorf("after coming back: %+v", me)
	}
}

func TestMicrosoftEntraSaysInItsOwnWayThatAnEmailIsVerified(t *testing.T) {
	app := newTestApp(t)
	app.idp.LoginAs("alice")
	for _, claim := range []any{nil, false, "0"} {
		app.idp.Override(map[string]any{"email_verified": nil, "xms_edov": claim})
		app.browser(t).wantLoginError("/auth/login", "no_access")
	}
	app.idp.Override(map[string]any{"email_verified": nil, "xms_edov": true})
	app.login(t, "alice").want(200, "GET", "/v1/me", "")
}

// staff adds someone with a new role that lets them do only this, and signs them in.
func (a *testApp) staff(t *testing.T, name string, permissions ...string) *browser {
	t.Helper()
	if permissions == nil {
		permissions = []string{}
	}
	a.exec(t, `WITH r AS (INSERT INTO staff_role (name, permissions) VALUES ($1, $2) RETURNING id)
		INSERT INTO users (name, email, role_id, status) SELECT $1, $1 || '@example.com', id, 'invited' FROM r`, name, permissions)
	return a.login(t, name)
}

func TestBuiltInRoles(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	for id, role := range map[int]string{2: "editor", 3: "viewer"} {
		alice.want(201, "POST", "/v1/users", fmt.Sprintf(`{"name":"X","email":"%s@example.com","roleId":%d,"status":"invited"}`, role, id))
	}
	viewer, editor := app.login(t, "viewer"), app.login(t, "editor")

	viewer.want(200, "GET", "/v1/customers", "")
	viewer.want(403, "POST", "/v1/customers", `{"firstName":"A"}`)
	editor.want(201, "POST", "/v1/customers", `{"firstName":"A"}`)
	for _, b := range []*browser{viewer, editor} {
		b.want(403, "GET", "/v1/users", "")
		b.want(403, "GET", "/v1/roles", "")
		b.want(403, "PATCH", "/v1/users/1", `{"roleId":1}`)
	}
	// Someone must stay in charge.
	alice.want(409, "PATCH", "/v1/users/1", `{"roleId":2}`)
	alice.want(409, "DELETE", "/v1/users/1", "")
	alice.want(409, "PATCH", "/v1/users/1", `{"roleId":12345}`)
}

func TestPermissions(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	seller := app.staff(t, "seller", "orders.view", "orders.pay")
	seller.want(200, "GET", "/v1/orders", "")
	seller.want(403, "GET", "/v1/dashboard/summary", "")
	// The to-do list is for everyone, but only with what they may see.
	var todo struct{ Orders, Stock any }
	seller.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
	if todo.Orders == nil || todo.Stock != nil {
		t.Errorf("seller's to-do: %+v", todo)
	}
	var accounts struct{ Sales, Profit any }
	app.staff(t, "accounts", "reports.view").want(200, "GET", "/v1/dashboard/summary", "").decode(t, &accounts)
	if accounts.Sales == nil || accounts.Profit != nil {
		t.Errorf("profit without costs.view: %+v", accounts)
	}
	seller.want(403, "GET", "/v1/customers", "")
	// Allowed gets past the check: there is no such order.
	key := `"key":"6d6b0a5c-6d0e-4a0b-9a35-111111111111"`
	seller.want(404, "POST", "/v1/orders/99/payments", `{`+key+`,"amount":1,"gateway":"cash"}`)
	seller.want(403, "POST", "/v1/orders/99/refunds", `{`+key+`,"amount":1,"keepOwing":false}`)
	seller.want(403, "POST", "/v1/orders/batch/shipments", `{`+key+`,"items":[{"orderId":99}]}`)

	// A change to a role counts from the next request on.
	app.exec(t, `UPDATE staff_role SET permissions = '{customers.view}' WHERE name = 'seller'`)
	seller.want(403, "GET", "/v1/orders", "")
	seller.want(200, "GET", "/v1/customers", "")

	var me struct {
		Role        string
		Admin       bool
		Permissions []string
	}
	seller.want(200, "GET", "/v1/me", "").decode(t, &me)
	if me.Role != "seller" || me.Admin || !slices.Equal(me.Permissions, []string{"customers.view"}) {
		t.Errorf("seller: %+v", me)
	}
	alice.want(200, "GET", "/v1/me", "").decode(t, &me)
	if !me.Admin || !slices.Contains(me.Permissions, "orders.refund") {
		t.Errorf("admin: %+v", me)
	}
}

func TestManageRoles(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	var role struct {
		ID          int64
		Name        string
		Permissions []string
		MemberCount int
	}
	alice.want(201, "POST", "/v1/roles", `{"name":"Thu ngân","permissions":["orders.refund"]}`).decode(t, &role)
	if !slices.Equal(role.Permissions, []string{"orders.refund", "orders.view"}) {
		t.Errorf("without what refunds need: %v", role.Permissions)
	}
	path := fmt.Sprintf("/v1/roles/%d", role.ID)
	alice.want(422, "POST", "/v1/roles", `{"name":"X","permissions":["orders.everything"]}`)
	alice.want(409, "POST", "/v1/roles", `{"name":"THU NGÂN"}`)
	alice.want(201, "POST", "/v1/users", fmt.Sprintf(`{"name":"Bob","email":"bob@example.com","roleId":%d,"status":"invited"}`, role.ID))
	bob := app.login(t, "bob")
	bob.want(200, "GET", "/v1/orders", "")
	for _, method := range []string{"GET", "PATCH", "DELETE"} {
		bob.want(403, method, path, `{"permissions":["orders.cancel"]}`)
	}

	// The role is changed for everyone who has it.
	alice.want(200, "PATCH", path, `{"permissions":["customers.view"]}`).decode(t, &role)
	if role.Name != "Thu ngân" || role.MemberCount != 1 {
		t.Errorf("after the change: %+v", role)
	}
	bob.want(403, "GET", "/v1/orders", "")
	bob.want(200, "GET", "/v1/customers", "")

	alice.want(409, "DELETE", path, "")
	alice.want(200, "PATCH", "/v1/users/2", `{"roleId":3}`)
	alice.want(204, "DELETE", path, "")
	alice.want(404, "GET", path, "")
	alice.want(404, "DELETE", path, "")

	// Someone must be able to do everything.
	alice.want(409, "PATCH", "/v1/roles/1", `{"permissions":[]}`)
	alice.want(409, "DELETE", "/v1/roles/1", "")
}

// A role that comes with the shop can be saved as it is.
func TestRolesAreComplete(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	var roles struct {
		Items []struct {
			Name        string
			Admin       bool
			Permissions []string
		}
	}
	alice.want(200, "GET", "/v1/roles", "").decode(t, &roles)
	if len(roles.Items) != 6 {
		t.Errorf("%d roles, want 6", len(roles.Items))
	}
	for _, role := range roles.Items {
		if role.Admin {
			continue
		}
		complete, err := auth.Complete(role.Permissions)
		if err != nil {
			t.Fatal(err)
		}
		if !slices.Equal(slices.Sorted(slices.Values(role.Permissions)), complete) {
			t.Errorf("%s has %v, needs %v", role.Name, role.Permissions, complete)
		}
	}
}

// People without contacts.view get masked contact details everywhere, and can't
// find them out through the search either.
func TestContactsAreMasked(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	address := `{"first_name":"Mai","last_name":"Lê","phone":"0912 345 678","address1":"12 Hàng Bông","city":"Hà Nội"}`
	alice.want(201, "POST", "/v1/customers", `{"firstName":"Mai","lastName":"Lê","email":"mai@example.com","phone":"0901234567","addresses":[`+address+`]}`)
	alice.want(201, "POST", "/v1/customers", `{"phone":"0987654321"}`)
	app.exec(t, `INSERT INTO orders (number, currency, subtotal, email, phone, shipping_address, billing_address)
		VALUES ('#1', 'VND', 0, 'mai@example.com', '+84901234567', $1::jsonb, $1::jsonb)`, address)
	app.exec(t, `WITH p AS (INSERT INTO product (title, handle, status) VALUES ('Áo', 'ao', 'active') RETURNING id),
		i AS (INSERT INTO inventory_item (sku) VALUES ('A') RETURNING id),
		v AS (INSERT INTO product_variant (product_id, inventory_item_id, title, position, price) SELECT p.id, i.id, 'Default Title', 1, 100 FROM p, i RETURNING id),
		c AS (INSERT INTO cart (id, currency, email, phone, shipping_address, billing_address, draft) VALUES ('6d6b0a5c-6d0e-4a0b-9a35-222222222222', 'VND', 'mai@example.com', '+84901234567', $1::jsonb, $1::jsonb, true) RETURNING id)
		INSERT INTO cart_line (cart_id, variant_id, quantity) SELECT c.id, v.id, 1 FROM c, v`, address)

	viewer := app.staff(t, "looker", "orders.view", "customers.view", "export")
	secrets := []string{"mai@example", "901234567", "345 678", "Hàng Bông", "987654321"}
	paths := []string{"/v1/customers", "/v1/customers/export", "/v1/customers/1", "/v1/customers/2", "/v1/orders", "/v1/orders/export", "/v1/orders/1",
		"/v1/draft-orders", "/v1/draft-orders/export", "/v1/draft-orders/6d6b0a5c-6d0e-4a0b-9a35-222222222222"}
	for _, path := range paths {
		body := viewer.want(200, "GET", path, "").body
		if !strings.Contains(body, "••••") {
			t.Errorf("%s has nothing masked: %s", path, body)
		}
		for _, secret := range secrets {
			if strings.Contains(body, secret) {
				t.Errorf("%s shows %q", path, secret)
			}
		}
		if strings.Contains(alice.want(200, "GET", path, "").body, "••••") {
			t.Errorf("%s is masked for an admin", path)
		}
	}
	if body := viewer.want(200, "GET", "/v1/customers", "").body; !strings.Contains(body, `"09••••4567"`) || !strings.Contains(body, `"m••••@example.com"`) {
		t.Errorf("customers: %s", body)
	}

	for _, test := range []struct {
		q             string
		viewer, admin int
	}{
		{"0901 234 567", 1, 1}, {"+84901234567", 1, 1}, {"MAI@example.com", 1, 1}, {"Lê Mai", 1, 1},
		{"0901", 0, 1}, {"4567", 0, 1}, {"090123456", 0, 1}, {"example.com", 0, 1},
	} {
		for _, path := range []string{"/v1/customers", "/v1/orders", "/v1/draft-orders"} {
			var found struct{ Total int }
			viewer.want(200, "GET", path+"?q="+url.QueryEscape(test.q), "").decode(t, &found)
			if found.Total != test.viewer {
				t.Errorf("%s, %q: the viewer finds %d, want %d", path, test.q, found.Total, test.viewer)
			}
			alice.want(200, "GET", path+"?q="+url.QueryEscape(test.q), "").decode(t, &found)
			if found.Total != test.admin {
				t.Errorf("%s, %q: the admin finds %d, want %d", path, test.q, found.Total, test.admin)
			}
		}
	}
}

// Someone who may edit products but not see their costs leaves the costs alone.
func TestCostsAreHidden(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	type product struct {
		ID       int64
		Variants []struct {
			ID       int64
			UnitCost *int64
		}
	}
	variant := `{"optionValues":[],"price":%d,"unitCost":%s,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false%s}`
	var saved, seen product
	alice.want(201, "POST", "/v1/products", `{"title":"Áo","handle":"ao","status":"active","options":[],"variants":[`+fmt.Sprintf(variant, 100, "40", "")+`]}`).decode(t, &saved)
	path := fmt.Sprintf("/v1/products/%d", saved.ID)
	change := func(price int, cost string) string {
		return `{"options":[],"variants":[` + fmt.Sprintf(variant, price, cost, fmt.Sprintf(`,"id":%d`, saved.Variants[0].ID)) + `]}`
	}

	editor := app.staff(t, "stylist", "products.view", "products.edit")
	editor.want(200, "GET", path, "").decode(t, &seen)
	if seen.Variants[0].UnitCost != nil {
		t.Error("the cost is sent to someone who may not see it")
	}
	for _, cost := range []string{"null", "7"} {
		editor.want(200, "PATCH", path, change(120, cost))
		alice.want(200, "GET", path, "").decode(t, &saved)
		if saved.Variants[0].UnitCost == nil || *saved.Variants[0].UnitCost != 40 {
			t.Errorf("sending %s changed the cost to %v", cost, saved.Variants[0].UnitCost)
		}
	}
	alice.want(200, "PATCH", path, change(120, "null")).decode(t, &saved)
	if saved.Variants[0].UnitCost != nil {
		t.Error("an admin can't clear the cost")
	}
}

func TestExport(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	for i := range 101 {
		app.exec(t, `INSERT INTO customer (first_name) VALUES ($1)`, fmt.Sprintf("Mai %d", i))
	}
	bob := app.staff(t, "bob", "customers.view", "export")
	var page struct {
		Items []any
		Total int
	}
	bob.want(200, "GET", "/v1/customers/export?q=mai&page=3", "").decode(t, &page)
	if len(page.Items) != 101 || page.Total != 101 {
		t.Errorf("exported %d of %d rows, want all 101", len(page.Items), page.Total)
	}
	// Only what they can see, and only with the permission to export.
	bob.want(403, "GET", "/v1/orders/export", "")
	bob.want(403, "GET", "/v1/users/export", "")
	app.staff(t, "carol", "customers.view").want(403, "GET", "/v1/customers/export", "")
	alice.want(200, "GET", "/v1/users/export", "")

	log := get[string](t, app, `SELECT string_agg(actor || ' ' || action || ' ' || subject || ' ' || (details->>'rows'), ', ' ORDER BY id) FROM activity`)
	if want := "bob export customers 101, alice export users 3"; log != want {
		t.Errorf("logged %q, want %q", log, want)
	}
}

func TestActivity(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	bob := app.staff(t, "bob", "products.view", "products.edit", "customers.view", "customers.edit", "contacts.view", "discounts.view", "discounts.edit")

	variant := `{"id":%d,"optionValues":[],"price":%d,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false}`
	var product struct{ Variants []struct{ ID int64 } }
	bob.want(201, "POST", "/v1/products", `{"title":"Áo","handle":"ao","status":"draft","options":[],"variants":[`+fmt.Sprintf(variant, 0, 100)+`]}`).decode(t, &product)
	price := `{"options":[],"variants":[` + fmt.Sprintf(variant, product.Variants[0].ID, 150) + `]}`
	bob.want(200, "PATCH", "/v1/products/1", price)
	bob.want(200, "PATCH", "/v1/products/1", price) // Changes nothing.
	bob.want(200, "POST", "/v1/products/batch", `{"productIds":[1],"status":"active"}`)
	bob.want(422, "PATCH", "/v1/products/1", `{"title":""}`)
	bob.want(201, "POST", "/v1/discounts", `{"title":"Tết","method":"code","kind":"amount_off_order","valueType":"percentage","value":1000,"startsAt":"2026-01-01T00:00:00Z","codes":["TET"]}`)
	bob.want(200, "PATCH", "/v1/discounts/1", `{"value":2000,"codes":["XUAN"]}`)
	bob.want(201, "POST", "/v1/customers", `{"firstName":"Mai","phone":"0901234567"}`)
	bob.want(200, "PATCH", "/v1/customers/1", `{"phone":"0907654321","state":"disabled"}`)
	alice.want(201, "POST", "/v1/roles", `{"name":"Kho 2","permissions":["products.view"]}`)
	alice.want(200, "PATCH", "/v1/users/2", `{"roleId":2}`)
	alice.want(204, "DELETE", "/v1/customers/1", "")

	type entry struct {
		Actor, Action, Subject, Title string
		Details                       struct {
			Changes []struct {
				Field, Item, Kind string
				From, To          any
			}
		}
	}
	read := func(query string) []string {
		var page struct{ Items []entry }
		body := alice.want(200, "GET", "/v1/activity?dir=asc&pageSize=100"+query, "")
		if strings.Contains(body.body, "765432") {
			t.Error("the log keeps a customer's phone number")
		}
		body.decode(t, &page)
		lines := []string{}
		for _, e := range page.Items {
			line := e.Actor + " " + e.Action + " " + e.Subject + " " + e.Title
			for _, c := range e.Details.Changes {
				line += "; " + strings.TrimSpace(c.Kind+" "+c.Field+" "+c.Item)
				if c.Kind == "changed" {
					line += fmt.Sprintf(" %v>%v", c.From, c.To)
				}
			}
			lines = append(lines, line)
		}
		return lines
	}
	want := []string{
		"bob create products Áo",
		"bob update products Áo; changed price Default Title 100>150",
		"bob update products Áo; changed status draft>active",
		"bob create discounts Tết",
		"bob update discounts Tết; removed codes TET; added codes XUAN; changed percentage 1000>2000",
		"bob create customers ", // Deleted below, so the log forgets the name.
		"bob update customers ; edited phone; changed state guest>disabled",
		"alice create roles Kho 2; changed name <nil>>Kho 2; added permissions products.view",
		"alice update users bob; changed role bob>Biên tập viên",
		"alice delete customers ",
	}
	if got := read(""); !slices.Equal(got, want) {
		t.Errorf("got:\n%s\nwant:\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
	if got := read("&actorId=1&subject=customers"); !slices.Equal(got, want[9:]) {
		t.Errorf("filtered: %v", got)
	}
	if got := read("&q=tet"); !slices.Equal(got, want[3:5]) {
		t.Errorf("searched: %v", got)
	}
	if got := read("&to=2020-01-01"); len(got) != 0 {
		t.Errorf("before the shop opened: %v", got)
	}
	bob.want(403, "GET", "/v1/activity", "")

	// Removing someone keeps what they did.
	alice.want(204, "DELETE", "/v1/users/2", "")
	if got := read("&action=create"); len(got) != 4 || got[0] != want[0] {
		t.Errorf("after removing bob: %v", got)
	}
}

// Someone whose role allows nothing reaches only their own settings, and the
// lists that forms choose from.
func TestRoleWithoutPermissions(t *testing.T) {
	app := newTestApp(t)
	app.login(t, "alice")
	b := app.staff(t, "nobody")
	open := []string{}
	b.eachRoute(func(method, path, address string) {
		if b.do(method, address, "").status != http.StatusForbidden {
			open = append(open, method+" "+path)
		}
	})
	slices.Sort(open)
	want := []string{
		"DELETE /v1/list-columns/{list}", "DELETE /v1/saved-views/{id}",
		"GET /v1/categories", "GET /v1/categories/{id}", "GET /v1/channels", "GET /v1/countries", "GET /v1/customer-groups", "GET /v1/dashboard/todo", "GET /v1/language", "GET /v1/list-settings", "GET /v1/locations",
		"GET /v1/me", "GET /v1/payment-gateway", "GET /v1/payment-settings", "GET /v1/regional-settings", "GET /v1/return-settings", "GET /v1/shipping-zones", "GET /v1/shipping-zones/{id}", "GET /v1/tax-settings", "GET /v1/website-pages", "GET /v1/website-pages/{id}", "GET /v1/website-pages/{id}/schedule", "GET /v1/website-pages/{id}/versions", "GET /v1/website-pages/{id}/versions/{version}", "GET /v1/website-schedule", "GET /v1/website-settings", "GET /v1/website-versions", "GET /v1/website-versions/{id}",
		"PATCH /v1/me", "PATCH /v1/saved-views/{id}", "POST /v1/saved-views", "PUT /v1/list-columns/{list}",
	}
	if !slices.Equal(open, want) {
		t.Errorf("open to everyone:\n got %q\nwant %q", open, want)
	}
	// This one leaves out what they may not see, which is all of it.
	var todo struct{ Orders, Stock any }
	b.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
	if todo.Orders != nil || todo.Stock != nil {
		t.Errorf("to-do of someone without permissions: %+v", todo)
	}
}

func TestInitialStockNeedsPermission(t *testing.T) {
	app := newTestApp(t)
	app.login(t, "alice")
	b := app.staff(t, "writer", "products.view", "products.edit")
	product := func(stock int) string {
		return fmt.Sprintf(`{"title":"A","handle":"a","status":"active","options":[],"variants":[{"optionValues":[],"price":1000,"taxable":true,"oversell":false,"sku":"","tracked":true,"requiresShipping":true,"initialStock":%d}]}`, stock)
	}
	b.want(403, "POST", "/v1/products", product(5))
	b.want(201, "POST", "/v1/products", product(0))
}
