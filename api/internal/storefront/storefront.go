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
)

// Config says how the website works.
type Config struct {
	Channel   string        // The name of the sales channel that it is.
	WebURL    string        // Its address, where customers get back to after paying online.
	PayWithin time.Duration // Orders to be paid in advance are cancelled after this. 0 = never.
	Emails    bool          // Whether customers with an email address hear about their order.
}

type service struct {
	Config
	pool     *pgxpool.Pool
	shop     *store.Store
	payments *payment.Service
	lookups  *limiter
}

// Register adds the storefront's routes.
func Register(api huma.API, pool *pgxpool.Pool, shop *store.Store, payments *payment.Service, config Config) {
	s := &service{Config: config, pool: pool, shop: shop, payments: payments, lookups: newLimiter()}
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
}

// market reads it. Without a channel nothing is on sale.
func (s *service) market(ctx context.Context) (m market, err error) {
	err = s.pool.QueryRow(ctx, `SELECT c.id, r.currency, r.language FROM channel c, regional_setting r WHERE c.name = $1`, s.Channel).Scan(&m.channel, &m.currency, &m.language)
	if errors.Is(err, pgx.ErrNoRows) {
		return m, refuse(http.StatusServiceUnavailable, "Cửa hàng chưa mở bán trên website.")
	}
	return m, err
}

// refusal is an error in words meant for customers. The ones in package rest talk to staff.
type refusal struct {
	status int
	field  string // Empty when it isn't about one.
	*text.Message
}

func refuse(status int, vietnamese string, args ...any) error {
	return refusal{status: status, Message: text.New(vietnamese, args...)}
}

func conflict(vietnamese string, args ...any) error {
	return refuse(http.StatusConflict, vietnamese, args...)
}

func invalid(field string, problem *text.Message) error {
	return refusal{http.StatusUnprocessableEntity, field, problem}
}

// problems are the business errors a customer can run into.
var problems = map[string]string{
	"CUSTOMER_BLOCKED":     "Shop chưa nhận được đơn từ số điện thoại hoặc email này. Hãy nhắn shop để được giúp.",
	"ITEM_UNAVAILABLE":     "Có sản phẩm trong giỏ vừa ngừng bán. Hãy xem lại giỏ hàng.",
	"CART_CHANGED":         "Giỏ hàng vừa thay đổi. Hãy xem lại rồi đặt lại.",
	"PRICE_CHANGED":        "Giá vừa thay đổi. Hãy xem lại tổng tiền rồi đặt lại.",
	"SHIPPING_CHANGED":     "Phí ship vừa thay đổi. Hãy xem lại tổng tiền rồi đặt lại.",
	"SHIPPING_REQUIRED":    "Shop chưa giao được tới địa chỉ này. Hãy nhắn shop để được giúp.",
	"ADDRESS_REQUIRED":     "Nhập đủ địa chỉ nhận hàng.",
	"DISCOUNT_UNAVAILABLE": "Mã giảm giá không còn dùng được. Hãy xem lại tổng tiền rồi đặt lại.",
	"OUT_OF_STOCK":         "Có sản phẩm trong giỏ vừa hết hàng. Hãy xem lại giỏ hàng.",
}

// reason finds the words for an error of package store.
func reason(err error) error {
	var business *store.OrderError
	switch {
	case errors.As(err, &business) && problems[business.Code] != "":
		return conflict(problems[business.Code])
	case errors.Is(err, store.ErrTotalChanged):
		return conflict("Tổng tiền vừa thay đổi. Hãy xem lại rồi đặt lại.")
	case errors.Is(err, store.ErrCartEmpty):
		return conflict("Giỏ hàng đang trống.")
	case errors.Is(err, store.ErrCartNotFound), errors.Is(err, store.ErrCartExpired), errors.Is(err, store.ErrCartCompleted):
		return refuse(http.StatusNotFound, "Giỏ hàng này không còn nữa.")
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
	if refused.field != "" {
		return rest.Invalid(refused.field, refused.In(language))
	}
	return huma.NewError(refused.status, refused.In(language))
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
