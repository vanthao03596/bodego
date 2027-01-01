// Package payment is about how customers pay on the website, and lets them pay online: on the website, or behind
// a link that staff send. It hands the customer to a Gateway, records what the gateway says about the payment,
// and gives money back the same way. It also finds the order for each bank transfer that a Watcher reports. The
// packages stripe and apipay talk to one company each.
package payment

import (
	"cmp"
	"context"
	"embed"
	"errors"
	"html/template"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/secret"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Provider is a company that customers can pay online through. To add one, write a package like stripe and add it in
// cmd/api/main.go, with its keys in internal/config: nothing else has a list of providers.
type Provider struct {
	ID   string // In PAYMENT_GATEWAY and with every payment, such as stripe.
	Name string // What people say, such as Stripe.
	Test bool   // It only pretends: no money moves.
	Gateway
}

// Gateway is what the shop can do at a provider.
type Gateway interface {
	// Open makes a page where the customer pays for the attempt.
	Open(ctx context.Context, a Attempt) (Page, error)
	// Close makes sure that nobody pays on the page from now on. The result says whether somebody has.
	Close(ctx context.Context, pageID string) (Result, error)
	// Look asks how it went on the page.
	Look(ctx context.Context, pageID string) (Result, error)
	// Refund gives money back and returns what the gateway calls the refund.
	// Doing it again with the same key gives nothing more.
	Refund(ctx context.Context, r Refund) (reference string, err error)
	// Routes adds the provider's own routes, such as the one it reports results
	// to. That route must check that the report is the provider's before it calls desk.
	Routes(mux *http.ServeMux, desk Desk)
}

// Desk is where a gateway reports.
type Desk interface {
	// Settle records a result and returns where to send the customer next.
	// Gateways repeat their reports; recording the same one again changes nothing.
	Settle(ctx context.Context, r Result) (returnURL string, err error)
	// RefundFailed is for a refund that worked at first, but didn't arrive.
	RefundFailed(ctx context.Context, reference string) error
}

// Attempt is one try to pay for an order.
type Attempt struct {
	Reference   string // Ours, unique. Results have to include it.
	OrderNumber string
	Email       string // Empty if the customer gave none.
	Amount      int64
	Currency    string
	Country     string // The shop's.
	Language    text.Language
	ReturnURL   string // Where the customer goes if they'd rather not pay.
}

// Page is where the customer pays.
type Page struct {
	ID      string // The gateway's.
	URL     string
	Expires time.Time
}

// Outcome is how it went on a page.
type Outcome string

// The outcomes. Every page ends with one of the last three.
const (
	Open       Outcome = "open"       // Nobody has paid, but they still can.
	Processing Outcome = "processing" // They did, and their bank has to confirm. That can take days.
	Paid       Outcome = "paid"
	Failed     Outcome = "failed" // They tried, and it didn't work.
	Closed     Outcome = "closed" // Nobody paid.
)

// Result is what a gateway says about an attempt.
type Result struct {
	Reference string
	Outcome   Outcome
	Amount    int64
	Currency  string
	PaymentID string // What the gateway calls the payment, for refunds.
}

// Refund is money to give back.
type Refund struct {
	Key         string // The same when it's tried again.
	PaymentID   string
	OrderNumber string
	Amount      int64
	Currency    string
}

// Errors that a gateway may have to answer in its own way.
var (
	ErrUnknownAttempt = errors.New("payment: no attempt has this reference")
	ErrWrongAmount    = errors.New("payment: the amount differs from the attempt")
)

// Refused is what a gateway says when it won't do something.
type Refused struct{ Reason string }

func (r *Refused) Error() string { return "the payment gateway refused: " + r.Reason }

// A page that's about to close is of no use to a customer who only just opens it.
const almostClosed = 5 * time.Minute

//go:embed pages.html
var pages embed.FS

var templates = template.Must(template.New("").Funcs(template.FuncMap{"money": country.Money}).ParseFS(pages, "pages.html"))

// Service takes payments. Make one with New.
type Service struct {
	pool      *pgxpool.Pool
	shop      *store.Store
	baseURL   string
	providers []Provider
	gateway   *Provider // The one that the shop uses. Nil when online payments are off.

	secrets  *secret.Box
	watchers []Watcher
	requests *http.Client // To watchers.
}

// New returns the service. secrets may be nil: then admins can't connect a watcher. pretend has addresses to use
// instead of the real ones, by the ID of the watcher, for trying the shop without an account there.
func New(pool *pgxpool.Pool, shop *store.Store, baseURL string, secrets *secret.Box, pretend map[string]string, watchers ...Watcher) *Service {
	watchers = slices.Clone(watchers)
	for i, w := range watchers {
		watchers[i].URL = cmp.Or(pretend[w.ID], w.URL)
	}
	return &Service{pool: pool, shop: shop, baseURL: baseURL, secrets: secrets, watchers: watchers, requests: &http.Client{Timeout: 8 * time.Second}}
}

// Use has customers pay online through the provider with this ID, and the shop give money back through it. The empty
// one turns online payments off.
func (s *Service) Use(id string, providers ...Provider) error {
	s.providers = providers
	if id == "" {
		return nil
	}
	at := slices.IndexFunc(providers, func(p Provider) bool { return p.ID == id })
	if at < 0 {
		return errors.New("unknown payment gateway " + strconv.Quote(id))
	}
	s.gateway, s.shop.PayBack = &providers[at], s.payBack
	if s.gateway.Test {
		slog.Warn("the payment gateway only pretends: anyone with a payment link can mark that order as paid", "gateway", id)
	}
	return nil
}

// Register adds the routes for the settings, for staff who send a payment link and for the customers who open it.
func (s *Service) Register(mux *http.ServeMux, api huma.API) {
	s.registerSettings(api)
	s.registerConnection(api)
	s.registerTransfers(mux, api)

	type info struct {
		ID   string `json:"id" doc:"What payments through it have as their gateway."`
		Name string `json:"name" doc:"What people call it."`
		Test bool   `json:"test" doc:"It only pretends: no money moves."`
		Used bool   `json:"used" doc:"New payments go through it. None is used when online payments are off. Older payments can have any."`
	}
	type gateways struct {
		Items []info `json:"items" nullable:"false"`
	}
	rest.Handle(api, http.MethodGet, "/v1/payment-gateways", "List the gateways for paying online", func(context.Context, *struct{}) (*rest.Output[gateways], error) {
		out := gateways{[]info{}}
		for _, p := range s.providers {
			out.Items = append(out.Items, info{p.ID, p.Name, p.Test, s.gateway != nil && s.gateway.ID == p.ID})
		}
		return rest.Reply(out, nil)
	}, auth.Everyone)
	type link struct {
		URL string `json:"url"`
	}
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/payment-link", "Get the address where the customer can pay", func(ctx context.Context, in *rest.ID) (*rest.Output[link], error) {
		if s.gateway == nil {
			return nil, rest.Conflict(msg.OnlinePaymentIsOff())
		}
		var due int64
		if err := s.pool.QueryRow(ctx, `SELECT -balance FROM order_balance WHERE order_id = $1`, in.ID).Scan(&due); err != nil {
			return nil, err
		}
		if due <= 0 {
			return nil, rest.Conflict(msg.NothingDue())
		}
		// An order keeps its link, so an older message to the customer stays valid.
		var token string
		err := s.pool.QueryRow(ctx, `INSERT INTO payment_link (order_id) VALUES ($1)
			ON CONFLICT (order_id) DO UPDATE SET order_id = EXCLUDED.order_id RETURNING token::text`, in.ID).Scan(&token)
		return rest.Reply(link{s.linkURL(token)}, err)
	}, auth.Needs(auth.OrdersPay))

	if s.gateway == nil {
		return
	}
	mux.HandleFunc("GET /pay/{token}", s.show)
	mux.HandleFunc("POST /pay/{token}", s.start)
	s.gateway.Routes(mux, s)
}

// IsOnline says whether customers can pay through a gateway.
func (s *Service) IsOnline() bool { return s.gateway != nil }

// Name is what orders keep as the way to pay when it's Online.
func (s *Service) Name() string { return s.gateway.ID }

// attempt is a row of payment_attempt.
type attempt struct {
	Reference string
	OrderID   int64
	Gateway   string
	Amount    int64
	State     string
	PageID    *string
	PageURL   *string
	ReturnURL string
	Language  text.Language
	CheckAt   time.Time
}

const attemptColumns = `reference, order_id, gateway, amount, state, page_id, page_url, return_url, coalesce(language, '') AS language, check_at`

// Start returns the address where the customer pays what is left of an order. Afterwards they get to returnURL,
// which is also the answer when there is nothing to pay.
func (s *Service) Start(ctx context.Context, order int64, returnURL string) (next string, err error) {
	next = returnURL
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		// Two taps must not open two pages: both could be paid.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('payment', $1))`, order); err != nil {
			return err
		}
		before, err := rest.Rows[attempt](ctx, tx, `SELECT `+attemptColumns+` FROM payment_attempt WHERE order_id = $1 AND state IN ('open', 'processing') ORDER BY created_at DESC`, order)
		if err != nil {
			return err
		}
		pay, err := due(ctx, tx, order)
		if err != nil || pay.Amount <= 0 {
			return err
		}
		for _, a := range before {
			if a.State == string(Processing) {
				return nil
			}
			if a.Gateway == s.gateway.ID && a.Amount == pay.Amount && a.ReturnURL == returnURL && a.Language == pay.Language && a.PageURL != nil && time.Until(a.CheckAt) > almostClosed {
				next = *a.PageURL
				return nil
			}
			if err := s.close(ctx, a); err != nil {
				return err
			}
		}
		if len(before) > 0 { // Someone may have paid on a page just before it closed.
			if pay, err = due(ctx, tx, order); err != nil || pay.Amount <= 0 {
				return err
			}
		}
		pay.Reference, pay.ReturnURL = strings.ReplaceAll(uuid.New().String(), "-", ""), returnURL
		page, err := s.gateway.Open(ctx, pay)
		if err != nil {
			return err
		}
		next = page.URL
		_, err = tx.Exec(ctx, `INSERT INTO payment_attempt (reference, order_id, gateway, amount, return_url, language, page_id, page_url, check_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
			pay.Reference, order, s.gateway.ID, pay.Amount, returnURL, pay.Language, page.ID, page.URL, page.Expires)
		return err
	})
	return next, err
}

// due is an attempt to pay everything that's left. Nothing is, if the order was cancelled. It's in the language that
// they ask for, or else in the one of the order.
func due(ctx context.Context, db rest.DB, order int64) (a Attempt, err error) {
	err = db.QueryRow(ctx, `SELECT o.number, coalesce(o.email, ''), o.currency, z.country, coalesce(o.language, z.language), CASE WHEN o.cancelled_at IS NULL THEN greatest(0, -b.balance)::bigint ELSE 0 END
		FROM orders o JOIN order_balance b ON b.order_id = o.id CROSS JOIN regional_setting z WHERE o.id = $1`, order).
		Scan(&a.OrderNumber, &a.Email, &a.Currency, &a.Country, &a.Language, &a.Amount)
	a.Language = cmp.Or(text.Asked(ctx), a.Language)
	return a, err
}

func (s *Service) close(ctx context.Context, a attempt) error {
	if a.Gateway != s.gateway.ID || a.PageID == nil {
		return s.finish(ctx, a.Reference, Closed, "")
	}
	res, err := s.gateway.Close(ctx, *a.PageID)
	if err != nil {
		return err
	}
	_, err = s.Settle(ctx, res)
	return err
}

func (s *Service) finish(ctx context.Context, reference string, outcome Outcome, paymentID string) error {
	if outcome == Failed {
		outcome = Closed
	}
	_, err := s.pool.Exec(ctx, `UPDATE payment_attempt SET state = $2, payment_id = coalesce(nullif($3, ''), payment_id), check_at = now() + interval '1 hour'
		WHERE reference = $1 AND state <> 'paid'`, reference, outcome, paymentID)
	return err
}

// Settle implements Desk.
func (s *Service) Settle(ctx context.Context, r Result) (string, error) {
	var order, amount int64
	var currency, next string
	err := s.pool.QueryRow(ctx, `SELECT a.order_id, a.amount, o.currency, a.return_url FROM payment_attempt a JOIN orders o ON o.id = a.order_id
		WHERE a.reference = $1 AND a.gateway = $2`, r.Reference, s.gateway.ID).Scan(&order, &amount, &currency, &next)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrUnknownAttempt
	}
	if err != nil || r.Outcome == Open {
		return next, err
	}
	if r.Outcome == Paid || r.Outcome == Failed {
		if amount != r.Amount || currency != r.Currency {
			return "", ErrWrongAmount
		}
		if _, err := s.shop.RecordGatewayPayment(ctx, order, s.gateway.ID, r.Reference, amount, r.Outcome == Paid); err != nil {
			return "", err
		}
	}
	if r.Outcome == Failed {
		next += "?failed"
	}
	return next, s.finish(ctx, r.Reference, r.Outcome, r.PaymentID)
}

// RefundFailed implements Desk.
func (s *Service) RefundFailed(ctx context.Context, reference string) error {
	var order *int64
	err := s.pool.QueryRow(ctx, `SELECT fail_refund($1, $2)`, s.gateway.ID, reference).Scan(&order)
	if order != nil {
		slog.WarnContext(ctx, "a refund didn't arrive, so the shop owes it again", "order", *order, "refund", reference)
	}
	return err
}

// payBack is store.Store's PayBack. The gateway is asked before the refund is saved here: if saving fails, trying
// again finds the refund that was made, because the key is the same.
func (s *Service) payBack(ctx context.Context, tx pgx.Tx, order int64, outside bool) error {
	// now() is when the transaction started, and so the time of every refund it recorded.
	const fresh = `t.order_id = $1 AND t.gateway = $2 AND t.kind = 'refund' AND t.created_at = now()`
	if outside {
		_, err := tx.Exec(ctx, `UPDATE payment_transaction t SET gateway = 'other' WHERE `+fresh, order, s.gateway.ID)
		return err
	}
	type refund struct {
		ID          int64
		Key         string
		PaymentID   *string
		OrderNumber string
		Amount      int64
		Currency    string
	}
	refunds, err := rest.Rows[refund](ctx, tx, `
		SELECT t.id, format('refund-%s-%s-%s', t.parent_id, (SELECT count(*) FROM payment_transaction WHERE parent_id = t.parent_id AND kind = 'refund'), t.amount) AS key,
		       a.payment_id, o.number AS order_number, t.amount, o.currency
		FROM payment_transaction t JOIN orders o ON o.id = t.order_id JOIN payment_transaction p ON p.id = t.parent_id LEFT JOIN payment_attempt a ON a.reference = p.gateway_reference
		WHERE `+fresh+` ORDER BY t.id`, order, s.gateway.ID)
	if err != nil {
		return err
	}
	for _, r := range refunds {
		if r.PaymentID == nil {
			return rest.Conflict(msg.GatewayDoesntKnowPayment())
		}
		reference, err := s.gateway.Refund(ctx, Refund{Key: r.Key, PaymentID: *r.PaymentID, OrderNumber: r.OrderNumber, Amount: r.Amount, Currency: r.Currency})
		var refused *Refused
		switch {
		case errors.As(err, &refused):
			return rest.Conflict(msg.GatewayRefusedRefund(refused.Reason))
		case err != nil:
			slog.ErrorContext(ctx, "refund through the gateway", "order", order, "err", err)
			return rest.Conflict(msg.GatewayDidntAnswer())
		}
		if _, err := tx.Exec(ctx, `UPDATE payment_transaction SET gateway_reference = $2 WHERE id = $1`, r.ID, reference); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) linkURL(token string) string { return s.baseURL + "/pay/" + token }

type bill struct {
	OrderID  int64 `db:"id"`
	Number   string
	Currency string
	Country  string
	text.Language
	Cancelled  bool
	Processing bool
	Due        int64
	Token      string
}

func (s *Service) bill(r *http.Request) (bill, error) {
	token, err := uuid.Parse(r.PathValue("token"))
	if err != nil {
		return bill{}, pgx.ErrNoRows
	}
	return rest.Row[bill](r.Context(), s.pool, `
		SELECT o.id, o.number, o.currency, z.country, coalesce(o.language, z.language) AS language, o.cancelled_at IS NOT NULL AS cancelled, `+IsProcessing+` AS processing, (-b.balance)::bigint AS due, l.token::text
		FROM payment_link l JOIN orders o ON o.id = l.order_id JOIN order_balance b ON b.order_id = o.id CROSS JOIN regional_setting z WHERE l.token = $1`, token.String())
}

// ChoseOnline is the SQL condition for an order o that its customer wanted to pay online: it keeps the gateway's name.
const ChoseOnline = `EXISTS (SELECT 1 FROM cart WHERE id = o.cart_id AND payment_method NOT IN ('cod', 'bank_transfer', 'cash', 'card', 'manual', 'other'))`

// IsProcessing is the SQL condition for an order o whose customer has paid online, while their bank still has to confirm.
const IsProcessing = `EXISTS (SELECT 1 FROM payment_attempt a WHERE a.order_id = o.id AND a.state = 'processing')`

func (s *Service) show(w http.ResponseWriter, r *http.Request) {
	b, err := s.bill(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	render(w, r, http.StatusOK, "pay", struct {
		bill
		Title        string
		Failed, Fake bool
	}{b, msg.PayForOrder(b.Number).In(b.Language), r.URL.Query().Has("failed"), s.gateway.Test})
}

func (s *Service) start(w http.ResponseWriter, r *http.Request) {
	b, err := s.bill(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	next, err := s.Start(r.Context(), b.OrderID, s.linkURL(b.Token))
	if err != nil {
		Fail(w, r, b.Language, err)
		return
	}
	http.Redirect(w, r, next, http.StatusSeeOther)
}

// fail is for when nobody knows the order, and so the customer's language.
func (s *Service) fail(w http.ResponseWriter, r *http.Request, err error) {
	language := text.Vietnamese
	if err := s.pool.QueryRow(r.Context(), `SELECT language FROM regional_setting`).Scan(&language); err != nil {
		slog.ErrorContext(r.Context(), "language of the payment page", "err", err)
	}
	Fail(w, r, language, err)
}

// Fail shows a customer that they can't pay here, and logs why. For the routes of gateways too.
func Fail(w http.ResponseWriter, r *http.Request, language text.Language, err error) {
	page := struct {
		text.Language
		Title, Text string
	}{language, msg.Pay().In(language), msg.PayLinkIsWrong().In(language)}
	status := http.StatusNotFound
	if !errors.Is(err, pgx.ErrNoRows) && !errors.Is(err, ErrUnknownAttempt) {
		slog.ErrorContext(r.Context(), "payment page failed", "err", err)
		status, page.Text = http.StatusInternalServerError, msg.PaySomethingWentWrong().In(language)
	}
	render(w, r, status, "message", page)
}

func render(w http.ResponseWriter, r *http.Request, status int, page string, data any) {
	h := w.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'")
	h.Set("Referrer-Policy", "same-origin") // The address is the key to the order.
	h.Set("X-Robots-Tag", "noindex")
	w.WriteHeader(status)
	if err := templates.ExecuteTemplate(w, page, data); err != nil {
		slog.ErrorContext(r.Context(), "render payment page", "err", err)
	}
}
