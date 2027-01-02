package storefront

import (
	"cmp"
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/payment"
	"github.com/vanthao03596/bodego/api/internal/phone"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Order is an order as its customer sees it.
type Order struct {
	ID            int64             `json:"-"`
	Number        string            `json:"number"`
	PlacedAt      time.Time         `json:"placedAt"`
	CancelledAt   *time.Time        `json:"cancelledAt"`
	PaymentMethod string            `json:"paymentMethod" doc:"cod, bank_transfer or online. Something else for an order that staff entered."`
	Paid          bool              `json:"paid"`
	Due           int64             `json:"due" doc:"What is left to pay."`
	Transfer      *payment.Transfer `json:"transfer" db:"-" doc:"Where to send that by bank transfer. Null if they pay in another way, and for someone who looked the order up."`
	PayOnline     bool              `json:"payOnline" db:"-" doc:"Whether /carts/{id}/order/payment lets them pay that now."`
	Processing    bool              `json:"processing" doc:"They paid online, and their bank still has to confirm."`
	PayBy         *time.Time        `json:"payBy" doc:"When the order is cancelled if it isn't paid. Null if that won't happen."`
	Email         string            `json:"email" doc:"Where the customer hears about the order. Empty if nowhere, and for someone who looked the order up."`
	ShipTo        address.Address   `json:"-"`
	Address       OrderAddress      `json:"address" db:"-" doc:"Only the ward, the city and the state for someone who looked the order up."`
	Lines         []OrderLine       `json:"lines" nullable:"false"`
	Sent          []sentParcel      `json:"-"`
	Parcels       []Parcel          `json:"parcels" nullable:"false" db:"-"`
	ToSend        *Rest             `json:"toSend" doc:"What is still to be sent. Null if nothing is, and before the first parcel."`
	Shipped       bool              `json:"shipped" doc:"Whether everything is on its way, apart from what they get in exchange."`
	ShippingName  string            `json:"shippingName"`
	MinDays       *int64            `json:"minDays"`
	MaxDays       *int64            `json:"maxDays"`
	Subtotal      int64             `json:"subtotal"`
	DiscountTotal int64             `json:"discountTotal"`
	ShippingTotal int64             `json:"shippingTotal"`
	TaxTotal      int64             `json:"taxTotal"`
	TaxIncluded   bool              `json:"taxIncluded"`
	Total         int64             `json:"total"`
	CurrentTotal  int64             `json:"currentTotal" doc:"Without what came back or was taken off."`
	ReturnUntil   *time.Time        `json:"returnUntil" db:"-" doc:"When the time to ask for what is in returnable is over."`
	Returnable    []Returnable      `json:"returnable" nullable:"false" db:"-" doc:"What the customer can ask to return now."`
	Returns       []Return          `json:"returns" nullable:"false" db:"-"`
	Reviewable    []Reviewable      `json:"reviewable" nullable:"false" db:"-" doc:"What has arrived, for the customer to say something about."`
	ReviewAs      string            `json:"reviewAs" db:"-" doc:"What to call them then, if they agree. Empty for someone who looked the order up."`
}

// OrderAddress is where the order goes, written the way people there do.
type OrderAddress struct {
	Name    string   `json:"name"`
	Phone   string   `json:"phone"`
	Lines   []string `json:"lines" nullable:"false"`
	Country string   `json:"country" doc:"ISO 3166-1. Empty when it is the shop's, which nobody writes."`
}

// OrderLine is one product in an order.
type OrderLine struct {
	ProductID    int64      `json:"productId" doc:"0 when it's no longer there."`
	Title        string     `json:"title"`
	VariantTitle string     `json:"variantTitle"`
	Quantity     int64      `json:"quantity"`
	Returned     int64      `json:"returned" doc:"Units that came back."`
	Removed      int64      `json:"removed" doc:"Units that were taken off before they were sent."`
	UnitPrice    int64      `json:"unitPrice"`
	ImageID      *uuid.UUID `json:"imageId"`
}

// Parcel is a part of the order that was sent.
type Parcel struct {
	Number         int64        `json:"number" doc:"Which parcel of the order it is, counted from 1 over those that still wait too, as on its packing slip. 0 when what is in it needed no shipping and went with the others."`
	Carrier        string       `json:"carrier"`
	TrackingNumber string       `json:"trackingNumber"`
	TrackingURL    string       `json:"trackingUrl" doc:"Where the carrier says how far it is. Empty when the shop doesn't know such a page."`
	Status         string       `json:"status" enum:"in_transit,delivered,refused"`
	SentAt         time.Time    `json:"sentAt"`
	ChangedAt      *time.Time   `json:"changedAt"`
	Items          []ParcelItem `json:"items" nullable:"false"`
	Due            int64        `json:"due" doc:"What they pay when it arrives. Delivery is paid with the first parcel."`
}

// Rest is the part of an order that was sent without it.
type Rest struct {
	Items []ParcelItem `json:"items" nullable:"false"`
	Due   int64        `json:"due" doc:"What they pay when it arrives."`
}

// ParcelItem is a product in a part of an order.
type ParcelItem struct {
	Line     int   `json:"line" doc:"Which of the order's lines it is, counted from 0."`
	Quantity int64 `json:"quantity"`
}

// sentParcel is a Parcel as the database has it: only its carrier knows where to follow it.
type sentParcel struct {
	Parcel
	Waybill *struct{ Carrier, Code string } // Nil without one that customers can follow.
}

// Lookup is what a customer knows about their order.
type Lookup struct {
	Number string `json:"number" minLength:"1" maxLength:"20"`
	Phone  string `json:"phone" minLength:"1" maxLength:"30"`
}

// lookupInput is a request that can be used to try phone numbers.
type lookupInput[T any] struct {
	ForwardedFor string `header:"X-Forwarded-For" doc:"Who is asking: the website passes on what its proxy says."`
	Body         T
}

// visitor is the address that the nearest proxy saw. The ones before it are only what the visitor says.
func (in *lookupInput[T]) visitor() string {
	address, err := netip.ParseAddr(strings.TrimSpace(in.ForwardedFor[strings.LastIndex(in.ForwardedFor, ",")+1:]))
	if err != nil {
		return ""
	}
	return address.String()
}

func (s *service) registerOrders(api huma.API) {
	handle(s, api, http.MethodGet, "/carts/{id}/order", "Get the order a cart became", func(ctx context.Context, in *cartID) (*rest.Output[Order], error) {
		return rest.Reply(s.orderOf(ctx, in.ID))
	})
	type page struct {
		URL string `json:"url" doc:"The order's own page if there's nothing left to pay."`
	}
	handle(s, api, http.MethodPost, "/carts/{id}/order/payment", "Get the address where the customer pays online for the order a cart became", func(ctx context.Context, in *cartID) (*rest.Output[page], error) {
		url, err := s.payOnline(ctx, in.ID)
		return rest.Reply(page{url}, err)
	})
	handle(s, api, http.MethodPost, "/orders/lookup", "Find an order by its number and phone number", func(ctx context.Context, in *lookupInput[Lookup]) (*rest.Output[Order], error) {
		return rest.Reply(s.lookup(ctx, in.visitor(), in.Body))
	})
	handle(s, api, http.MethodPost, "/carts/{id}/order/returns", "Ask to return or exchange a part of the order a cart became", func(ctx context.Context, in *cartInput[ReturnRequest]) (*rest.Output[Order], error) {
		return rest.Reply(s.askReturn(ctx, in.Body, func() (Order, error) { return s.orderOf(ctx, in.ID) }))
	})
	handle(s, api, http.MethodPost, "/orders/lookup/returns", "Ask to return or exchange a part of an order found by its number and phone number", func(ctx context.Context, in *lookupInput[lookupReturn]) (*rest.Output[Order], error) {
		return rest.Reply(s.askReturn(ctx, in.Body.ReturnRequest, func() (Order, error) { return s.lookup(ctx, in.visitor(), in.Body.Lookup) }))
	})
}

func (s *service) orderOf(ctx context.Context, cart string) (Order, error) {
	return s.order(ctx, `o.cart_id = $1 AND NOT EXISTS (SELECT 1 FROM cart WHERE id = $1 AND draft)`, cart)
}

func (s *service) payOnline(ctx context.Context, cart string) (string, error) {
	order, err := s.orderOf(ctx, cart)
	if err != nil {
		return "", err
	}
	own, err := s.page(ctx, cart)
	if err != nil {
		return "", err
	}
	if !order.PayOnline {
		return own, nil
	}
	url, err := s.payments.Start(ctx, order.ID, own)
	if err != nil {
		slog.ErrorContext(ctx, "page to pay online", "order", order.ID, "err", err)
		return "", conflict(msg.PaymentPageDidntOpen())
	}
	return url, nil
}

// page is the address of an order on the website.
func (s *service) page(ctx context.Context, cart string) (string, error) {
	shop, err := s.shopLanguage(ctx)
	language := cmp.Or(text.Asked(ctx), shop)
	return s.WebURL + language.Page(shop, msg.PageOrder().In(language)) + cart, err
}

func (s *service) lookup(ctx context.Context, visitor string, in Lookup) (Order, error) {
	number := "#" + strings.TrimLeft(strings.TrimSpace(in.Number), "#")
	shop, err := country.OfShop(ctx, s.pool)
	if err != nil {
		return Order{}, err
	}
	stored, problem := phone.Normalize(in.Phone, shop)
	if problem != nil {
		return Order{}, invalid("phone", problem)
	}
	mine := visitor + " " + number
	if now := time.Now(); !s.lookups.allow(mine, maxLookups, now) || !s.lookups.allow(number, maxLookupsOfAll, now) {
		return Order{}, refuse(http.StatusTooManyRequests, msg.TooManyLookups())
	}
	order, err := s.order(ctx, `o.number = $1 AND $2 IN (o.phone, o.shipping_address->>'phone')`, number, stored)
	if err != nil {
		// One answer for a wrong number and a wrong phone, so that nobody learns which orders exist.
		if errors.Is(err, pgx.ErrNoRows) {
			return Order{}, refuse(http.StatusNotFound, msg.OrderLookupFailed())
		}
		return Order{}, err
	}
	s.lookups.forget(mine)
	order.Email, order.Transfer, order.PayOnline = "", nil, false
	order.Address.Name, order.Address.Phone, order.ReviewAs = "", "", ""
	order.Address.Lines = address.Address{Ward: order.ShipTo.Ward, City: order.ShipTo.City, State: order.ShipTo.State, Country: order.ShipTo.Country}.Lines()
	return order, nil
}

func (s *service) order(ctx context.Context, where string, args ...any) (Order, error) {
	out, err := rest.Row[Order](ctx, s.pool, `
		SELECT o.id, o.number, o.created_at AS placed_at, o.cancelled_at,
		  CASE WHEN `+payment.ChoseOnline+` THEN 'online' ELSE coalesce((SELECT payment_method FROM cart WHERE id = o.cart_id), '') END AS payment_method, `+payment.IsProcessing+` AS processing,
		  b.balance >= 0 AND b.paid > 0 AS paid, greatest(0, -b.balance) AS due,
		  CASE WHEN `+store.AwaitsPayment+` THEN o.created_at END AS pay_by, coalesce(o.email, '') AS email, coalesce(o.shipping_address, '{}') AS ship_to,
		  (SELECT coalesce(json_agg(json_build_object('productId', coalesce(l.product_id, 0), 'title', l.title, 'variantTitle', coalesce(l.variant_title, ''),
		     'quantity', l.quantity, 'returned', x.returned, 'removed', x.removed, 'unitPrice', l.unit_price,
		     'imageId', coalesce(v.image_id, (SELECT image_id FROM product_image WHERE product_id = l.product_id ORDER BY position LIMIT 1))) ORDER BY l.id), '[]')
		   FROM order_line l LEFT JOIN product_variant v ON v.id = l.variant_id
		   CROSS JOIN LATERAL (SELECT coalesce(sum(quantity) FILTER (WHERE return_line_id IS NOT NULL), 0) AS returned, coalesce(sum(quantity) FILTER (WHERE return_line_id IS NULL), 0) AS removed
		     FROM refund_line WHERE order_line_id = l.id) x
		   WHERE l.order_id = o.id) AS lines,
		  (SELECT coalesce(json_agg(json_build_object('number', coalesce(p.number, 0), 'carrier', coalesce(f.carrier, ''), 'trackingNumber', coalesce(f.tracking_number, ''),
		     'waybill', (SELECT json_build_object('carrier', w.carrier, 'code', w.code) FROM waybill w WHERE w.fulfillment_id = f.id AND w.cancelled_at IS NULL AND NOT w.test),
		     'status', f.delivery_status, 'sentAt', f.created_at, 'changedAt', f.delivery_changed_at, 'due', coalesce(p.due, 0),
		     'items', (SELECT json_agg(json_build_object('line', `+lineIndex+`, 'quantity', y.quantity) ORDER BY w.order_line_id)
		       FROM fulfillment_line y JOIN fulfillment_order_line w ON w.id = y.fulfillment_order_line_id WHERE y.fulfillment_id = f.id)) ORDER BY f.id), '[]')
		   FROM fulfillment f LEFT JOIN order_parcels(o.id) p ON p.fulfillment_id = f.id WHERE f.order_id = o.id AND f.delivery_status <> 'cancelled') AS sent,
		  (SELECT json_build_object('items', json_agg(json_build_object('line', `+lineIndex+`, 'quantity', w.quantity) ORDER BY w.order_line_id),
		     'due', (SELECT coalesce(sum(due), 0) FROM order_parcels(o.id) WHERE fulfillment_id IS NULL))
		   FROM (SELECT w.order_line_id, sum(w.remaining_quantity) AS quantity FROM fulfillment_order f JOIN fulfillment_order_line w ON w.fulfillment_order_id = f.id
		     WHERE f.order_id = o.id AND f.delivery_method <> 'none' AND w.remaining_quantity > 0 GROUP BY 1) w
		   WHERE EXISTS (SELECT 1 FROM fulfillment WHERE order_id = o.id AND delivery_status <> 'cancelled') HAVING count(*) > 0) AS to_send,
		  o.fulfillment_status = 'fulfilled' OR (o.fulfillment_status = 'partially_fulfilled' AND NOT EXISTS (
		    SELECT 1 FROM fulfillment_order f JOIN fulfillment_order_line w ON w.fulfillment_order_id = f.id
		    WHERE f.order_id = o.id AND w.remaining_quantity > 0 AND NOT EXISTS (SELECT 1 FROM exchange_line WHERE order_line_id = w.order_line_id))) AS shipped, coalesce(x.title, '') AS shipping_name, m.min_days, m.max_days,
		  o.subtotal, o.discount_total, o.shipping_total, o.tax_total, o.tax_included, o.total, b.current_total::bigint
		FROM orders o JOIN order_balance b ON b.order_id = o.id
		LEFT JOIN LATERAL (SELECT title, shipping_method_id FROM order_shipping_line WHERE order_id = o.id ORDER BY id LIMIT 1) x ON true
		LEFT JOIN shipping_method m ON m.id = x.shipping_method_id
		WHERE `+where, args...)
	if !s.Emails {
		out.Email = ""
	}
	if s.PayWithin <= 0 {
		out.PayBy = nil
	} else if out.PayBy != nil {
		*out.PayBy = out.PayBy.Add(s.PayWithin)
	}
	if err != nil {
		return out, err
	}
	out.Parcels = make([]Parcel, len(out.Sent))
	for i, p := range out.Sent {
		if p.Waybill != nil {
			p.TrackingURL = s.deliveries.TrackingURL(p.Waybill.Carrier, p.Waybill.Code)
		}
		out.Parcels[i] = p.Parcel
	}
	shop, err := country.OfShop(ctx, s.pool)
	if err != nil {
		return out, err
	}
	if out.Due > 0 && out.CancelledAt == nil {
		switch out.PaymentMethod {
		case payment.BankTransfer:
			if out.Transfer, err = s.payments.Transfer(ctx); err != nil {
				return out, err
			}
		case payment.Online:
			out.PayOnline = s.payments.IsOnline() && !out.Processing
		}
	}
	out.Address = OrderAddress{Name: out.ShipTo.FullName(), Phone: phone.Format(out.ShipTo.Phone, shop), Lines: out.ShipTo.Lines()}
	if out.ShipTo.Country != shop {
		out.Address.Country = out.ShipTo.Country
	}
	if err := s.addReturns(ctx, &out); err != nil {
		return out, err
	}
	if err := s.addReviews(ctx, &out); err != nil {
		return out, err
	}
	names, err := s.names(ctx)
	if err != nil {
		return out, err
	}
	translateOrder(names, &out)
	return out, names.Apply(ctx, s.pool)
}

// lineIndex is the SQL for which of an order's lines the order_line_id of "w" is.
const lineIndex = `(SELECT count(*) FROM order_line n WHERE n.order_id = o.id AND n.id < w.order_line_id)`

const (
	lookupWindow = 15 * time.Minute
	// maxLookups is for one visitor and one order, so that nobody can keep the customer from looking theirs up.
	maxLookups = 10
	// maxLookupsOfAll is for one order, against someone with many addresses.
	maxLookupsOfAll = 200
)

// limiter stops people from trying phone numbers until one fits an order. It is
// kept in memory: a restart or a second server only gives a few more tries.
type limiter struct {
	mu    sync.Mutex
	tries map[string][]time.Time
}

func newLimiter() *limiter { return &limiter{tries: map[string][]time.Time{}} }

// allow counts one more try for key, unless there were most of them already, and says which it is.
func (l *limiter) allow(key string, most int, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if len(l.tries) > 10_000 { // Rather than growing without end.
		for old, tries := range l.tries {
			if now.Sub(tries[len(tries)-1]) > lookupWindow {
				delete(l.tries, old)
			}
		}
	}
	recent := l.tries[key][:0]
	for _, at := range l.tries[key] {
		if now.Sub(at) < lookupWindow {
			recent = append(recent, at)
		}
	}
	if len(recent) >= most {
		return false
	}
	l.tries[key] = append(recent, now)
	return true
}

func (l *limiter) forget(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.tries, key)
}
