// Package payment lets customers pay for an order online. Staff send a payment
// link; the page behind it hands the customer to a Gateway and records what the
// gateway reports back.
package payment

import (
	"context"
	"embed"
	"errors"
	"html/template"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// Gateway is a payment provider. To add one, implement this and return it from
// NewGateway; nothing else has to change.
type Gateway interface {
	// Name is stored with every payment, for example "vnpay".
	Name() string
	// Start returns the address where the customer pays for the attempt.
	Start(ctx context.Context, a Attempt) (string, error)
	// Routes adds the provider's own routes, such as the one it reports results
	// to. That route must check the provider's signature before it calls settle.
	Routes(mux *http.ServeMux, settle Settle)
}

// Attempt is one try to pay for an order.
type Attempt struct {
	Reference   string // Ours, unique. The gateway's report has to include it.
	OrderNumber string
	Amount      int64
	Currency    string
	Country     string // The shop's.
	Language    text.Language
	ReturnURL   string // Where the customer goes afterwards.
	CustomerIP  string
}

// Result is what a gateway reports about an attempt.
type Result struct {
	Reference string
	Amount    int64
	Success   bool
}

// Settle records a result and returns where to send the customer next.
// Gateways repeat their reports; recording the same one again changes nothing.
type Settle func(ctx context.Context, r Result) (returnURL string, err error)

// Errors that a gateway may have to answer in its own way.
var (
	ErrUnknownAttempt = errors.New("payment: no attempt has this reference")
	ErrWrongAmount    = errors.New("payment: the amount differs from the attempt")
)

// NewGateway returns the gateway with this name, or nil for "", which turns
// online payments off.
func NewGateway(name string) (Gateway, error) {
	switch name {
	case "":
		return nil, nil
	case "fake":
		return fake{}, nil
	}
	return nil, errors.New("unknown payment gateway " + strconv.Quote(name))
}

//go:embed pages.html
var pages embed.FS

var templates = template.Must(template.New("").Funcs(template.FuncMap{"money": country.Money}).ParseFS(pages, "pages.html"))

type service struct {
	pool    *pgxpool.Pool
	shop    *store.Store
	gateway Gateway
	baseURL string
}

// Register adds the payment routes. gateway may be nil.
func Register(mux *http.ServeMux, api huma.API, pool *pgxpool.Pool, shop *store.Store, gateway Gateway, baseURL string) {
	s := &service{pool, shop, gateway, baseURL}

	type info struct {
		Name string `json:"name" doc:"Empty when online payments are off."`
	}
	rest.Handle(api, http.MethodGet, "/v1/payment-gateway", "Get the payment gateway", func(context.Context, *struct{}) (*rest.Output[info], error) {
		if gateway == nil {
			return rest.Reply(info{}, nil)
		}
		return rest.Reply(info{gateway.Name()}, nil)
	}, auth.Everyone)
	type link struct {
		URL string `json:"url"`
	}
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/payment-link", "Get the address where the customer can pay", func(ctx context.Context, in *rest.ID) (*rest.Output[link], error) {
		if gateway == nil {
			return nil, rest.Conflict("Thanh toán trực tuyến đang tắt.")
		}
		var due int64
		if err := pool.QueryRow(ctx, `SELECT -balance FROM order_balance WHERE order_id = $1`, in.ID).Scan(&due); err != nil {
			return nil, err
		}
		if due <= 0 {
			return nil, rest.Conflict("Đơn hàng này không còn khoản nào phải thu.")
		}
		// An order keeps its link, so an older message to the customer stays valid.
		var token string
		err := pool.QueryRow(ctx, `INSERT INTO payment_link (order_id) VALUES ($1)
			ON CONFLICT (order_id) DO UPDATE SET order_id = EXCLUDED.order_id RETURNING token::text`, in.ID).Scan(&token)
		return rest.Reply(link{s.linkURL(token)}, err)
	}, auth.Needs(auth.OrdersPay))

	if gateway == nil {
		return
	}
	mux.HandleFunc("GET /pay/{token}", s.show)
	mux.HandleFunc("POST /pay/{token}", s.start)
	gateway.Routes(mux, s.settle)
}

func (s *service) linkURL(token string) string { return s.baseURL + "/pay/" + token }

type bill struct {
	OrderID  int64 `db:"id"`
	Number   string
	Currency string
	Country  string
	text.Language
	Cancelled bool
	Due       int64
	Token     string
}

func (s *service) bill(r *http.Request) (bill, error) {
	token, err := uuid.Parse(r.PathValue("token"))
	if err != nil {
		return bill{}, pgx.ErrNoRows
	}
	return rest.Row[bill](r.Context(), s.pool, `
		SELECT o.id, o.number, o.currency, z.country, z.language, o.cancelled_at IS NOT NULL AS cancelled, (-b.balance)::bigint AS due, l.token::text
		FROM payment_link l JOIN orders o ON o.id = l.order_id JOIN order_balance b ON b.order_id = o.id CROSS JOIN regional_setting z WHERE l.token = $1`, token.String())
}

func (s *service) show(w http.ResponseWriter, r *http.Request) {
	b, err := s.bill(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	render(w, r, http.StatusOK, "pay", struct {
		bill
		Title        string
		Failed, Fake bool
	}{b, b.Say("Thanh toán đơn hàng %s", b.Number), r.URL.Query().Has("failed"), s.gateway.Name() == "fake"})
}

func (s *service) start(w http.ResponseWriter, r *http.Request) {
	b, err := s.bill(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if b.Due <= 0 {
		http.Redirect(w, r, s.linkURL(b.Token), http.StatusSeeOther)
		return
	}
	a := Attempt{
		Reference: strings.ReplaceAll(uuid.New().String(), "-", ""), OrderNumber: b.Number, Amount: b.Due, Currency: b.Currency, Country: b.Country, Language: b.Language,
		ReturnURL: s.linkURL(b.Token), CustomerIP: r.RemoteAddr,
	}
	if _, err := s.pool.Exec(r.Context(), `INSERT INTO payment_attempt (reference, order_id, gateway, amount) VALUES ($1, $2, $3, $4)`,
		a.Reference, b.OrderID, s.gateway.Name(), a.Amount); err != nil {
		s.fail(w, r, err)
		return
	}
	url, err := s.gateway.Start(r.Context(), a)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	http.Redirect(w, r, url, http.StatusSeeOther)
}

func (s *service) settle(ctx context.Context, res Result) (string, error) {
	var order, amount int64
	var token string
	err := s.pool.QueryRow(ctx, `SELECT a.order_id, a.amount, l.token::text FROM payment_attempt a JOIN payment_link l USING (order_id)
		WHERE a.reference = $1 AND a.gateway = $2`, res.Reference, s.gateway.Name()).Scan(&order, &amount, &token)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", ErrUnknownAttempt
	}
	if err != nil {
		return "", err
	}
	if amount != res.Amount {
		return "", ErrWrongAmount
	}
	if _, err := s.shop.RecordGatewayPayment(ctx, order, s.gateway.Name(), res.Reference, amount, res.Success); err != nil {
		return "", err
	}
	if res.Success {
		return s.linkURL(token), nil
	}
	return s.linkURL(token) + "?failed", nil
}

func (s *service) fail(w http.ResponseWriter, r *http.Request, err error) {
	language := text.Vietnamese
	if err := s.pool.QueryRow(r.Context(), `SELECT language FROM regional_setting`).Scan(&language); err != nil {
		slog.ErrorContext(r.Context(), "language of the payment page", "err", err)
	}
	fail(w, r, language, err)
}

func fail(w http.ResponseWriter, r *http.Request, language text.Language, err error) {
	page := struct {
		text.Language
		Title, Text string
	}{language, language.Say("Thanh toán"), language.Say("Đường dẫn thanh toán này không đúng.")}
	status := http.StatusNotFound
	if !errors.Is(err, pgx.ErrNoRows) && !errors.Is(err, ErrUnknownAttempt) {
		slog.ErrorContext(r.Context(), "payment page failed", "err", err)
		status, page.Text = http.StatusInternalServerError, language.Say("Có lỗi xảy ra. Vui lòng thử lại sau ít phút.")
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
