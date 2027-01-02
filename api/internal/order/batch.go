package order

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// BatchShipment ships everything that's left of several orders.
type BatchShipment struct {
	Once
	Carrier string              `json:"carrier" maxLength:"100" required:"false"`
	Items   []BatchShipmentItem `json:"items" minItems:"1" maxItems:"100" nullable:"false"`
}

// BatchShipmentItem is one order to ship.
type BatchShipmentItem struct {
	OrderID        int64  `json:"orderId" minimum:"1"`
	TrackingNumber string `json:"trackingNumber" maxLength:"100" required:"false"`
}

// BatchPayment records the money received for several orders.
type BatchPayment struct {
	Once
	Gateway string             `json:"gateway" enum:"cash,bank_transfer,cod,card,other"`
	Items   []BatchPaymentItem `json:"items" minItems:"1" maxItems:"100" nullable:"false"`
}

// BatchPaymentItem is the money received for one order.
type BatchPaymentItem struct {
	OrderID int64 `json:"orderId" minimum:"1"`
	Amount  int64 `json:"amount" minimum:"1" maximum:"1000000000000000"`
}

// BatchOrders names the orders to do something to.
type BatchOrders struct {
	OrderIDs []int64 `json:"orderIds" minItems:"1" maxItems:"100" nullable:"false"`
}

// BatchResults says for each order whether it worked, in the order they were sent.
type BatchResults struct {
	Results []BatchResult `json:"results" nullable:"false"`
}

// BatchResult is what happened to one order.
type BatchResult struct {
	OrderID int64   `json:"orderId"`
	Error   *string `json:"error" doc:"Why this order was left as it was. Null when it worked."`
}

func registerBatches(api huma.API, h handlers) {
	batch(api, "/shipments", "Ship everything that's left of several orders", auth.OrdersShip, func(in BatchShipment) (ids []int64, run each) {
		for _, item := range in.Items {
			ids = append(ids, item.OrderID)
		}
		return ids, func(ctx context.Context, i int, actor int64) error {
			return h.shipRest(ctx, in.Key, in.Items[i].OrderID, strings.TrimSpace(in.Carrier), strings.TrimSpace(in.Items[i].TrackingNumber), actor)
		}
	})
	batch(api, "/payments", "Record payments for several orders", auth.OrdersPay, func(in BatchPayment) (ids []int64, run each) {
		for _, item := range in.Items {
			ids = append(ids, item.OrderID)
		}
		return ids, func(ctx context.Context, i int, actor int64) error {
			item := in.Items[i]
			_, err := h.shop.MarkAsPaid(ctx, store.ManualPayment{
				OrderID: item.OrderID, Key: rest.PartKey(in.Key, item.OrderID), Amount: item.Amount, Gateway: in.Gateway, ActorID: actor,
			})
			return h.sayMost(ctx, item.OrderID, err)
		}
	})
	batch(api, "/deliveries", "Mark every parcel of several orders that is on its way as delivered", auth.OrdersShip, func(in BatchOrders) (ids []int64, run each) {
		return in.OrderIDs, func(ctx context.Context, i int, actor int64) error {
			parcels, err := rest.Rows[struct{ ID int64 }](ctx, h.pool, `SELECT id FROM fulfillment WHERE order_id = $1 AND delivery_status = 'in_transit' ORDER BY id`, in.OrderIDs[i])
			if err != nil {
				return err
			}
			for _, parcel := range parcels {
				if err := h.shop.SetDelivery(ctx, parcel.ID, "delivered", actor); err != nil {
					return err
				}
			}
			return nil
		}
	})
	batch(api, "/archive", "Archive several orders", auth.OrdersEdit, func(in BatchOrders) (ids []int64, run each) {
		return in.OrderIDs, func(ctx context.Context, i int, _ int64) error {
			return h.archive(ctx, in.OrderIDs[i], true)
		}
	})
}

// each does a batch's work for the order at index i.
type each func(ctx context.Context, i int, actor int64) error

// batch registers POST /v1/orders/batch<path>. Orders don't wait for each
// other: one that can't be changed doesn't stop the rest.
func batch[T any](api huma.API, path, summary string, needed auth.Permission, open func(T) ([]int64, each)) {
	type input struct{ Body T }
	rest.Handle(api, http.MethodPost, "/v1/orders/batch"+path, summary, func(ctx context.Context, in *input) (*rest.Output[BatchResults], error) {
		ids, run := open(in.Body)
		out := BatchResults{Results: make([]BatchResult, len(ids))}
		for i, id := range ids {
			out.Results[i].OrderID = id
			if err := run(ctx, i, auth.User(ctx).ID); err != nil {
				out.Results[i].Error = new(rest.Explain(ctx, "order", id, err))
			}
		}
		return &rest.Output[BatchResults]{Body: out}, nil
	}, auth.Needs(needed))
}

// shipRest ships what's left of an order, one parcel for each location.
func (h handlers) shipRest(ctx context.Context, key string, id int64, carrier, trackingNumber string, actor int64) error {
	type part struct {
		ID             int64
		DeliveryMethod string
		Waits          bool
		Items          []store.Item
	}
	parts, err := rest.Rows[part](ctx, h.pool, `
		SELECT f.id, f.delivery_method, json_agg(json_build_object('fulfillment_order_line_id', l.id, 'quantity', l.remaining_quantity) ORDER BY l.id) AS items,
		       bool_or(EXISTS (SELECT 1 FROM stock_transfer t JOIN stock_transfer_line x ON x.transfer_id = t.id
		                       WHERE t.order_id = f.order_id AND t.to_location_id = f.location_id AND x.inventory_item_id = o.inventory_item_id AND x.remaining > 0)) AS waits
		FROM fulfillment_order f JOIN fulfillment_order_line l ON l.fulfillment_order_id = f.id JOIN order_line o ON o.id = l.order_line_id
		WHERE f.order_id = $1 AND l.remaining_quantity > 0 GROUP BY f.id ORDER BY f.id`, id)
	if err != nil {
		return err
	}
	if len(parts) == 0 {
		return h.shippedBy(ctx, key, id)
	}
	for _, p := range parts {
		if p.DeliveryMethod != "shipping" {
			return rest.Conflict(msg.OrderHasNoCarrier())
		}
		if p.Waits {
			return rest.Conflict(msg.OrderWaitsForStock())
		}
	}
	if len(parts) > 1 && trackingNumber != "" {
		return rest.Conflict(msg.OrderShipsFromSeveralLocations())
	}
	for _, p := range parts {
		if _, err := h.shop.Fulfill(ctx, rest.PartKey(key, p.ID), store.Shipment{
			FulfillmentOrderID: p.ID, Items: p.Items, Carrier: carrier, TrackingNumber: trackingNumber,
		}, actor); err != nil {
			return err
		}
	}
	return nil
}

// shippedBy accepts an order with nothing left to ship when this batch shipped it,
// which happens when the batch is sent again after a lost answer.
func (h handlers) shippedBy(ctx context.Context, key string, id int64) error {
	ids, err := rest.Rows[struct{ ID int64 }](ctx, h.pool, `SELECT id FROM fulfillment_order WHERE order_id = $1`, id)
	if err != nil {
		return err
	}
	keys := make([]string, len(ids))
	for i, part := range ids {
		keys[i] = rest.PartKey(key, part.ID)
	}
	err = h.pool.QueryRow(ctx, `SELECT 1 FROM fulfillment WHERE order_id = $1 AND idempotency_key = ANY ($2::uuid[]) LIMIT 1`, id, keys).Scan(new(int))
	if errors.Is(err, pgx.ErrNoRows) {
		return &store.OrderError{Code: "NOTHING_LEFT"}
	}
	return err
}
