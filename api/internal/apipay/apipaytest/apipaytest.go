// Package apipaytest is an ApiPay for tests: it has two bank accounts and a sandbox, and reports the money that a test
// lets arrive.
package apipaytest

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// The keys that the server knows. TestKey is of the sandbox.
const (
	Key       = "live_shop_1a2b"
	TestKey   = "ak_test_shop_3c4d"
	SecretKey = "very-secret"
)

// The bank accounts. Customers of the first one pay to a virtual number.
const (
	Bank     = "bnk_mb"
	OffBank  = "bnk_off"
	TestBank = "test_bank_1"
)

// Webhook is where the server reports.
type Webhook struct {
	Address string   `json:"webhookUrl"`
	Banks   []string `json:"bankPublicIds"`
	Events  []string `json:"events"`
	secret  string
}

// Server is a running ApiPay.
type Server struct {
	URL string

	t        testing.TB
	mu       sync.Mutex
	webhooks map[string]Webhook
	made     int
	money    []map[string]any
	broken   int
	refusal  string
}

// New starts a server that stops when the test ends.
func New(t testing.TB) *Server {
	t.Helper()
	s := &Server{t: t, webhooks: map[string]Webhook{}}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/client/banks", func(w http.ResponseWriter, r *http.Request) {
		list := []any{}
		for _, id := range banksOf(r) {
			list = append(list, accounts[id])
		}
		answer(w, http.StatusOK, map[string]any{"status": true, "message": list})
	})
	mux.HandleFunc("GET /v1/client/banks/{id}", func(w http.ResponseWriter, r *http.Request) {
		for _, id := range banksOf(r) {
			if id == r.PathValue("id") {
				answer(w, http.StatusOK, map[string]any{"status": true, "message": accounts[id]})
				return
			}
		}
		answer(w, http.StatusOK, map[string]any{"status": false, "message": nil})
	})
	mux.HandleFunc("POST /v1/client/webhooks", s.addWebhook)
	mux.HandleFunc("DELETE /v1/client/webhooks/{id}", func(w http.ResponseWriter, r *http.Request) {
		delete(s.webhooks, r.PathValue("id"))
		answer(w, http.StatusOK, nil)
	})
	mux.HandleFunc("GET /v1/client/metrics/transactions", s.list)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		switch key := accessKey(r); {
		case s.broken != 0:
			refuse(w, s.broken, "PLAN_EXPIRED", "")
		case key != Key && key != TestKey:
			refuse(w, http.StatusUnauthorized, "", "API Key không hợp lệ")
		default:
			mux.ServeHTTP(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	s.URL = srv.URL
	return s
}

var accounts = map[string]map[string]any{
	Bank:     {"publicId": Bank, "bankName": "MB Bank", "bankShortName": "MB", "accountNumber": "0123456789", "vaNumber": "VQRQ0001", "accountName": "NGUYEN VAN A", "status": "ACTIVE"},
	OffBank:  {"publicId": OffBank, "bankName": "ACB", "bankShortName": "ACB", "accountNumber": "99887766", "vaNumber": nil, "accountName": "NGUYEN VAN A", "status": "INACTIVE"},
	TestBank: {"publicId": TestBank, "bankName": "ACB", "bankShortName": "ACB", "accountNumber": "TEST00000", "vaNumber": nil, "accountName": "SANDBOX", "status": "ACTIVE"},
}

func accessKey(r *http.Request) string {
	data, _ := base64.StdEncoding.DecodeString(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
	key, secret, _ := strings.Cut(string(data), ":")
	if secret != SecretKey {
		return ""
	}
	return key
}

func banksOf(r *http.Request) []string {
	if accessKey(r) == TestKey {
		return []string{TestBank}
	}
	return []string{Bank, OffBank}
}

func refuse(w http.ResponseWriter, status int, code, message string) {
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"statusCode": status, "error": code, "message": message})
}

func answer(w http.ResponseWriter, status int, data any) {
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]any{"data": data, "statusCode": status})
}

func (s *Server) addWebhook(w http.ResponseWriter, r *http.Request) {
	if s.refusal != "" {
		refuse(w, http.StatusBadRequest, "", s.refusal)
		return
	}
	var hook Webhook
	if err := json.NewDecoder(r.Body).Decode(&hook); err != nil {
		refuse(w, http.StatusBadRequest, "", err.Error())
		return
	}
	s.made++
	id := fmt.Sprintf("wh_%d", s.made)
	hook.secret = "secret-of-" + id
	s.webhooks[id] = hook
	answer(w, http.StatusCreated, map[string]any{"id": id, "webhookUrl": hook.Address, "secret": hook.secret})
}

func (s *Server) list(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit, _ := strconv.Atoi(q.Get("limit"))
	page, _ := strconv.Atoi(q.Get("page"))
	if q.Get("type") != "IN" || q.Get("sortOrder") != "asc" || q.Get("withTotal") != "false" || q.Get("period") != "custom" || limit < 1 || page < 1 {
		refuse(w, http.StatusBadRequest, "", "unexpected: "+r.URL.RawQuery)
		return
	}
	found := []map[string]any{}
	for _, m := range s.money {
		if day := m["transactionDate"].(time.Time).In(time.FixedZone("", 7*60*60)).Format(time.DateOnly); m["bank"] == q.Get("bankPublicId") && day >= q.Get("dateFrom") && day <= q.Get("dateTo") {
			found = append(found, m)
		}
	}
	found = found[min(len(found), (page-1)*limit):min(len(found), page*limit)]
	answer(w, http.StatusOK, map[string]any{"data": found, "meta": map[string]any{"total": nil}})
}

// Arrive lets money arrive on an account, without a report yet, and returns what the server calls it.
func (s *Server) Arrive(bank, content string, amount int64) (id string) {
	return s.ArriveAt(time.Now(), bank, content, amount)
}

// ArriveAt is Arrive at another time.
func (s *Server) ArriveAt(at time.Time, bank, content string, amount int64) (id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	id = fmt.Sprintf("txn_%d", len(s.money)+1)
	s.money = append(s.money, map[string]any{
		"id": id, "bank": bank, "amount": strconv.FormatInt(amount, 10), "type": "IN", "content": content, "referenceCode": "FT" + id,
		"transactionDate": at.UTC(), "createdAt": at.UTC(), "status": "SUCCESS",
	})
	return id
}

// Report sends a report about money to every webhook, and returns what they answered. change can make it another one.
func (s *Server) Report(id string, change ...func(event map[string]any)) (statuses []int) {
	s.t.Helper()
	s.mu.Lock()
	event := map[string]any{"event": "transaction.in"}
	for _, m := range s.money {
		if m["id"] == id {
			event["data"] = map[string]any{
				"transactionId": id, "referenceCode": m["referenceCode"], "amount": m["amount"], "type": "IN", "content": m["content"],
				"transactionDate": m["transactionDate"], "bankAccountPublicId": m["bank"], "connectedAccount": nil,
			}
			if m["bank"] == TestBank {
				event["sandbox"] = true
			}
		}
	}
	for _, f := range change {
		f(event)
	}
	hooks := []Webhook{}
	for _, hook := range s.webhooks {
		hooks = append(hooks, hook)
	}
	s.mu.Unlock()
	body, err := json.Marshal(event)
	if err != nil {
		s.t.Fatal(err)
	}
	for _, hook := range hooks {
		mac := hmac.New(sha256.New, []byte(hook.secret))
		_, _ = mac.Write(body)
		req, err := http.NewRequestWithContext(s.t.Context(), http.MethodPost, hook.Address, bytes.NewReader(body))
		if err != nil {
			s.t.Fatal(err)
		}
		req.Header.Set("ApiPay-Signature", hex.EncodeToString(mac.Sum(nil)))
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			s.t.Fatal(err)
		}
		_ = res.Body.Close()
		statuses = append(statuses, res.StatusCode)
	}
	return statuses
}

// Webhooks lists them.
func (s *Server) Webhooks() []Webhook {
	s.mu.Lock()
	defer s.mu.Unlock()
	all := []Webhook{}
	for _, hook := range s.webhooks {
		all = append(all, hook)
	}
	return all
}

// Break makes the server answer everything with this status, until it's 0.
func (s *Server) Break(status int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.broken = status
}

// RefuseWebhooks makes new ones fail with a message, until it's empty.
func (s *Server) RefuseWebhooks(message string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.refusal = message
}
