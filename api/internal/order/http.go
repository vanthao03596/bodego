package order

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/clock"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Once is part of every operation that must not happen twice. The page makes a
// key when it opens the dialog; sending the same key again returns the first
// result instead of repeating the operation.
type Once struct {
	Key string `json:"key" format:"uuid"`
}

// Payment records money received outside the system: cash, bank transfer, COD.
type Payment struct {
	Once
	Amount  int64  `json:"amount" minimum:"1" maximum:"1000000000000000"`
	Gateway string `json:"gateway" enum:"cash,bank_transfer,cod,card,other"`
}

// Shipment is a parcel that was handed to the carrier.
type Shipment struct {
	Once
	FulfillmentOrderID int64           `json:"fulfillmentOrderId" minimum:"1"`
	Items              []UnshippedItem `json:"items" minItems:"1" maxItems:"500" nullable:"false"`
	Carrier            string          `json:"carrier" maxLength:"100" required:"false"`
	TrackingNumber     string          `json:"trackingNumber" maxLength:"100" required:"false"`
}

// UnshippedItem points at products that haven't shipped yet.
type UnshippedItem struct {
	FulfillmentOrderLineID int64 `json:"fulfillmentOrderLineId" minimum:"1"`
	Quantity               int64 `json:"quantity" minimum:"1" maximum:"1000000"`
}

// Move ships products from another location than the one that keeps them for the order.
type Move struct {
	Once
	FulfillmentOrderID int64           `json:"fulfillmentOrderId" minimum:"1" doc:"Where they ship from now."`
	LocationID         int64           `json:"locationId" minimum:"1" doc:"Where they ship from after this."`
	Items              []UnshippedItem `json:"items" minItems:"1" maxItems:"500" nullable:"false"`
	Transfer           bool            `json:"transfer" required:"false" doc:"Starts a stock transfer for what the location doesn't have. Needs the permission to transfer stock. Left out, such a move is refused."`
}

// Removal takes products off the order before they ship.
type Removal struct {
	Once
	Items   []UnshippedItem `json:"items" minItems:"1" maxItems:"500" nullable:"false"`
	Restock bool            `json:"restock" doc:"False when the products are damaged or lost."`
	Reason  string          `json:"reason" enum:"customer,inventory,fraud,declined,staff,other"`
}

// Cancellation cancels an order that hasn't shipped.
type Cancellation struct {
	Reason  string `json:"reason" enum:"customer,inventory,fraud,declined,staff,other" doc:"The email to the customer gives the reasons customer, inventory and declined, and not the others."`
	Restock bool   `json:"restock"`
}

// ReturnTerms are what comes back, and what the customer gets instead.
type ReturnTerms struct {
	Items       []NewReturnItem `json:"items" minItems:"1" maxItems:"500" nullable:"false"`
	Exchange    []ExchangeItem  `json:"exchange" maxItems:"100" required:"false" doc:"What the customer gets instead of their money."`
	ShippingFee int64           `json:"shippingFee" minimum:"0" maximum:"1000000000000" doc:"Return postage the customer pays."`
}

// NewReturn is a request to send products back.
type NewReturn struct {
	Once
	ReturnTerms
	Requested bool `json:"requested" required:"false" doc:"The customer asked for it and nobody has decided yet."`
}

// ExchangeItem is a product that a customer gets for what they send back. As much of the same product as comes back
// keeps the price they paid, plus or minus what the two variants differ in price today. The rest has today's price.
type ExchangeItem struct {
	VariantID int64 `json:"variantId" minimum:"1"`
	Quantity  int64 `json:"quantity" minimum:"1" maximum:"100000"`
	Discount  int64 `json:"discount" minimum:"0" maximum:"1000000000000" required:"false" doc:"What to take off on top, for all of them together."`
}

// Exchange replaces what the customer gets.
type Exchange struct {
	Items []ExchangeItem `json:"items" maxItems:"100" nullable:"false" doc:"Empty when they only want their money."`
}

// Settlement is what receiving returned products does to the money.
type Settlement struct {
	Returned  int64 `json:"returned" doc:"What the products that come back are worth."`
	Fees      int64 `json:"fees" doc:"What the shop keeps of that."`
	Exchanged int64 `json:"exchanged" doc:"What the customer gets instead is worth."`
	Expected  int64 `json:"expected" doc:"What still has to come back is worth, as far as the customer would owe it."`
	Balance   int64 `json:"balance" doc:"In the end: above zero the shop owes the customer; below zero the customer still has to pay."`
}

// NewItem adds a product to an order that was placed already.
type NewItem struct {
	Once
	VariantID int64 `json:"variantId" minimum:"1"`
	Quantity  int64 `json:"quantity" minimum:"1" maximum:"100000"`
}

// Details are the parts of a placed order that can be corrected.
type Details struct {
	Email           rest.Field[string]        `json:"email,omitzero" maxLength:"200"`
	Phone           rest.Field[string]        `json:"phone,omitzero" maxLength:"30"`
	Note            rest.Field[string]        `json:"note,omitzero" maxLength:"1000"`
	Language        rest.Field[text.Language] `json:"language,omitzero" doc:"What the customer reads. The emails and the page to pay are in it from now on."`
	ShippingAddress *address.Address          `json:"shippingAddress,omitempty"`
	BillingAddress  *address.Address          `json:"billingAddress,omitempty"`
}

// Tracking corrects the shipping details of a parcel.
type Tracking struct {
	Carrier        string `json:"carrier" maxLength:"100"`
	TrackingNumber string `json:"trackingNumber" maxLength:"100"`
}

// Delivery is what became of a parcel.
type Delivery struct {
	Status string `json:"status" enum:"in_transit,delivered,refused"`
}

// Approval lets a customer send back what they asked to.
type Approval struct {
	ShippingFee *int64 `json:"shippingFee,omitempty" minimum:"0" maximum:"1000000000000" doc:"Return postage the customer pays. Left out, it stays as it was asked."`
}

// Refusal declines a return.
type Refusal struct {
	Reason string `json:"reason" maxLength:"500" required:"false" doc:"Someone who asked on the website can read it there."`
}

// NewReturnItem is one product in a parcel that comes back.
type NewReturnItem struct {
	FulfillmentID          int64  `json:"fulfillmentId" minimum:"1"`
	FulfillmentOrderLineID int64  `json:"fulfillmentOrderLineId" minimum:"1"`
	Quantity               int64  `json:"quantity" minimum:"1" maximum:"1000000"`
	Reason                 string `json:"reason" enum:"too_small,too_large,changed_mind,not_as_described,wrong_item,defective,other"`
	Note                   string `json:"note" maxLength:"500" required:"false"`
	RestockingFee          int64  `json:"restockingFee" minimum:"0" maximum:"1000000000000" required:"false"`
}

// Arrival is what arrived of a return.
type Arrival struct {
	LocationID   int64         `json:"locationId" minimum:"1" doc:"Where restocked products go."`
	Items        []ReceiptItem `json:"items" minItems:"1" maxItems:"500" nullable:"false"`
	SendExchange bool          `json:"sendExchange" required:"false" doc:"The new products can ship now, also when more has to come back. Once everything is back they always can."`
}

// Receipt records returned products that arrived.
type Receipt struct {
	Once
	Arrival
	Refund int64 `json:"refund" minimum:"0" maximum:"1000000000000000" required:"false" doc:"Money given back right away. It has to be all that the shop owes after this. Needs the permission to refund. What was paid online goes back through the gateway."`
}

// ReceiptItem is one product that arrived.
type ReceiptItem struct {
	ReturnLineID int64 `json:"returnLineId" minimum:"1"`
	Quantity     int64 `json:"quantity" minimum:"1" maximum:"1000000"`
	Restock      bool  `json:"restock"`
}

// Refund gives money back to the customer: through the gateway if it came that way, or else staff did it themselves.
type Refund struct {
	Once
	Amount        int64  `json:"amount" minimum:"1" maximum:"1000000000000000"`
	KeepOwing     bool   `json:"keepOwing" doc:"When refunding less than the shop owes: true keeps the rest as a debt, false settles it."`
	Reason        string `json:"reason" maxLength:"500" required:"false" doc:"For staff only."`
	RefundOutside bool   `json:"refundOutside" required:"false" doc:"The money came through the payment gateway, but staff gave it back in another way. Without this, the gateway sends it back."`
}

// Archive moves an order out of the way, or back.
type Archive struct {
	Archived bool `json:"archived"`
}

type returnChange[T any] struct {
	ID       int64 `path:"id" minimum:"1"`
	ReturnID int64 `path:"returnId" minimum:"1"`
	Body     T
}

type parcelChange[T any] struct {
	ID            int64 `path:"id" minimum:"1"`
	FulfillmentID int64 `path:"fulfillmentId" minimum:"1"`
	Body          T
}

// Counts says how many orders wait for something. Each number is the total of the list with that filter.
type Counts struct {
	Shipping  int64 `json:"shipping"`
	Payment   int64 `json:"payment"`
	InTransit int64 `json:"inTransit"`
	Refund    int64 `json:"refund"`
	Return    int64 `json:"return"`
}

// Maker is a staff member who has made orders.
type Maker struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// Makers are all of them, also those who left.
type Makers struct {
	Items []Maker `json:"items" nullable:"false"`
}

// What an order "o" waits for, in SQL. The list filters by these and Counts counts them.
const (
	needsShipping = `(o.cancelled_at IS NULL AND o.closed_at IS NULL AND o.fulfillment_status IN ('unfulfilled', 'partially_fulfilled'))`
	needsPayment  = `((SELECT balance FROM order_balance b WHERE b.order_id = o.id) < 0)`
	// needsPaymentNow is for a parcel that has arrived. An order can have others that are still to come.
	needsPaymentNow = `((SELECT arrived_due(o.id, -balance) FROM order_balance b WHERE b.order_id = o.id) > 0)`
	needsRefund     = `((SELECT balance FROM order_balance b WHERE b.order_id = o.id) > 0)`
	needsReturn     = `EXISTS (SELECT 1 FROM order_return r WHERE r.order_id = o.id AND r.status IN ('open', 'requested'))`
	needsAnswer     = `EXISTS (SELECT 1 FROM order_return r WHERE r.order_id = o.id AND r.status = 'requested')`
)

// hasParcel is whether an order "o" has a parcel with this delivery status, itself SQL.
func hasParcel(status string) string {
	return `EXISTS (SELECT 1 FROM fulfillment f WHERE f.order_id = o.id AND f.delivery_status = ` + status + `)`
}

type handlers struct {
	pool *pgxpool.Pool
	shop *store.Store
}

// Register adds the order routes. Days start at midnight in the shop's time zone.
func Register(api huma.API, pool *pgxpool.Pool, shop *store.Store) {
	h := handlers{pool, shop}
	registerDrafts(api, h)
	registerBatches(api, h)

	type listInput struct {
		rest.ListQuery
		State       string   `query:"state" enum:"valid,open,archived,cancelled" doc:"valid is every order that wasn't cancelled, as the dashboard counts them."`
		Financial   []string `query:"financial,explode" enum:"pending,partially_paid,paid,partially_refunded,refunded,voided"`
		Fulfillment []string `query:"fulfillment,explode" enum:"unfulfilled,partially_fulfilled,fulfilled,not_required"`
		Delivery    string   `query:"delivery" enum:"in_transit,delivered,refused" doc:"Orders with a parcel that is on its way, arrived or was refused."`
		Gateway     string   `query:"gateway" maxLength:"40" doc:"Orders whose customer chose to pay this way, such as bank_transfer."`
		Needs       string   `query:"needs" enum:"shipping,payment,refund,return,answer" doc:"The orders behind the counts on the dashboard. With payment, delivery=delivered means those with an arrived parcel that isn't paid."`
		Due         int64    `query:"due" minimum:"0" doc:"Orders with exactly this left to pay."`
		CustomerID  int64    `query:"customerId" minimum:"0"`
		ChannelID   int64    `query:"channelId" minimum:"0"`
		StaffID     int64    `query:"staffId" minimum:"0" doc:"Orders that this staff member made in the panel."`
		ProductID   int64    `query:"productId" minimum:"0" doc:"Orders with this product."`
		VariantID   int64    `query:"variantId" minimum:"0" doc:"Orders with this variant."`
		CategoryID  int64    `query:"categoryId" minimum:"0" doc:"Orders with a product that is in this category now."`
		City        string   `query:"city" maxLength:"100" doc:"Orders delivered to this state, or to this city where addresses have no state, however it's written."`
		From        string   `query:"from" format:"date" doc:"Placed on this day or later."`
		To          string   `query:"to" format:"date" doc:"Placed on this day or earlier."`
	}
	activity.List(api, pool, "/v1/orders", "List orders", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[Row]], error) {
		args, err := customer.ContactSearch(ctx, pool, in.Q)
		if err != nil {
			return nil, err
		}
		zone, err := clock.Zone(ctx, pool)
		if err != nil {
			return nil, err
		}
		maps.Copy(args, pgx.NamedArgs{
			"state": in.State, "needs": in.Needs, "delivery": in.Delivery, "gateway": in.Gateway, "due": in.Due, "customer": in.CustomerID, "channel": in.ChannelID, "staff": in.StaffID,
			"product": in.ProductID, "variant": in.VariantID, "category": in.CategoryID, "city": in.City, "from": in.From, "to": in.To, "timezone": zone.String(), "costs": auth.Can(ctx, auth.CostsView),
			"financial": append([]string{}, in.Financial...), "fulfillment": append([]string{}, in.Fulfillment...),
		})
		// Every way the city is written, so that city_key runs once for each and not
		// for every order. OFFSET 0 keeps it from running before DISTINCT.
		cities := []string{}
		var db rest.DB = pool
		if in.City != "" {
			// The list reads the same snapshot, so that it can't meet an order whose
			// city was written another way since. Only here: it takes two more trips.
			tx, err := pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
			if err != nil {
				return nil, err
			}
			defer func() { _ = tx.Rollback(ctx) }()
			if err := tx.QueryRow(ctx, `SELECT coalesce(array_agg(city), '{}') FROM (SELECT DISTINCT address_place(shipping_address) AS city FROM orders OFFSET 0) c
				WHERE city_key(city) = city_key($1)`, in.City).Scan(&cities); err != nil {
				return nil, err
			}
			db = tx
		}
		args["cities"] = cities
		page, err := rest.Find[Row](ctx, db, in.ListQuery, rest.List{
			SQL: `SELECT o.id, o.number, o.created_at, ` + CustomerName + ` AS customer,
				coalesce(o.phone, nullif(o.shipping_address->>'phone', ''), c.phone) AS phone, o.financial_status, o.fulfillment_status, o.return_status, ` + DeliveryStatus + ` AS delivery_status, ` + Gateway + ` AS gateway,
				o.cancelled_at, o.closed_at, (SELECT name FROM channel WHERE id = o.channel_id) AS channel, ` + staffName + ` AS staff, nullif(address_place(o.shipping_address), '') AS city, nullif(o.note, '') AS note,
				(SELECT current_total::bigint FROM order_balance b WHERE b.order_id = o.id) AS total,
				(SELECT balance::bigint FROM order_balance b WHERE b.order_id = o.id) AS balance,
				(SELECT arrived_due(o.id, -balance) FROM order_balance b WHERE b.order_id = o.id) AS arrived_due,
				CASE WHEN @costs THEN (SELECT goods - cost FROM order_profit p WHERE p.order_id = o.id) END AS profit,
				(SELECT coalesce(sum(quantity), 0) FROM order_line l WHERE l.order_id = o.id) AS item_count
				FROM orders o LEFT JOIN customer c ON c.id = o.customer_id
				WHERE (@q = '' OR strpos(search_text(concat_ws(' ', o.number, c.last_name, c.first_name, c.last_name,
					o.shipping_address->>'last_name', o.shipping_address->>'first_name', o.shipping_address->>'last_name')), search_text(@q)) > 0
					OR EXISTS (SELECT 1 FROM fulfillment f WHERE f.order_id = o.id AND strpos(lower(f.tracking_number), lower(@q)) > 0)
					OR ` + customer.ContactMatches([]string{"o.email"}, []string{"o.phone", "c.phone", "o.shipping_address->>'phone'"}) + `)
				AND CASE @state WHEN 'valid' THEN o.cancelled_at IS NULL WHEN 'open' THEN o.cancelled_at IS NULL AND o.closed_at IS NULL WHEN 'archived' THEN o.cancelled_at IS NULL AND o.closed_at IS NOT NULL
					WHEN 'cancelled' THEN o.cancelled_at IS NOT NULL ELSE true END
				AND (cardinality(@financial::text[]) = 0 OR o.financial_status = ANY (@financial))
				AND (cardinality(@fulfillment::text[]) = 0 OR o.fulfillment_status = ANY (@fulfillment))
				AND (@delivery = '' OR ` + hasParcel("@delivery") + `)
				AND (@gateway = '' OR ` + Gateway + ` = @gateway)
				AND CASE @needs
					WHEN 'shipping' THEN ` + needsShipping + `
					WHEN 'payment' THEN CASE WHEN @delivery = 'delivered' THEN ` + needsPaymentNow + ` ELSE ` + needsPayment + ` END
					WHEN 'refund' THEN ` + needsRefund + `
					WHEN 'return' THEN ` + needsReturn + `
					WHEN 'answer' THEN ` + needsAnswer + `
					ELSE true END
				AND (@due = 0 OR (SELECT balance FROM order_balance b WHERE b.order_id = o.id) = -@due::bigint)
				AND (@customer = 0 OR o.customer_id = @customer) AND (@channel = 0 OR o.channel_id = @channel) AND (@staff = 0 OR o.staff_id = @staff)
				AND (@product = 0 OR EXISTS (SELECT 1 FROM order_line l WHERE l.order_id = o.id AND l.product_id = @product))
				AND (@variant = 0 OR EXISTS (SELECT 1 FROM order_line l WHERE l.order_id = o.id AND l.variant_id = @variant))
				AND (@category = 0 OR EXISTS (SELECT 1 FROM order_line l JOIN product p ON p.id = l.product_id WHERE l.order_id = o.id AND p.category_id = @category))
				AND (@city = '' OR address_place(o.shipping_address) = ANY (@cities::text[]))
				AND o.created_at >= coalesce(nullif(@from, '')::date::timestamp AT TIME ZONE @timezone, '-infinity')
				AND o.created_at < coalesce((nullif(@to, '')::date + 1)::timestamp AT TIME ZONE @timezone, 'infinity')`,
			Args:      args,
			Sorts:     map[string]string{"": "created_at", "createdAt": "created_at", "total": "total", "customer": rest.ByText("customer")},
			PageFirst: true,
		})
		for i := range page.Items {
			customer.HideName(ctx, &page.Items[i].Customer)
			customer.HidePhone(ctx, page.Items[i].Phone)
			customer.HideNote(ctx, page.Items[i].Note)
		}
		return rest.Reply(page, err)
	}, auth.Needs(auth.OrdersView))

	// The list of staff itself is only for admins.
	rest.Handle(api, http.MethodGet, "/v1/orders/staff", "List who has made orders in the panel", func(ctx context.Context, _ *struct{}) (*rest.Output[Makers], error) {
		items, err := rest.Rows[Maker](ctx, pool, `SELECT * FROM (
			SELECT o.staff_id AS id, coalesce((SELECT name FROM users WHERE id = o.staff_id), max(o.staff_name)) AS name
			FROM orders o WHERE o.staff_id IS NOT NULL GROUP BY o.staff_id) s ORDER BY `+rest.ByText("name")+`, id`)
		return rest.Reply(Makers{items}, err)
	}, auth.Needs(auth.OrdersView))

	rest.Handle(api, http.MethodGet, "/v1/orders/counts", "Count the orders that wait for something", func(ctx context.Context, _ *struct{}) (*rest.Output[Counts], error) {
		return rest.Reply(rest.Row[Counts](ctx, pool, `SELECT
			count(*) FILTER (WHERE `+needsShipping+`) AS shipping,
			count(*) FILTER (WHERE b.balance < 0) AS payment,
			count(*) FILTER (WHERE `+hasParcel("'in_transit'")+`) AS in_transit,
			count(*) FILTER (WHERE b.balance > 0) AS refund,
			count(*) FILTER (WHERE `+needsReturn+`) AS return
			FROM orders o JOIN `+balances+` b ON b.order_id = o.id`))
	}, auth.Needs(auth.OrdersView))

	type emails struct {
		On bool `json:"on" doc:"Customers with an email address hear about what happens to their orders. Off without a mail server."`
	}
	rest.Handle(api, http.MethodGet, "/v1/orders/emails", "Say whether customers get emails about their orders", func(context.Context, *struct{}) (*rest.Output[emails], error) {
		return rest.Reply(emails{shop.Tell != nil}, nil)
	}, auth.Needs(auth.OrdersView))

	type several struct {
		IDs []int64 `query:"ids,explode" required:"true" minItems:"1" maxItems:"25"`
	}
	type details struct {
		Items []Order `json:"items" nullable:"false"`
	}
	rest.Handle(api, http.MethodGet, "/v1/orders/details", "Get several orders, in the order asked for", func(ctx context.Context, in *several) (*rest.Output[details], error) {
		out := details{Items: make([]Order, len(in.IDs))}
		for i, id := range in.IDs {
			var err error
			if out.Items[i], err = Read(ctx, pool, id); err != nil {
				return nil, err
			}
		}
		return rest.Reply(out, nil)
	}, auth.Needs(auth.OrdersView))

	rest.Handle(api, http.MethodGet, "/v1/orders/{id}", "Get an order", func(ctx context.Context, in *rest.ID) (*rest.Output[Order], error) {
		return rest.Reply(Read(ctx, pool, in.ID))
	}, auth.Needs(auth.OrdersView))

	operation(h, api, "/payments", "Record a payment", auth.OrdersPay, func(ctx context.Context, id, actor int64, in Payment) error {
		_, err := shop.MarkAsPaid(ctx, store.ManualPayment{OrderID: id, Key: in.Key, Amount: in.Amount, Gateway: in.Gateway, ActorID: actor})
		return h.sayMost(ctx, id, err)
	})
	operation(h, api, "/fulfillments", "Ship products", auth.OrdersShip, func(ctx context.Context, id, actor int64, in Shipment) error {
		if err := h.belongs(ctx, `SELECT 1 FROM fulfillment_order WHERE id = $1 AND order_id = $2`, in.FulfillmentOrderID, id); err != nil {
			return err
		}
		_, err := shop.Fulfill(ctx, in.Key, store.Shipment{
			FulfillmentOrderID: in.FulfillmentOrderID, Items: items(in.Items), Carrier: in.Carrier, TrackingNumber: in.TrackingNumber,
		}, actor)
		return err
	})
	operation(h, api, "/moves", "Ship products from another location", auth.OrdersShip, func(ctx context.Context, id, actor int64, in Move) error {
		if in.Transfer && !auth.Can(ctx, auth.InventoryTransfer) {
			return rest.Forbidden(msg.RoleCantTransferStock())
		}
		return shop.MoveItems(ctx, in.Key, id, store.Move{
			FulfillmentOrderID: in.FulfillmentOrderID, LocationID: in.LocationID, Items: items(in.Items), Transfer: in.Transfer,
		}, actor)
	})
	type destinations struct {
		Items []Destination `json:"items" nullable:"false"`
	}
	rest.Handle(api, http.MethodGet, "/v1/orders/{id}/moves", "Say where else the products could ship from", func(ctx context.Context, in *rest.ID) (*rest.Output[destinations], error) {
		items, err := findDestinations(ctx, pool, in.ID)
		return rest.Reply(destinations{items}, err)
	}, auth.Needs(auth.OrdersShip))
	operation(h, api, "/removals", "Remove products that haven't shipped", auth.OrdersCancel, func(ctx context.Context, id, actor int64, in Removal) error {
		_, err := shop.RemoveItems(ctx, in.Key, id, items(in.Items), in.Restock, in.Reason, actor)
		return err
	})
	operation(h, api, "/cancel", "Cancel an order", auth.OrdersCancel, func(ctx context.Context, id, actor int64, in Cancellation) error {
		return shop.Cancel(ctx, id, in.Reason, in.Restock, actor)
	})
	operation(h, api, "/returns", "Start a return", auth.OrdersReturn, func(ctx context.Context, id, actor int64, in NewReturn) error {
		_, err := shop.CreateReturn(ctx, in.Key, in.forStore(id, in.Requested), actor)
		return err
	})
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/returns/preview", "Work out what a return would do to the money, once everything is back",
		func(ctx context.Context, in *rest.Change[ReturnTerms]) (*rest.Output[Settlement], error) {
			result, err := shop.PreviewReturn(ctx, in.Body.forStore(in.ID, false))
			return rest.Reply(Settlement(result), err)
		}, auth.Needs(auth.OrdersReturn))
	operation(h, api, "/items", "Add a product at today's price", auth.OrdersEdit, func(ctx context.Context, id, actor int64, in NewItem) error {
		_, err := shop.AddItem(ctx, in.Key, id, in.VariantID, in.Quantity, actor)
		return err
	})
	operation(h, api, "/refunds", "Record a refund", auth.OrdersRefund, func(ctx context.Context, id, actor int64, in Refund) error {
		_, err := shop.RefundPayment(ctx, in.Key, store.Refund{OrderID: id, Amount: in.Amount, KeepOwing: in.KeepOwing, Outside: in.RefundOutside, Reason: in.Reason}, actor)
		return h.sayMost(ctx, id, err)
	})
	operation(h, api, "/archive", "Archive an order, or take it back", auth.OrdersEdit, func(ctx context.Context, id, _ int64, in Archive) error {
		return h.archive(ctx, id, in.Archived)
	})

	rest.Handle(api, http.MethodPatch, "/v1/orders/{id}", "Correct the contact details, addresses or note",
		func(ctx context.Context, in *rest.Change[Details]) (*rest.Output[Order], error) {
			return rest.Save(ctx, pool, func(tx pgx.Tx) (int64, error) {
				return in.ID, saveDetails(ctx, tx, in.ID, in.Body)
			}, Read)
		}, auth.Needs(auth.OrdersEdit))
	rest.Handle(api, http.MethodPatch, "/v1/orders/{id}/fulfillments/{fulfillmentId}", "Correct a parcel's tracking",
		func(ctx context.Context, in *parcelChange[Tracking]) (*rest.Output[Order], error) {
			return rest.Save(ctx, pool, func(tx pgx.Tx) (int64, error) {
				var name string
				var booked bool
				if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM waybill WHERE fulfillment_id = $1 AND cancelled_at IS NULL)`, in.FulfillmentID).Scan(&booked); err != nil {
					return 0, err
				}
				if booked {
					return 0, rest.Conflict(msg.TrackingIsFromCarrier())
				}
				if err := tx.QueryRow(ctx, `UPDATE fulfillment SET carrier = nullif($3, ''), tracking_number = nullif($4, '') WHERE id = $1 AND order_id = $2 AND delivery_status <> 'cancelled' RETURNING name`,
					in.FulfillmentID, in.ID, strings.TrimSpace(in.Body.Carrier), strings.TrimSpace(in.Body.TrackingNumber)).Scan(&name); err != nil {
					return 0, err
				}
				_, err := tx.Exec(ctx, `INSERT INTO order_event (order_id, type, actor_id, payload) VALUES ($1, 'order_tracking_changed', $2, jsonb_build_object('fulfillment', $3::text))`,
					in.ID, auth.User(ctx).ID, name)
				return in.ID, err
			}, Read)
		}, auth.Needs(auth.OrdersShip))
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/fulfillments/{fulfillmentId}/delivery", "Say what became of a parcel; refusing it starts a return",
		func(ctx context.Context, in *parcelChange[Delivery]) (*rest.Output[Order], error) {
			if err := h.belongs(ctx, `SELECT 1 FROM fulfillment WHERE id = $1 AND order_id = $2`, in.FulfillmentID, in.ID); err != nil {
				return nil, err
			}
			if err := shop.SetDelivery(ctx, in.FulfillmentID, in.Body.Status, auth.User(ctx).ID); err != nil {
				return nil, err
			}
			return rest.Reply(Read(ctx, pool, in.ID))
		}, auth.Needs(auth.OrdersShip))
	onReturn(h, api, "/approve", "Approve a return the customer asked for", func(ctx context.Context, id, actor int64, in Approval) error {
		return shop.ApproveReturn(ctx, id, in.ShippingFee, actor)
	})
	onReturn(h, api, "/decline", "Decline a return the customer asked for", func(ctx context.Context, id, actor int64, in Refusal) error {
		return shop.DeclineReturn(ctx, id, strings.TrimSpace(in.Reason), actor)
	})
	onReturn(h, api, "/receipts", "Receive returned products", func(ctx context.Context, id, actor int64, in Receipt) error {
		if in.Refund > 0 && !auth.Can(ctx, auth.OrdersRefund) {
			return rest.Forbidden(msg.RoleCantRefund())
		}
		receipt := in.forStore(id)
		receipt.Refund = in.Refund
		_, err := shop.ProcessReturn(ctx, in.Key, receipt, actor)
		return err
	})
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/returns/{returnId}/receipts/preview", "Work out what receiving these would do to the money",
		func(ctx context.Context, in *returnChange[Arrival]) (*rest.Output[Settlement], error) {
			if err := h.hasReturn(ctx, in.ID, in.ReturnID); err != nil {
				return nil, err
			}
			result, err := shop.PreviewReceipt(ctx, in.Body.forStore(in.ReturnID))
			return rest.Reply(Settlement(result), err)
		}, auth.Needs(auth.OrdersReturn))
	onReturn(h, api, "/exchange", "Change what the customer gets instead", func(ctx context.Context, id, actor int64, in Exchange) error {
		return shop.ChangeExchange(ctx, id, exchanged(in.Items), actor)
	})
	onReturn(h, api, "/exchange/send", "Let the new products ship before the old ones are back", func(ctx context.Context, id, actor int64, _ *struct{}) error {
		return shop.SendExchange(ctx, id, actor)
	})
	onReturn(h, api, "/close", "Close a return when the rest won't arrive", func(ctx context.Context, id, actor int64, _ *struct{}) error {
		return shop.CloseReturn(ctx, id, actor)
	})
}

// onReturn registers POST /v1/orders/{id}/returns/{returnId}<path>, which changes a
// return and answers with its order. run gets the id of the return. A T that is a
// pointer makes the body optional.
func onReturn[T any](h handlers, api huma.API, path, summary string, run func(ctx context.Context, id, actor int64, in T) error) {
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/returns/{returnId}"+path, summary, func(ctx context.Context, in *returnChange[T]) (*rest.Output[Order], error) {
		if err := h.hasReturn(ctx, in.ID, in.ReturnID); err != nil {
			return nil, err
		}
		if err := run(ctx, in.ReturnID, auth.User(ctx).ID, in.Body); err != nil {
			return nil, err
		}
		return rest.Reply(Read(ctx, h.pool, in.ID))
	}, auth.Needs(auth.OrdersReturn))
}

// operation registers POST /v1/orders/{id}<path>, which changes an order and
// answers with the order as it is afterwards.
func operation[T any](h handlers, api huma.API, path, summary string, needed auth.Permission, run func(ctx context.Context, id, actor int64, in T) error) {
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}"+path, summary, func(ctx context.Context, in *rest.Change[T]) (*rest.Output[Order], error) {
		if err := run(ctx, in.ID, auth.User(ctx).ID, in.Body); err != nil {
			return nil, err
		}
		return rest.Reply(Read(ctx, h.pool, in.ID))
	}, auth.Needs(needed))
}

// sayMost tells how much is possible when someone took or gave back too much.
func (h handlers) sayMost(ctx context.Context, order int64, err error) error {
	var business *store.OrderError
	if !errors.As(err, &business) {
		return err
	}
	var most struct{ Due, Refundable int64 }
	_ = json.Unmarshal([]byte(business.Detail), &most)
	var message func(amount any) *text.Message
	var amount int64
	switch business.Code {
	case "AMOUNT_EXCEEDS_BALANCE":
		message, amount = msg.AmountExceedsBalance, most.Due
	case "AMOUNT_EXCEEDS_PAID":
		message, amount = msg.AmountExceedsPaid, most.Refundable
	default:
		return err
	}
	var currency, here string
	if err := h.pool.QueryRow(ctx, `SELECT o.currency, r.country FROM orders o, regional_setting r WHERE o.id = $1`, order).Scan(&currency, &here); err != nil {
		return err
	}
	return rest.Invalid("amount", message(country.Money(amount, currency, here)))
}

// belongs returns pgx.ErrNoRows unless the part of an order named in a request
// is a part of the order in its path.
func (h handlers) belongs(ctx context.Context, sql string, part, order int64) error {
	return h.pool.QueryRow(ctx, sql, part, order).Scan(new(int))
}

func (h handlers) hasReturn(ctx context.Context, order, id int64) error {
	return h.belongs(ctx, `SELECT 1 FROM order_return WHERE id = $1 AND order_id = $2`, id, order)
}

func (h handlers) archive(ctx context.Context, id int64, archived bool) error {
	// An archived order is in none of the lists of things to do, so nobody would ship it anymore.
	err := rest.Changed(h.pool.Exec(ctx, `UPDATE orders o SET closed_at = CASE WHEN $2 THEN coalesce(closed_at, now()) END
		WHERE id = $1 AND NOT ($2 AND `+needsShipping+`)`, id, archived))
	if errors.Is(err, pgx.ErrNoRows) && archived {
		if err := h.belongs(ctx, `SELECT 1 FROM orders WHERE id = $1 AND id = $2`, id, id); err != nil {
			return err
		}
		return &store.OrderError{Code: "ORDER_NOT_SHIPPED"}
	}
	return err
}

func items(in []UnshippedItem) []store.Item {
	out := make([]store.Item, len(in))
	for i, item := range in {
		out[i] = store.Item(item)
	}
	return out
}

func (in ReturnTerms) forStore(order int64, requested bool) store.NewReturn {
	lines := make([]store.ReturnItem, len(in.Items))
	for i, item := range in.Items {
		lines[i] = store.ReturnItem(item)
	}
	return store.NewReturn{OrderID: order, Items: lines, Exchange: exchanged(in.Exchange), ShippingFee: in.ShippingFee, Requested: requested}
}

func (in Arrival) forStore(id int64) store.Receipt {
	received := make([]store.ReceivedItem, len(in.Items))
	for i, item := range in.Items {
		received[i] = store.ReceivedItem{ReturnLineID: item.ReturnLineID, Quantity: item.Quantity, Restock: item.Restock}
	}
	return store.Receipt{ReturnID: id, LocationID: in.LocationID, Items: received, SendExchange: in.SendExchange}
}

func exchanged(in []ExchangeItem) []store.ExchangeItem {
	out := make([]store.ExchangeItem, len(in))
	for i, item := range in {
		out[i] = store.ExchangeItem(item)
	}
	return out
}

func saveDetails(ctx context.Context, tx pgx.Tx, id int64, in Details) error {
	if err := customer.TidyAddresses(ctx, tx, in.ShippingAddress, in.BillingAddress); err != nil {
		return err
	}
	if err := customer.TidyContact(ctx, tx, &in.Email, &in.Phone, &in.Note); err != nil {
		return err
	}
	var c rest.Columns
	c.Add("email", in.Email)
	c.Add("phone", in.Phone)
	c.Add("note", in.Note)
	c.Add("language", in.Language)
	if in.ShippingAddress != nil {
		c.Put("shipping_address", in.ShippingAddress)
	}
	if in.BillingAddress != nil {
		c.Put("billing_address", in.BillingAddress)
	}
	if err := c.Update(ctx, tx, "orders", id); err != nil {
		return err
	}
	var cancelled, reachable, delivered bool
	if err := tx.QueryRow(ctx, `SELECT cancelled_at IS NOT NULL, num_nonnulls(email, phone) > 0,
		EXISTS (SELECT 1 FROM fulfillment_order WHERE order_id = o.id AND delivery_method = 'shipping')
		FROM orders o WHERE id = $1`, id).Scan(&cancelled, &reachable, &delivered); err != nil {
		return err
	}
	switch {
	case cancelled:
		return &store.OrderError{Code: "ORDER_CANCELLED"}
	case !reachable:
		return &store.OrderError{Code: "CONTACT_REQUIRED"}
	case in.ShippingAddress != nil && delivered && !in.ShippingAddress.Complete():
		return &store.OrderError{Code: "ADDRESS_REQUIRED"}
	}
	_, err := tx.Exec(ctx, `INSERT INTO order_event (order_id, type, actor_id) VALUES ($1, 'order_details_changed', $2)`, id, auth.User(ctx).ID)
	return err
}
