package payment

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// StripeConfig is what the shop's Stripe account gives it.
type StripeConfig struct {
	SecretKey     string
	WebhookSecret string // Empty = Stripe doesn't report: payments are noticed when the customer comes back, or an hour later.
	APIURL        string // Only another one for tests.
}

// stripe sends customers to the payment page that Stripe hosts, so that no card number ever gets here. Which cards
// and wallets it takes is set in Stripe's dashboard. See https://docs.stripe.com/payments/checkout.
type stripe struct {
	StripeConfig
	baseURL string
	client  *http.Client
}

const (
	// The answers keep their form until this changes.
	stripeVersion = "2026-12-16.endive"
	// Stripe's shortest is 30 minutes. Nobody can cancel an order for not being paid in the meantime.
	stripePageLife = time.Hour
	// How old a report can be, so that nobody can send a stolen one again.
	stripeTolerance = 5 * time.Minute
)

func newStripe(config StripeConfig, baseURL string) *stripe {
	if config.APIURL == "" {
		config.APIURL = "https://api.stripe.com"
	}
	return &stripe{config, baseURL, &http.Client{Timeout: 20 * time.Second}}
}

func (*stripe) Name() string { return "stripe" }

// stripeSession is a page on which a customer pays.
type stripeSession struct {
	Status            string    `json:"status"`         // open, complete or expired
	PaymentStatus     string    `json:"payment_status"` // paid, unpaid or no_payment_required
	AmountTotal       int64     `json:"amount_total"`
	Currency          string    `json:"currency"`
	ClientReferenceID string    `json:"client_reference_id"`
	PaymentIntent     *struct { // Only its ID, unless it's asked for.
		ID     string `json:"id"`
		Status string `json:"status"`
	} `json:"payment_intent"`
}

func (s *stripe) Open(ctx context.Context, a Attempt) (Page, error) {
	amount, err := stripeAmount(a.Amount, a.Currency)
	if err != nil {
		return Page{}, err
	}
	name := msg.OrderWithNumber(a.OrderNumber).In(a.Language)
	form := url.Values{
		"mode":                                          {"payment"},
		"client_reference_id":                           {a.Reference},
		"line_items[0][quantity]":                       {"1"},
		"line_items[0][price_data][currency]":           {strings.ToLower(a.Currency)},
		"line_items[0][price_data][unit_amount]":        {strconv.FormatInt(amount, 10)},
		"line_items[0][price_data][product_data][name]": {name},
		"payment_intent_data[description]":              {name},
		"payment_intent_data[metadata][order]":          {a.OrderNumber},
		"adaptive_pricing[enabled]":                     {"false"}, // The order is in one currency.
		"locale":                                        {string(a.Language)},
		"expires_at":                                    {strconv.FormatInt(time.Now().Add(stripePageLife).Unix(), 10)},
		"success_url":                                   {s.baseURL + "/payments/stripe/return?language=" + string(a.Language) + "&session_id={CHECKOUT_SESSION_ID}"},
		"cancel_url":                                    {a.ReturnURL},
	}
	if a.Email != "" {
		form.Set("customer_email", a.Email)
	}
	var page struct {
		ID        string `json:"id"`
		URL       string `json:"url"`
		ExpiresAt int64  `json:"expires_at"`
	}
	err = s.call(ctx, http.MethodPost, "/v1/checkout/sessions", form, a.Reference, &page)
	var refused *stripeError
	if errors.As(err, &refused) && refused.Param == "customer_email" { // Stripe is stricter about these. It asks for one itself.
		form.Del("customer_email")
		err = s.call(ctx, http.MethodPost, "/v1/checkout/sessions", form, a.Reference+"-no-email", &page)
	}
	return Page{ID: page.ID, URL: page.URL, Expires: time.Unix(page.ExpiresAt, 0)}, err
}

func (s *stripe) Look(ctx context.Context, id string) (Result, error) {
	var session stripeSession
	if err := s.call(ctx, http.MethodGet, "/v1/checkout/sessions/"+url.PathEscape(id)+"?expand[]=payment_intent", nil, "", &session); err != nil {
		return Result{}, err
	}
	return session.result()
}

func (s *stripe) Close(ctx context.Context, id string) (Result, error) {
	// This fails if the customer has paid or the page has closed by itself.
	expireErr := s.call(ctx, http.MethodPost, "/v1/checkout/sessions/"+url.PathEscape(id)+"/expire", url.Values{}, "", nil)
	res, err := s.Look(ctx, id)
	if err == nil && res.Outcome == Open {
		err = expireErr
	}
	return res, err
}

func (s *stripeSession) result() (Result, error) {
	currency := strings.ToUpper(s.Currency)
	amount, err := amountFromStripe(s.AmountTotal, currency)
	res := Result{Reference: s.ClientReferenceID, Amount: amount, Currency: currency}
	if s.PaymentIntent != nil {
		res.PaymentID = s.PaymentIntent.ID
	}
	switch {
	case s.Status == "open":
		res.Outcome = Open
	case s.Status == "expired":
		res.Outcome = Closed
	case s.PaymentStatus == "paid":
		res.Outcome = Paid
	case s.PaymentIntent != nil && (s.PaymentIntent.Status == "requires_payment_method" || s.PaymentIntent.Status == "canceled"):
		res.Outcome = Failed // The bank said no, days after the customer left.
	default:
		res.Outcome = Processing
	}
	return res, err
}

func (s *stripe) Refund(ctx context.Context, r Refund) (string, error) {
	amount, err := stripeAmount(r.Amount, r.Currency)
	if err != nil {
		return "", err
	}
	var refund stripeRefund
	if err := s.call(ctx, http.MethodPost, "/v1/refunds", url.Values{
		"payment_intent": {r.PaymentID}, "amount": {strconv.FormatInt(amount, 10)}, "metadata[order]": {r.OrderNumber},
	}, r.Key, &refund); err != nil {
		return "", err
	}
	if refund.failed() {
		return "", &Refused{refund.reason()}
	}
	return refund.ID, nil // It may still be on its way: Stripe reports a refund that doesn't arrive.
}

type stripeRefund struct {
	ID            string `json:"id"`
	Status        string `json:"status"` // pending, requires_action, succeeded, failed or canceled
	FailureReason string `json:"failure_reason"`
}

func (r stripeRefund) failed() bool { return r.Status == "failed" || r.Status == "canceled" }

func (r stripeRefund) reason() string {
	if r.FailureReason == "" {
		return r.Status
	}
	return strings.ReplaceAll(r.FailureReason, "_", " ")
}

func (s *stripe) Routes(mux *http.ServeMux, desk Desk) {
	// Where customers get to once they've paid. Stripe may not have reported yet, so this asks.
	mux.HandleFunc("GET /payments/stripe/return", func(w http.ResponseWriter, r *http.Request) {
		next, err := s.settle(r.Context(), desk, r.URL.Query().Get("session_id"))
		if err != nil {
			fail(w, r, text.Language(r.URL.Query().Get("language")), err)
			return
		}
		http.Redirect(w, r, next, http.StatusSeeOther) //nolint:gosec // From the attempt that the shop saved.
	})
	mux.HandleFunc("POST /payments/stripe", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
		if err != nil {
			http.Error(w, "too long", http.StatusBadRequest)
			return
		}
		if s.WebhookSecret == "" || !signedByStripe(body, r.Header.Get("Stripe-Signature"), s.WebhookSecret, time.Now()) {
			http.Error(w, "wrong signature", http.StatusBadRequest)
			return
		}
		// Anything but a 2xx makes Stripe send it again, for three days.
		if err := s.receive(r.Context(), desk, body); err != nil {
			slog.ErrorContext(r.Context(), "report from Stripe", "err", err)
			http.Error(w, "try again", http.StatusInternalServerError)
		}
	})
}

// sessionID is what goes into an address at Stripe, whoever sent it.
var sessionID = regexp.MustCompile(`^cs_\w{1,250}$`)

// settle asks Stripe about a page instead of trusting who says it. Reports can also be late, or in the wrong order.
func (s *stripe) settle(ctx context.Context, desk Desk, session string) (string, error) {
	if !sessionID.MatchString(session) {
		return "", ErrUnknownAttempt
	}
	res, err := s.Look(ctx, session)
	var refused *Refused
	if errors.As(err, &refused) {
		return "", ErrUnknownAttempt
	}
	if err != nil {
		return "", err
	}
	return desk.Settle(ctx, res)
}

func (s *stripe) receive(ctx context.Context, desk Desk, body []byte) error {
	var event struct {
		Type string `json:"type"`
		Data struct {
			Object stripeRefund `json:"object"` // Or a session, of which only the ID is needed.
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &event); err != nil {
		return err
	}
	about := event.Data.Object
	switch event.Type {
	case "checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed", "checkout.session.expired":
		_, err := s.settle(ctx, desk, about.ID)
		if errors.Is(err, ErrUnknownAttempt) { // Another website may use the same account.
			return nil
		}
		return err
	case "refund.updated", "refund.failed":
		if about.failed() {
			return desk.RefundFailed(ctx, about.ID)
		}
	}
	return nil
}

// signedByStripe checks the header "t=<seconds>,v1=<signature>". There are two signatures while the secret is being replaced.
func signedByStripe(body []byte, header, secret string, now time.Time) bool {
	var at string
	var signatures []string
	for part := range strings.SplitSeq(header, ",") {
		switch name, value, _ := strings.Cut(part, "="); name {
		case "t":
			at = value
		case "v1":
			signatures = append(signatures, value)
		}
	}
	seconds, err := strconv.ParseInt(at, 10, 64)
	if err != nil || now.Sub(time.Unix(seconds, 0)).Abs() > stripeTolerance {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	_, _ = fmt.Fprintf(mac, "%s.%s", at, body)
	want := mac.Sum(nil)
	for _, one := range signatures {
		if got, err := hex.DecodeString(one); err == nil && hmac.Equal(got, want) {
			return true
		}
	}
	return false
}

// stripeError is why Stripe didn't do something.
type stripeError struct {
	Status  int    `json:"-"`
	Type    string `json:"type"`
	Code    string `json:"code"`
	Param   string `json:"param"`
	Message string `json:"message"`
}

func (e *stripeError) Error() string {
	return fmt.Sprintf("stripe: %d %s %s %s: %s", e.Status, e.Type, e.Code, e.Param, e.Message)
}

// Unwrap sets apart what is wrong with this payment from an outage, a wrong key or too many requests.
func (e *stripeError) Unwrap() error {
	switch e.Status {
	case http.StatusBadRequest, http.StatusPaymentRequired, http.StatusNotFound:
		return &Refused{e.Message}
	}
	return nil
}

// call sends form to Stripe. Doing it again with the same key gives the first answer again.
func (s *stripe) call(ctx context.Context, method, path string, form url.Values, key string, answer any) error {
	req, err := http.NewRequestWithContext(ctx, method, s.APIURL+path, strings.NewReader(form.Encode())) //nolint:gosec // Always Stripe's address: see sessionID.
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+s.SecretKey)
	req.Header.Set("Stripe-Version", stripeVersion)
	if method == http.MethodPost {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	if key != "" {
		req.Header.Set("Idempotency-Key", key)
	}
	res, err := s.client.Do(req) //nolint:gosec // The same.
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return err
	}
	if res.StatusCode/100 != 2 {
		var failure struct {
			Error stripeError `json:"error"`
		}
		_ = json.Unmarshal(body, &failure) // A proxy on the way may answer something else.
		failure.Error.Status = res.StatusCode
		return &failure.Error
	}
	if answer == nil {
		return nil
	}
	return json.Unmarshal(body, answer)
}

// stripeDigits is how many decimals Stripe gives an amount. That isn't what people there write: Hungarians have no
// coins, but Stripe counts in hundredths of a forint. See https://docs.stripe.com/currencies.
func stripeDigits(currency string) int {
	switch currency {
	case "BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF":
		return 0
	case "BHD", "JOD", "KWD", "OMR", "TND":
		return 3
	}
	return 2
}

func stripeAmount(amount int64, currency string) (int64, error) {
	return shift(amount, stripeDigits(currency)-country.Digits(currency))
}

func amountFromStripe(amount int64, currency string) (int64, error) {
	return shift(amount, country.Digits(currency)-stripeDigits(currency))
}

// shift multiplies by ten so many times, or divides.
func shift(amount int64, digits int) (int64, error) {
	for ; digits > 0; digits-- {
		if amount > math.MaxInt64/10 {
			return 0, fmt.Errorf("stripe: %d is too much", amount)
		}
		amount *= 10
	}
	for ; digits < 0; digits++ {
		if amount%10 != 0 {
			return 0, fmt.Errorf("stripe: %d has more decimals than it can", amount)
		}
		amount /= 10
	}
	return amount, nil
}
