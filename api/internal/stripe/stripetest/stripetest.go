// Package stripetest is a Stripe for tests: it keeps checkout pages and refunds the way the real one does, and takes no money.
package stripetest

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// Key is the only one that the server knows, and Secret signs its reports.
const (
	Key    = "sk_test_shop"
	Secret = "whsec_shop"
)

// Server is a running Stripe.
type Server struct {
	URL string

	mu       sync.Mutex
	answers  map[string][]byte // By Idempotency-Key.
	sessions map[string]map[string]any
	forms    []url.Values
	refunds  []url.Values
	refusal  string
	down     bool
}

// New starts a server that stops when the test ends.
func New(t testing.TB) *Server {
	t.Helper()
	s := &Server{answers: map[string][]byte{}, sessions: map[string]map[string]any{}}
	mux := http.NewServeMux()
	mux.HandleFunc("POST /v1/checkout/sessions", s.open)
	mux.HandleFunc("GET /v1/checkout/sessions/{id}", s.look)
	mux.HandleFunc("POST /v1/checkout/sessions/{id}/expire", s.expire)
	mux.HandleFunc("POST /v1/refunds", s.refund)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		_ = r.ParseForm()
		key := r.Header.Get("Idempotency-Key")
		switch {
		case s.down:
			w.WriteHeader(http.StatusBadGateway)
		case r.Header.Get("Authorization") != "Bearer "+Key:
			refuse(w, http.StatusUnauthorized, "", "Invalid API Key provided")
		case r.Header.Get("Stripe-Version") == "":
			refuse(w, http.StatusBadRequest, "", "no version")
		case s.answers[key] != nil:
			_, _ = w.Write(s.answers[key])
		default:
			rec := httptest.NewRecorder()
			mux.ServeHTTP(rec, r)
			if key != "" && rec.Code == http.StatusOK {
				s.answers[key] = rec.Body.Bytes()
			}
			w.WriteHeader(rec.Code)
			_, _ = w.Write(rec.Body.Bytes())
		}
	}))
	t.Cleanup(srv.Close)
	s.URL = srv.URL
	return s
}

func refuse(w http.ResponseWriter, status int, param, message string) {
	w.WriteHeader(status)
	answer(w, map[string]any{"error": map[string]any{"type": "invalid_request_error", "param": param, "message": message}})
}

func answer(w http.ResponseWriter, body any) { _ = json.NewEncoder(w).Encode(body) }

func (s *Server) open(w http.ResponseWriter, r *http.Request) {
	s.forms = append(s.forms, r.PostForm)
	if strings.HasSuffix(r.PostFormValue("customer_email"), ".invalid") {
		refuse(w, http.StatusBadRequest, "customer_email", "Invalid email address")
		return
	}
	id := fmt.Sprintf("cs_test_%d", len(s.sessions)+1)
	amount, _ := strconv.ParseInt(r.PostFormValue("line_items[0][price_data][unit_amount]"), 10, 64)
	expires, _ := strconv.ParseInt(r.PostFormValue("expires_at"), 10, 64)
	s.sessions[id] = map[string]any{
		"id": id, "object": "checkout.session", "url": "https://checkout.stripe.test/" + id, "status": "open", "payment_status": "unpaid", "payment_intent": nil,
		"amount_total": amount, "currency": r.PostFormValue("line_items[0][price_data][currency]"), "expires_at": expires, "client_reference_id": r.PostFormValue("client_reference_id"),
	}
	answer(w, s.sessions[id])
}

func (s *Server) look(w http.ResponseWriter, r *http.Request) {
	session, ok := s.sessions[r.PathValue("id")]
	if !ok {
		refuse(w, http.StatusNotFound, "id", "No such checkout.session")
		return
	}
	if intent, ok := session["payment_intent"].(map[string]any); ok && r.FormValue("expand[]") != "payment_intent" {
		session = maps.Clone(session)
		session["payment_intent"] = intent["id"]
	}
	answer(w, session)
}

func (s *Server) expire(w http.ResponseWriter, r *http.Request) {
	session := s.sessions[r.PathValue("id")]
	if session["status"] != "open" {
		refuse(w, http.StatusBadRequest, "session", "Only Checkout Sessions with a status in [open] can be expired.")
		return
	}
	session["status"] = "expired"
	answer(w, session)
}

func (s *Server) refund(w http.ResponseWriter, r *http.Request) {
	if s.refusal != "" {
		refuse(w, http.StatusBadRequest, "amount", s.refusal)
		return
	}
	s.refunds = append(s.refunds, r.PostForm)
	answer(w, map[string]any{"id": fmt.Sprintf("re_%d", len(s.refunds)), "object": "refund", "status": "pending"})
}

// End says how it went on the last page: "paid", "processing", "failed" or "expired". It returns the page's ID.
func (s *Server) End(how string) (id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	id = fmt.Sprintf("cs_test_%d", len(s.sessions))
	session := s.sessions[id]
	session["status"] = "complete"
	switch how {
	case "paid":
		session["payment_status"], session["payment_intent"] = "paid", map[string]any{"id": "pi_" + id, "status": "succeeded"}
	case "processing":
		session["payment_intent"] = map[string]any{"id": "pi_" + id, "status": "processing"}
	case "failed":
		session["payment_intent"] = map[string]any{"id": "pi_" + id, "status": "requires_payment_method"}
	case "expired":
		session["status"] = "expired"
	}
	return id
}

// RefuseRefunds makes refunds fail with a message, until it's empty.
func (s *Server) RefuseRefunds(message string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.refusal = message
}

// Break stops the server from answering, or mends it.
func (s *Server) Break(down bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.down = down
}

// Pages lists the forms that made one, and Refunds those that gave money back.
func (s *Server) Pages() []url.Values {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.forms
}

// Refunds lists them.
func (s *Server) Refunds() []url.Values {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.refunds
}

// Report is a report about something, with the header that signs it.
func Report(event, id, status string, at time.Time) (body, signature string) {
	body = fmt.Sprintf(`{"id":"evt_1","object":"event","type":%q,"data":{"object":{"id":%q,"status":%q}}}`, event, id, status)
	mac := hmac.New(sha256.New, []byte(Secret))
	_, _ = fmt.Fprintf(mac, "%d.%s", at.Unix(), body)
	return body, fmt.Sprintf("t=%d,v1=%s,v0=ab", at.Unix(), hex.EncodeToString(mac.Sum(nil)))
}
