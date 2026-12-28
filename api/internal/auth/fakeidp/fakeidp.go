// Package fakeidp is an OpenID Connect provider for tests. It approves every
// login at once and checks the client secret and PKCE like a real one.
package fakeidp

import (
	"crypto/rand"
	"crypto/rsa"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"sync"
	"testing"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/coreos/go-oidc/v3/oidc/oidctest"
	"golang.org/x/oauth2"
)

// Credentials the API must use.
const (
	ClientID     = "test-client"
	ClientSecret = "test-secret"
)

// Provider is a running fake identity provider.
type Provider struct {
	URL string

	key *rsa.PrivateKey

	mu     sync.Mutex
	user   string
	claims map[string]any
	codes  map[string]url.Values
}

// signingKey is made once for all tests of a package: making one takes more CPU
// time than the rest of a short test.
var signingKey = sync.OnceValues(func() (*rsa.PrivateKey, error) { return rsa.GenerateKey(rand.Reader, 2048) })

// New starts a provider that stops when the test ends.
func New(t testing.TB) *Provider {
	t.Helper()
	key, err := signingKey()
	if err != nil {
		t.Fatal(err)
	}
	p := &Provider{key: key, user: "alice", codes: map[string]url.Values{}}
	discovery := &oidctest.Server{PublicKeys: []oidctest.PublicKey{
		{PublicKey: key.Public(), KeyID: "k1", Algorithm: oidc.RS256},
	}}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /auth", p.authorize)
	mux.HandleFunc("POST /token", p.token)
	mux.Handle("/", discovery)
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	p.URL = srv.URL
	discovery.SetIssuer(srv.URL)
	return p
}

// LoginAs sets who the next logins are for.
func (p *Provider) LoginAs(subject string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.user = subject
}

// Override replaces claims in the tokens issued from now on.
func (p *Provider) Override(claims map[string]any) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.claims = claims
}

func (p *Provider) authorize(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if q.Get("client_id") != ClientID || q.Get("code_challenge_method") != "S256" {
		http.Error(w, "bad request", http.StatusBadRequest)
		return
	}
	code := rand.Text()
	p.mu.Lock()
	q.Set("sub", p.user)
	p.codes[code] = q
	p.mu.Unlock()
	back := url.Values{"code": {code}, "state": {q.Get("state")}}
	http.Redirect(w, r, q.Get("redirect_uri")+"?"+back.Encode(), http.StatusFound)
}

func (p *Provider) token(w http.ResponseWriter, r *http.Request) {
	id, secret, ok := r.BasicAuth()
	if !ok {
		id, secret = r.PostFormValue("client_id"), r.PostFormValue("client_secret")
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	q, known := p.codes[r.PostFormValue("code")]
	if !known || id != ClientID || secret != ClientSecret ||
		oauth2.S256ChallengeFromVerifier(r.PostFormValue("code_verifier")) != q.Get("code_challenge") {
		http.Error(w, `{"error":"invalid_grant"}`, http.StatusBadRequest)
		return
	}
	delete(p.codes, r.PostFormValue("code"))

	sub := q.Get("sub")
	claims := map[string]any{
		"iss": p.URL, "aud": ClientID, "sub": sub, "nonce": q.Get("nonce"),
		"exp": time.Now().Add(time.Hour).Unix(), "email": sub + "@example.com", "email_verified": true, "name": sub,
	}
	for k, v := range p.claims {
		claims[k] = v
	}
	raw, err := json.Marshal(claims)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]any{
		"access_token": "unused", "token_type": "Bearer",
		"id_token": oidctest.SignIDToken(p.key, "k1", oidc.RS256, string(raw)),
	})
}
