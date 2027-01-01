package storefront

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Returnable is one product of a parcel that the customer can still ask to return.
type Returnable struct {
	ParcelID     int64      `json:"parcelId"`
	LineID       int64      `json:"lineId" doc:"Of the parcel. The same product can be in several."`
	ProductID    int64      `json:"-"`
	Title        string     `json:"title"`
	VariantTitle string     `json:"variantTitle"`
	ImageID      *uuid.UUID `json:"imageId"`
	Quantity     int64      `json:"quantity" doc:"The most that can still come back."`
	Swaps        []Swap     `json:"swaps" nullable:"false" doc:"What they can have instead: the variants of the same product."`
	Until        time.Time  `json:"-"`
}

// Swap is a variant to get for a product that comes back.
type Swap struct {
	VariantID  int64  `json:"variantId"`
	Title      string `json:"title" doc:"Empty for a product without options."`
	Same       bool   `json:"same" doc:"The one they have, for when something is wrong with it."`
	SoldOut    bool   `json:"soldOut"`
	Left       *int64 `json:"left" doc:"How many there are. Null when there's no limit."`
	Difference int64  `json:"difference" doc:"What it costs more than the one they have, today. Below zero it costs less."`
}

// Return is something that the customer sent or wants to send back.
type Return struct {
	Name          string         `json:"name" doc:"To write on the parcel."`
	Status        string         `json:"status" enum:"requested,open,closed,declined"`
	At            time.Time      `json:"at"`
	DeclineReason string         `json:"declineReason" doc:"Empty when the shop gave none."`
	ShippingFee   int64          `json:"shippingFee" doc:"Return postage the customer pays."`
	Items         []ReturnedItem `json:"items" nullable:"false"`
	Exchange      []ReturnedItem `json:"exchange" nullable:"false" doc:"What they get instead. Empty when they get their money back."`
	ExchangeSent  bool           `json:"exchangeSent" doc:"The new products are part of the order now."`
}

// ReturnedItem is one product of a return.
type ReturnedItem struct {
	ProductID    int64  `json:"productId" doc:"0 when it's no longer there."`
	Title        string `json:"title"`
	VariantTitle string `json:"variantTitle"`
	Quantity     int64  `json:"quantity"`
}

// ReturnRequest is what a customer wants to send back. Nothing happens until staff approve it.
type ReturnRequest struct {
	Key   string              `json:"key" format:"uuid" doc:"The same one when the request is sent again."`
	Items []ReturnRequestItem `json:"items" minItems:"1" maxItems:"100" nullable:"false"`
}

// ReturnRequestItem is one product of a ReturnRequest.
type ReturnRequestItem struct {
	ParcelID  int64  `json:"parcelId" minimum:"1"`
	LineID    int64  `json:"lineId" minimum:"1"`
	Quantity  int64  `json:"quantity" minimum:"1" maximum:"100000"`
	Reason    string `json:"reason" enum:"too_small,too_large,changed_mind,not_as_described,wrong_item,defective,other"`
	Note      string `json:"note" maxLength:"500" required:"false"`
	VariantID int64  `json:"variantId" minimum:"0" required:"false" doc:"One of its swaps. 0: their money."`
}

type lookupReturn struct {
	Lookup
	ReturnRequest
}

// addReturns fills in what came back of an order and what still can.
func (s *service) addReturns(ctx context.Context, o *Order) (err error) {
	// A parcel that the customer refused comes back by itself, so it isn't something they asked for.
	// Reasons that staff wrote for a request of their own are only theirs.
	if o.Returns, err = rest.Rows[Return](ctx, s.pool, `
		SELECT r.name, r.status, r.created_at AS at, CASE WHEN r.online THEN coalesce(r.decline_reason, '') ELSE '' END AS decline_reason, r.shipping_fee,
		       i.items, coalesce(e.exchange, '[]') AS exchange, r.exchange_sent_at IS NOT NULL AS exchange_sent
		FROM order_return r
		CROSS JOIN LATERAL (
		  SELECT json_agg(json_build_object('productId', coalesce(x.product_id, 0), 'title', x.title, 'variantTitle', coalesce(x.variant_title, ''), 'quantity', l.quantity) ORDER BY l.id) AS items, bool_and(l.reason = 'refused') AS refused
		  FROM return_line l JOIN fulfillment_order_line f ON f.id = l.fulfillment_order_line_id JOIN order_line x ON x.id = f.order_line_id WHERE l.return_id = r.id) i
		CROSS JOIN LATERAL (
		  SELECT json_agg(json_build_object('productId', coalesce(x.product_id, 0), 'title', x.title, 'variantTitle', coalesce(x.variant_title, ''), 'quantity', x.quantity) ORDER BY x.id) AS exchange
		  FROM exchange_line x WHERE x.return_id = r.id) e
		WHERE r.order_id = $1 AND r.status <> 'cancelled' AND NOT i.refused ORDER BY r.id`, o.ID); err != nil {
		return err
	}
	if o.Returnable, err = rest.Rows[Returnable](ctx, s.pool, `
		SELECT f.id AS parcel_id, r.fulfillment_order_line_id AS line_id, coalesce(x.product_id, 0) AS product_id, x.title, coalesce(x.variant_title, '') AS variant_title, r.returnable AS quantity, u.until,
		       coalesce((SELECT image_id FROM product_variant WHERE id = x.variant_id), (SELECT image_id FROM product_image WHERE product_id = x.product_id ORDER BY position LIMIT 1)) AS image_id,
		       (SELECT coalesce(json_agg(json_build_object('variantId', v.id, 'title', CASE WHEN v.title = 'Default Title' THEN '' ELSE v.title END, 'same', v.id = x.variant_id,
		          'soldOut', coalesce(v.available, 1) = 0, 'left', v.available, 'difference', v.price - p.price) ORDER BY v.position, v.id), '[]')
		        FROM (SELECT v.id, v.title, v.position, `+available+` AS available, variant_price(v.id, x.quantity, o.currency, o.channel_id, c.id, o.id) AS price
		              FROM product_variant v JOIN inventory_item i ON i.id = v.inventory_item_id WHERE v.product_id = x.product_id) v
		        WHERE v.price IS NOT NULL AND p.price IS NOT NULL) AS swaps
		FROM orders o JOIN fulfillment f ON f.order_id = o.id AND f.delivery_status = 'delivered'
		JOIN returnable_line r ON r.fulfillment_id = f.id AND r.returnable > 0 JOIN order_line x ON x.id = r.order_line_id
		CROSS JOIN LATERAL (SELECT CASE WHEN NOT o.guest THEN o.customer_id END AS id) c
		CROSS JOIN LATERAL (SELECT variant_price(x.variant_id, x.quantity, o.currency, o.channel_id, c.id, o.id) AS price) p
		CROSS JOIN LATERAL (SELECT return_until(coalesce(f.delivery_changed_at, f.created_at)) AS until) u
		WHERE o.id = $1 AND o.cancelled_at IS NULL AND u.until > now() AND (SELECT online FROM return_setting)
		ORDER BY f.id, r.fulfillment_order_line_id`, o.ID); err != nil {
		return err
	}
	for _, item := range o.Returnable {
		if o.ReturnUntil == nil || item.Until.Before(*o.ReturnUntil) {
			o.ReturnUntil = &item.Until
		}
	}
	return nil
}

// askReturn records what a customer wants to send back of the order that find gets.
func (s *service) askReturn(ctx context.Context, in ReturnRequest, find func() (Order, error)) (Order, error) {
	order, err := find()
	if err != nil {
		return Order{}, err
	}
	// Sent again after the answer got lost.
	err = s.pool.QueryRow(ctx, `SELECT 1 FROM order_return WHERE order_id = $1 AND idempotency_key = $2`, order.ID, in.Key).Scan(new(int))
	if !errors.Is(err, pgx.ErrNoRows) {
		return order, err
	}
	if !s.lookups.allow("return "+order.Number, maxLookups, time.Now()) {
		return Order{}, refuse(http.StatusTooManyRequests, msg.TooManyReturnRequests())
	}
	changed := conflict(msg.ReturnRequestOrderChanged())
	request := store.NewReturn{OrderID: order.ID, Requested: true, Online: true}
	for _, item := range in.Items {
		at := slices.IndexFunc(order.Returnable, func(r Returnable) bool { return r.ParcelID == item.ParcelID && r.LineID == item.LineID })
		twice := slices.ContainsFunc(request.Items, func(r store.ReturnItem) bool {
			return r.FulfillmentID == item.ParcelID && r.FulfillmentOrderLineID == item.LineID
		})
		if at < 0 || twice || item.Quantity > order.Returnable[at].Quantity {
			return Order{}, changed
		}
		request.Items = append(request.Items, store.ReturnItem{
			FulfillmentID: item.ParcelID, FulfillmentOrderLineID: item.LineID, Quantity: item.Quantity, Reason: item.Reason, Note: strings.TrimSpace(item.Note),
		})
		if item.VariantID == 0 {
			continue
		}
		swaps := order.Returnable[at].Swaps
		wanted := slices.IndexFunc(swaps, func(swap Swap) bool { return swap.VariantID == item.VariantID && !swap.SoldOut })
		if wanted < 0 {
			return Order{}, conflict(msg.ReturnRequestExchangeSoldOut())
		}
		known := slices.IndexFunc(request.Exchange, func(e store.ExchangeItem) bool { return e.VariantID == item.VariantID })
		if known < 0 {
			known, request.Exchange = len(request.Exchange), append(request.Exchange, store.ExchangeItem{VariantID: item.VariantID})
		}
		request.Exchange[known].Quantity += item.Quantity
		if left := swaps[wanted].Left; left != nil && request.Exchange[known].Quantity > *left {
			return Order{}, conflict(msg.OnlyLeft(*left))
		}
	}
	if _, err := s.shop.CreateReturn(ctx, in.Key, request, 0); err != nil {
		var business *store.OrderError
		if errors.As(err, &business) {
			return Order{}, changed
		}
		return Order{}, err
	}
	return find()
}
