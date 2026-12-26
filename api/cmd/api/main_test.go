package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth/fakeidp"
	"github.com/vanthao03596/tanstack-admin/api/internal/config"
	"github.com/vanthao03596/tanstack-admin/api/internal/postgres/pgtest"
)

// testApp is the whole API, wired as in production, with a real database and a
// fake identity provider.
type testApp struct {
	url  string
	idp  *fakeidp.Provider
	pool *pgxpool.Pool
	jobs *river.Client[pgx.Tx]
}

func newTestApp(t *testing.T) *testApp {
	t.Helper()
	t.Parallel()
	a := &testApp{pool: pgtest.New(t), idp: fakeidp.New(t)}
	srv := httptest.NewUnstartedServer(nil)
	a.url = "http://" + srv.Listener.Addr().String()
	handler, jobs, err := build(t.Context(), config.Config{
		BaseURL: a.url, OIDCIssuer: a.idp.URL, OIDCClientID: fakeidp.ClientID, OIDCClientSecret: fakeidp.ClientSecret,
		FirstAdminEmail: "alice@example.com", SessionTTL: time.Hour, PaymentGateway: "fake",
		Shop: config.Shop{Currency: "VND", Timezone: "Asia/Ho_Chi_Minh", TaxRateBps: 1000},
	}, a.pool)
	if err != nil {
		t.Fatal(err)
	}
	a.jobs = jobs
	srv.Config.Handler = handler
	srv.Start()
	t.Cleanup(srv.Close)
	return a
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
	var hashLen int
	if err := app.pool.QueryRow(t.Context(), "SELECT length(token_hash) FROM sessions").Scan(&hashLen); err != nil || hashLen != 32 {
		t.Errorf("token_hash length = %d, err = %v", hashLen, err)
	}

	b.want(204, "POST", "/auth/logout", "")
	b.want(401, "GET", "/v1/me", "")
	var sessions int
	if err := app.pool.QueryRow(t.Context(), "SELECT count(*) FROM sessions").Scan(&sessions); err != nil || sessions != 0 {
		t.Errorf("sessions after logout = %d, err = %v", sessions, err)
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
	if _, err := app.pool.Exec(t.Context(), "UPDATE sessions SET expires_at = now()"); err != nil {
		t.Fatal(err)
	}
	b.want(401, "GET", "/v1/me", "")
}

func TestEveryAPIRouteNeedsLogin(t *testing.T) {
	app := newTestApp(t)
	b := app.browser(t)
	var spec struct {
		Paths map[string]map[string]any
	}
	b.want(200, "GET", "/openapi.json", "").decode(t, &spec)
	if len(spec.Paths) == 0 {
		t.Fatal("no paths in the OpenAPI document")
	}
	for path, ops := range spec.Paths {
		for method := range ops {
			path := regexp.MustCompile(`\{\w+\}`).ReplaceAllString(path, "1")
			b.want(401, strings.ToUpper(method), path, "")
		}
	}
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
}

// staff adds someone with a new role that lets them do only this, and signs them in.
func (a *testApp) staff(t *testing.T, name string, permissions ...string) *browser {
	t.Helper()
	if permissions == nil {
		permissions = []string{}
	}
	if _, err := a.pool.Exec(t.Context(), `WITH r AS (INSERT INTO staff_role (name, permissions) VALUES ($1, $2) RETURNING id)
		INSERT INTO users (name, email, role_id, status) SELECT $1, $1 || '@example.com', id, 'invited' FROM r`, name, permissions); err != nil {
		t.Fatal(err)
	}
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
	seller.want(403, "GET", "/v1/customers", "")
	// Allowed gets past the check: there is no such order.
	key := `"key":"6d6b0a5c-6d0e-4a0b-9a35-111111111111"`
	seller.want(404, "POST", "/v1/orders/99/payments", `{`+key+`,"amount":1,"gateway":"cash"}`)
	seller.want(403, "POST", "/v1/orders/99/refunds", `{`+key+`,"amount":1,"keepOwing":false}`)
	seller.want(403, "POST", "/v1/orders/batch/shipments", `{`+key+`,"items":[{"orderId":99}]}`)

	// A change to a role counts from the next request on.
	if _, err := app.pool.Exec(t.Context(), `UPDATE staff_role SET permissions = '{customers.view}' WHERE name = 'seller'`); err != nil {
		t.Fatal(err)
	}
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

// Someone whose role allows nothing reaches only their own settings, and the
// lists that forms choose from.
func TestRoleWithoutPermissions(t *testing.T) {
	app := newTestApp(t)
	app.login(t, "alice")
	b := app.staff(t, "nobody")
	var spec struct {
		Paths map[string]map[string]any
	}
	b.want(200, "GET", "/openapi.json", "").decode(t, &spec)
	open := []string{}
	for path, ops := range spec.Paths {
		for method := range ops {
			address := regexp.MustCompile(`\{\w+\}`).ReplaceAllString(path, "1")
			if b.do(strings.ToUpper(method), address, "").status != http.StatusForbidden {
				open = append(open, strings.ToUpper(method)+" "+path)
			}
		}
	}
	slices.Sort(open)
	want := []string{
		"DELETE /v1/list-columns/{list}", "DELETE /v1/saved-views/{id}",
		"GET /v1/categories", "GET /v1/channels", "GET /v1/customer-groups", "GET /v1/list-settings", "GET /v1/locations",
		"GET /v1/me", "GET /v1/payment-gateway", "GET /v1/shipping-zones", "GET /v1/shipping-zones/{id}",
		"PATCH /v1/saved-views/{id}", "POST /v1/saved-views", "PUT /v1/list-columns/{list}",
	}
	if !slices.Equal(open, want) {
		t.Errorf("open to everyone:\n got %q\nwant %q", open, want)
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
