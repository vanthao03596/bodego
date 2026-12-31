package auth

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/danielgtaylor/huma/v2"
	"github.com/vanthao03596/bodego/api/internal/dbgen"
	"github.com/vanthao03596/bodego/api/internal/httpapi"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
	"golang.org/x/oauth2"
)

const scheme = "session"

// Public marks an operation as usable without login:
//
//	huma.Get(api, "/v1/status", handler, func(o *huma.Operation) { o.Security = auth.Public })
//
// Every other operation requires a session.
var Public = []map[string][]string{{}}

// flow is what must survive the round trip to the identity provider.
type flow struct{ State, Nonce, Verifier, Redirect string }

const flowTTL = 10 * time.Minute

// cookieName adds the __Host- prefix over HTTPS, which stops other subdomains
// from setting or shadowing the cookie.
func (s *Service) cookieName(name string) string {
	if s.secure {
		return "__Host-" + name
	}
	return name
}

func (s *Service) setCookie(w http.ResponseWriter, name, value string, maxAge time.Duration) {
	seconds := int(maxAge.Seconds())
	if value == "" {
		seconds = -1 // Delete the cookie.
	}
	http.SetCookie(w, &http.Cookie{ //nolint:gosec // Secure is only off for http:// in development.
		Name: s.cookieName(name), Value: value, Path: "/", MaxAge: seconds,
		HttpOnly: true, Secure: s.secure, SameSite: http.SameSiteLaxMode,
	})
}

// Components describes the session cookie in the OpenAPI document.
func (s *Service) Components() *huma.Components {
	return &huma.Components{SecuritySchemes: map[string]*huma.SecurityScheme{
		scheme: {Type: "apiKey", In: "cookie", Name: s.cookieName("session"), Description: "Set by /auth/login."},
	}}
}

type userKey struct{}

// Middleware rejects API calls without a valid session, unless the operation is
// marked Public.
func (s *Service) Middleware(api huma.API) func(huma.Context, func(huma.Context)) {
	return func(ctx huma.Context, next func(huma.Context)) {
		if isPublic(ctx.Operation()) {
			next(ctx)
			return
		}
		var token string
		if c, err := huma.ReadCookie(ctx, s.cookieName("session")); err == nil {
			token = c.Value
		}
		user, err := s.userForToken(ctx.Context(), token)
		if errors.Is(err, errNoSession) {
			_ = huma.WriteErr(api, ctx, http.StatusUnauthorized, "log in at /auth/login")
			return
		}
		if err != nil {
			_ = huma.WriteErr(api, ctx, http.StatusInternalServerError, "check session", err)
			return
		}
		ctx = huma.WithContext(ctx, text.With(ctx.Context(), text.Language(user.Language)))
		if !allowed(user, ctx.Operation()) {
			_ = huma.WriteErr(api, ctx, http.StatusForbidden, "", rest.Forbidden(msg.NotAllowed()))
			return
		}
		next(huma.WithValue(ctx, userKey{}, user))
	}
}

func isPublic(op *huma.Operation) bool {
	return slices.ContainsFunc(op.Security, func(req map[string][]string) bool { return len(req) == 0 })
}

// User returns the logged-in user. It panics on Public operations, which have none.
func User(ctx context.Context) Person { return ctx.Value(userKey{}).(Person) }

// As is for a job that does what someone asked for earlier. Without an ID, they aren't on the staff anymore.
func As(ctx context.Context, who Person) context.Context {
	return context.WithValue(ctx, userKey{}, who)
}

// Profile is the logged-in user as shown to clients.
type Profile struct {
	ID    int64  `json:"id"`
	Email string `json:"email"`
	Name  string `json:"name"`
	Role  string `json:"role" doc:"The role's name."`
	Admin bool   `json:"admin" doc:"Whether they may manage staff and roles."`
	// Admins get all of them.
	Permissions []string      `json:"permissions" nullable:"false" doc:"What they may do."`
	Language    text.Language `json:"language" doc:"What the panel and the messages of the API are in. It's the shop's until they choose."`
}

func (p Person) profile() Profile {
	return Profile{ID: p.ID, Email: p.Email, Name: p.Name, Role: p.Role, Admin: p.IsAdmin, Permissions: p.all(), Language: text.Language(p.Language)}
}

// Register adds the browser login routes and the ones for one's own account.
func (s *Service) Register(mux *http.ServeMux, api huma.API) {
	mux.HandleFunc("GET /auth/login", s.login)
	mux.HandleFunc("GET /auth/callback", s.callback)
	mux.HandleFunc("POST /auth/logout", s.logout)

	type output struct{ Body Profile }
	huma.Register(api, huma.Operation{
		OperationID: "get-me", Method: http.MethodGet, Path: "/v1/me", Summary: "Get the logged-in user",
		Errors: []int{http.StatusUnauthorized}, Metadata: map[string]any{accessKey: everyone},
	}, func(ctx context.Context, _ *struct{}) (*output, error) {
		return &output{User(ctx).profile()}, nil
	})
	huma.Register(api, huma.Operation{
		OperationID: "patch-me", Method: http.MethodPatch, Path: "/v1/me", Summary: "Choose the language of the panel",
		Errors: []int{http.StatusUnauthorized}, Metadata: map[string]any{accessKey: everyone},
	}, func(ctx context.Context, in *struct {
		Body struct {
			Language text.Language `json:"language"`
		}
	}) (*output, error) {
		u := User(ctx)
		u.Language = string(in.Body.Language)
		return &output{u.profile()}, s.q.SetUserLanguage(ctx, dbgen.SetUserLanguageParams{ID: u.ID, Language: u.Language})
	})
}

func (s *Service) login(w http.ResponseWriter, r *http.Request) {
	f := flow{
		State: rand.Text(), Nonce: rand.Text(), Verifier: oauth2.GenerateVerifier(),
		Redirect: localPath(r.URL.Query().Get("redirect")),
	}
	raw, _ := json.Marshal(f) // Only texts, so it can't fail.
	s.setCookie(w, "login", base64.RawURLEncoding.EncodeToString(raw), flowTTL)
	http.Redirect(w, r, s.oauth.AuthCodeURL(f.State, oidc.Nonce(f.Nonce), oauth2.S256ChallengeOption(f.Verifier)), http.StatusFound)
}

func (s *Service) callback(w http.ResponseWriter, r *http.Request) {
	// The login page explains the code. The reason itself only goes to the log.
	fail := func(reason string, err error) {
		slog.WarnContext(r.Context(), "login failed", "reason", reason, "err", err)
		code := "failed"
		if errors.Is(err, errNoAccess) {
			code = "no_access"
		}
		http.Redirect(w, r, "/login?error="+code, http.StatusFound)
	}
	f, err := s.readFlow(r)
	s.setCookie(w, "login", "", 0) // One attempt per login.
	if err != nil {
		fail("missing or broken login cookie", err)
		return
	}
	q := r.URL.Query()
	if q.Get("state") != f.State {
		fail("state mismatch", nil)
		return
	}
	if e := q.Get("error"); e != "" {
		fail("refused by identity provider", errors.New(e))
		return
	}
	token, expires, err := s.signIn(r.Context(), q.Get("code"), f)
	if err != nil {
		fail("sign in", err)
		return
	}
	s.setCookie(w, "session", token, time.Until(expires))
	http.Redirect(w, r, f.Redirect, http.StatusFound)
}

// localPath keeps the login from sending people to another site. Browsers read
// "//host" and "/\\host" as one, and drop control characters.
func localPath(path string) string {
	if len(path) > 1000 || !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") ||
		strings.ContainsFunc(path, func(r rune) bool { return r < ' ' || r == 0x7f || r == '\\' }) {
		return "/"
	}
	return path
}

func (s *Service) readFlow(r *http.Request) (flow, error) {
	var f flow
	c, err := r.Cookie(s.cookieName("login"))
	if err != nil {
		return f, err
	}
	raw, err := base64.RawURLEncoding.DecodeString(c.Value)
	if err != nil {
		return f, err
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		return f, err
	}
	if f.State == "" || f.Nonce == "" || f.Verifier == "" || f.Redirect == "" {
		return f, errors.New("incomplete login cookie")
	}
	return f, nil
}

func (s *Service) logout(w http.ResponseWriter, r *http.Request) {
	if c, err := r.Cookie(s.cookieName("session")); err == nil {
		if err := s.q.DeleteSession(r.Context(), hash(c.Value)); err != nil {
			slog.ErrorContext(r.Context(), "delete session", "err", err)
			httpapi.WriteProblem(w, http.StatusInternalServerError, "")
			return
		}
	}
	s.setCookie(w, "session", "", 0)
	w.WriteHeader(http.StatusNoContent)
}
