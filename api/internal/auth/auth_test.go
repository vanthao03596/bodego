package auth

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth/fakeidp"
	"github.com/vanthao03596/tanstack-admin/api/internal/dbgen"
	"github.com/vanthao03596/tanstack-admin/api/internal/httpapi"
	"github.com/vanthao03596/tanstack-admin/api/internal/postgres/pgtest"
)

func TestOnlyPublicOperationsSkipLogin(t *testing.T) {
	s, err := New(t.Context(), nil, Config{Issuer: fakeidp.New(t).URL, ClientID: fakeidp.ClientID, BaseURL: "http://localhost"})
	if err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	api := httpapi.NewAPI(mux, "test", "1", s.Components(), s.Middleware)
	ok := func(context.Context, *struct{}) (*struct{}, error) { return nil, nil }
	huma.Get(api, "/private", ok)
	huma.Get(api, "/public", ok, func(o *huma.Operation) { o.Security = Public })
	for path, want := range map[string]int{"/private": http.StatusUnauthorized, "/public": http.StatusNoContent} {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		if w.Code != want {
			t.Errorf("%s: got %d, want %d", path, w.Code, want)
		}
	}
}

func TestCookiesAreLockedDownOverHTTPS(t *testing.T) {
	s, err := New(t.Context(), nil, Config{
		Issuer: fakeidp.New(t).URL, ClientID: fakeidp.ClientID, BaseURL: "https://api.example.com",
	})
	if err != nil {
		t.Fatal(err)
	}
	w := httptest.NewRecorder()
	s.setCookie(w, "session", "token", time.Hour)
	want := "__Host-session=token; Path=/; Max-Age=3600; HttpOnly; Secure; SameSite=Lax"
	if got := w.Header().Get("Set-Cookie"); got != want {
		t.Errorf("\n got %s\nwant %s", got, want)
	}
}

func TestCleanupDeletesOnlyExpiredSessions(t *testing.T) {
	pool := pgtest.New(t)
	ctx, q := t.Context(), dbgen.New(pool)
	user, err := q.CreateFirstAdmin(ctx, dbgen.CreateFirstAdminParams{Email: "a@example.com", Name: "A", Issuer: "i", Subject: "s"})
	if err != nil {
		t.Fatal(err)
	}
	for token, expires := range map[string]time.Time{"old": time.Now().Add(-time.Minute), "live": time.Now().Add(time.Hour)} {
		if err := q.CreateSession(ctx, dbgen.CreateSessionParams{TokenHash: hash(token), UserID: user.ID, ExpiresAt: expires}); err != nil {
			t.Fatal(err)
		}
	}
	if err := NewCleanupWorker(pool).Work(ctx, &river.Job[CleanupArgs]{}); err != nil {
		t.Fatal(err)
	}
	var left []byte
	if err := pool.QueryRow(ctx, "SELECT token_hash FROM sessions").Scan(&left); err != nil || string(left) != string(hash("live")) {
		t.Errorf("wrong session left, err = %v", err)
	}
}

func TestLoginOnlyReturnsToThisSite(t *testing.T) {
	for path, want := range map[string]string{
		"/orders?state=open": "/orders?state=open", "": "/", "orders": "/", "https://evil.example.com": "/",
		"//evil.example.com": "/", "/\\evil.example.com": "/", "/\t/evil.example.com": "/",
	} {
		if got := localPath(path); got != want {
			t.Errorf("localPath(%q) = %q, want %q", path, got, want)
		}
	}
}
