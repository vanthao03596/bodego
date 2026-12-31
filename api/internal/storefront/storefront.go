// Package storefront is what the shop's website needs: products to look at, a
// cart, placing an order and following it. Its operations are public, so
// everything they return can be read by anyone who asks.
//
// A cart's ID is random and works as its key: whoever has it can see the cart
// and, once it's placed, the order.
package storefront

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/payment"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Config says how the website works.
type Config struct {
	Channel   string        // The name of the sales channel that it is.
	WebURL    string        // Its address, where customers get back to after paying online.
	PanelURL  string        // The address of the admin panel, which shows the home page while staff edit it.
	PayWithin time.Duration // Orders to be paid in advance are cancelled after this. 0 = never.
	Emails    bool          // Whether customers with an email address hear about their order.
}

type service struct {
	Config
	pool     *pgxpool.Pool
	shop     *store.Store
	payments *payment.Service
	lookups  *limiter
	cards    *catchUp
}

// Register adds the storefront's routes.
func Register(api huma.API, pool *pgxpool.Pool, shop *store.Store, payments *payment.Service, config Config) {
	s := &service{Config: config, pool: pool, shop: shop, payments: payments, lookups: newLimiter(), cards: newCatchUp()}
	s.registerProducts(api)
	s.registerCart(api)
	s.registerOrders(api)
}

// handle registers a public operation that explains errors to customers, in the language of Accept-Language: the
// one of the page that they're on.
func handle[I, O any](s *service, api huma.API, method, path, summary string, handler func(context.Context, *I) (*O, error)) {
	rest.Handle(api, method, "/v1/store"+path, summary, func(ctx context.Context, in *I) (*O, error) {
		out, err := handler(ctx, in)
		return out, s.explain(ctx, err)
	}, func(op *huma.Operation) {
		op.Security, op.Middlewares = auth.Public, append(op.Middlewares, hear)
	})
}

// hear remembers the language that the website asks for.
func hear(ctx huma.Context, next func(huma.Context)) {
	if asked := text.Language(ctx.Header("Accept-Language")); asked.Known() {
		ctx = huma.WithContext(ctx, text.With(ctx.Context(), asked))
	}
	next(ctx)
}

// market is what everything on sale depends on.
type market struct {
	channel  int64 // The website.
	currency string
	language text.Language
	filled   bool // There are cards with prices of this channel in this currency.
	changed  bool // Some of them are out of date.
}

// args are what the prices depend on.
func (m market) args() pgx.NamedArgs {
	return pgx.NamedArgs{"channel": m.channel, "currency": m.currency}
}

// market reads it. Without a channel nothing is on sale.
func (s *service) market(ctx context.Context) (m market, err error) {
	err = s.pool.QueryRow(ctx, `SELECT c.id, r.currency, r.language, EXISTS (SELECT 1 FROM website_card_basis b WHERE b.channel_id = c.id AND b.currency = r.currency),
		EXISTS (SELECT 1 FROM website_card_change)
		FROM channel c, regional_setting r WHERE c.name = $1`, s.Channel).Scan(&m.channel, &m.currency, &m.language, &m.filled, &m.changed)
	if errors.Is(err, pgx.ErrNoRows) {
		return m, refuse(http.StatusServiceUnavailable, msg.ShopIsntOnline())
	}
	return m, err
}

// refusal is an error in words meant for customers. The ones in package rest talk to staff.
type refusal struct {
	status int
	field  string // Empty when it isn't about one.
	*text.Message
}

func refuse(status int, message *text.Message) error {
	return refusal{status: status, Message: message}
}

func conflict(message *text.Message) error {
	return refuse(http.StatusConflict, message)
}

func invalid(field string, problem *text.Message) error {
	return refusal{http.StatusUnprocessableEntity, field, problem}
}

// problems are the business errors a customer can run into.
var problems = map[string]*text.Message{
	"CUSTOMER_BLOCKED":     msg.CheckoutCustomerRefused(),
	"ITEM_UNAVAILABLE":     msg.CheckoutProductUnavailable(),
	"CART_CHANGED":         msg.CheckoutCartChanged(),
	"PRICE_CHANGED":        msg.CheckoutPriceChanged(),
	"SHIPPING_CHANGED":     msg.CheckoutDeliveryFeeChanged(),
	"SHIPPING_REQUIRED":    msg.CheckoutAddressNotServed(),
	"ADDRESS_REQUIRED":     msg.EnterFullAddress(),
	"DISCOUNT_UNAVAILABLE": msg.CheckoutCodeUnavailable(),
	"OUT_OF_STOCK":         msg.CheckoutProductSoldOut(),
}

// reason finds the words for an error of package store.
func reason(err error) error {
	var business *store.OrderError
	switch {
	case errors.As(err, &business) && problems[business.Code] != nil:
		return conflict(problems[business.Code])
	case errors.Is(err, store.ErrTotalChanged):
		return conflict(msg.CheckoutTotalChanged())
	case errors.Is(err, store.ErrCartEmpty):
		return conflict(msg.CartIsEmpty())
	case errors.Is(err, store.ErrCartNotFound), errors.Is(err, store.ErrCartExpired), errors.Is(err, store.ErrCartCompleted):
		return refuse(http.StatusNotFound, msg.CartNoLongerExists())
	}
	return err
}

// explain says a refusal in the customer's language.
func (s *service) explain(ctx context.Context, err error) error {
	var refused refusal
	if err == nil || !errors.As(reason(err), &refused) {
		return err
	}
	language, err := s.language(ctx)
	if err != nil {
		return err
	}
	return rest.NewProblem(refused.status, refused.field, refused.Message).In(language)
}

// language is what a customer reads: what they asked for, or else what the shop talks to its customers in. Not
// inside a transaction: it takes a connection.
func (s *service) language(ctx context.Context) (text.Language, error) {
	if asked := text.Asked(ctx); asked != "" {
		return asked, nil
	}
	return s.shopLanguage(ctx)
}

func (s *service) shopLanguage(ctx context.Context) (language text.Language, err error) {
	err = s.pool.QueryRow(ctx, `SELECT language FROM regional_setting`).Scan(&language)
	return language, err
}
