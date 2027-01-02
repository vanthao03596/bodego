// Package order shows orders and runs every operation on them. The rules live
// in the SQL functions behind the store package.
package order

import (
	"context"
	"time"

	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// Row is an order in the list.
type Row struct {
	ID                int64      `json:"id"`
	Number            string     `json:"number"`
	CreatedAt         time.Time  `json:"createdAt"`
	Customer          string     `json:"customer" doc:"Name, or the email or phone number when there is none."`
	Phone             *string    `json:"phone" doc:"The order's, or else the recipient's or the customer's."`
	Total             int64      `json:"total" doc:"What the order is worth now, after removals and returns."`
	Balance           int64      `json:"balance" doc:"Above zero the shop owes the customer; below zero the customer still has to pay."`
	ArrivedDue        int64      `json:"arrivedDue" doc:"How much of what the customer still has to pay is for parcels that arrived. Zero before one does."`
	Profit            *int64     `json:"profit" doc:"What is left of the products' price after their cost. Null when a cost isn't known, or for people who may not see costs."`
	ItemCount         int64      `json:"itemCount"`
	FinancialStatus   string     `json:"financialStatus"`
	FulfillmentStatus string     `json:"fulfillmentStatus"`
	ReturnStatus      string     `json:"returnStatus"`
	DeliveryStatus    *string    `json:"deliveryStatus" doc:"in_transit while a parcel is on its way, else refused if one was, else delivered. Null before anything ships."`
	Gateway           *string    `json:"gateway" doc:"How the customer chose to pay, whatever they paid with in the end."`
	CancelledAt       *time.Time `json:"cancelledAt"`
	ClosedAt          *time.Time `json:"closedAt"`
	Channel           *string    `json:"channel"`
	Staff             *string    `json:"staff" doc:"Who made the order in the panel. Null when the customer ordered."`
	City              *string    `json:"city" doc:"The province or city it's delivered to."`
	Note              *string    `json:"note"`
}

// Line is one product in the order, as it was when the customer bought it.
type Line struct {
	ID           int64          `json:"id"`
	ProductID    *int64         `json:"productId"`
	ImageID      *string        `json:"imageId" doc:"The variant's image as it is now, or else the product's first."`
	Title        string         `json:"title"`
	VariantTitle *string        `json:"variantTitle"`
	SKU          *string        `json:"sku"`
	UnitPrice    int64          `json:"unitPrice"`
	Discount     int64          `json:"discount" doc:"What was off all of them together, with their share of what was off the whole order."`
	UnitCost     *int64         `json:"unitCost" doc:"What one cost the shop when it was ordered. Null when that isn't known, or for people who may not see costs."`
	Quantity     int64          `json:"quantity"`
	Removed      int64          `json:"removed" doc:"Units taken off the order before shipping."`
	Properties   map[string]any `json:"properties"`
}

// ShippingLine is the shipping method the customer chose.
type ShippingLine struct {
	Title string `json:"title"`
}

// AppliedDiscount is a discount as it was when the order was placed.
type AppliedDiscount struct {
	Title  string  `json:"title" doc:"Of one that staff gave, the reason. Empty if they gave none."`
	Code   *string `json:"code"`
	Amount int64   `json:"amount"`
	Staff  *string `json:"staff" doc:"Who took it off while entering the order. Null for the shop's own discounts."`
	LineID *int64  `json:"lineId" doc:"The only line that staff took it off. Null if it's off the whole order."`
}

// ShipmentLine is one product to ship.
type ShipmentLine struct {
	ID        int64 `json:"id"`
	LineID    int64 `json:"lineId"`
	Remaining int64 `json:"remaining"`
	Worth     int64 `json:"worth" doc:"What the customer pays for what remains."`
}

// FulfillmentOrder is what one location still has to ship.
type FulfillmentOrder struct {
	ID             int64          `json:"id"`
	LocationID     int64          `json:"locationId"`
	Location       string         `json:"location"`
	DeliveryMethod string         `json:"deliveryMethod"`
	Movable        bool           `json:"movable" doc:"It could ship from another location."`
	Parcel         *int64         `json:"parcel" doc:"Which parcel of the order it becomes, counted from 1. Null when nothing is left to ship, or it needs no shipping and goes with the others."`
	Due            int64          `json:"due" doc:"What the customer still pays when it arrives, if all of it ships at once."`
	Lines          []ShipmentLine `json:"lines" nullable:"false"`
	Coming         []Coming       `json:"coming" nullable:"false" doc:"Stock transfers for this order that it waits for, or that didn't bring everything."`
}

// Coming is a stock transfer that brings products of a fulfillment order.
type Coming struct {
	TransferID int64  `json:"transferId"`
	From       string `json:"from"`
	Quantity   int64  `json:"quantity" doc:"Units still to come that haven't shipped yet."`
	Missing    int64  `json:"missing" doc:"Units that won't come, and that the location lacks for what is left to ship."`
}

// ShippedLine is one product in a parcel.
type ShippedLine struct {
	FulfillmentOrderLineID int64 `json:"fulfillmentOrderLineId"`
	LineID                 int64 `json:"lineId"`
	Quantity               int64 `json:"quantity"`
	Returnable             int64 `json:"returnable"`
	Returned               int64 `json:"returned" doc:"Units of this parcel that the shop has back."`
}

// Fulfillment is a parcel that has shipped. Cancelled ones are left out: they are in the events.
type Fulfillment struct {
	ID             int64         `json:"id"`
	Name           string        `json:"name"`
	Carrier        *string       `json:"carrier"`
	TrackingNumber *string       `json:"trackingNumber"`
	CreatedAt      time.Time     `json:"createdAt"`
	DeliveryStatus string        `json:"deliveryStatus" doc:"in_transit, delivered or refused"`
	Parcel         *int64        `json:"parcel" doc:"Which parcel of the order it is, counted from 1 over those that still wait too. Null when it needed no shipping and went with the others."`
	Due            int64         `json:"due" doc:"What the customer still pays for it. With a waybill, what its courier collects."`
	Cancellable    bool          `json:"cancellable" doc:"Its products can go back to what is left to ship, unless it has left the shop already. What customers pick up counts as delivered, and can too."`
	Waybill        *Waybill      `json:"waybill" doc:"What its carrier says about it, when the shop is connected there."`
	ReturnUntil    *time.Time    `json:"returnUntil" doc:"When the customer's time to return it is over. Null when the shop promises nothing, or they don't have it."`
	Lines          []ShippedLine `json:"lines" nullable:"false"`
}

// Waybill is a parcel at a carrier. Its code is the parcel's tracking number.
type Waybill struct {
	Carrier    string     `json:"carrier" doc:"The ID of the carrier, such as ghn."`
	Code       string     `json:"code"`
	Status     string     `json:"status" doc:"A word of GHN, such as delivering, whoever the carrier is: https://developer.ghn.vn/en/docs/master-data/order-status."`
	Test       bool       `json:"test" doc:"It's at the carrier's staging, so nobody picks it up."`
	COD        int64      `json:"cod" doc:"What the courier collects from the customer."`
	Fee        int64      `json:"fee" doc:"What the carrier charges the shop."`
	ExpectedAt *time.Time `json:"expectedAt" doc:"When it should arrive."`
	// Nobody tells the carrier.
	AddressChanged bool `json:"addressChanged" doc:"The order's address or phone number is another one than when the waybill was made."`
}

// ShipTo is the address of an order o, with the phone number that a courier calls. Waybills keep it.
const ShipTo = `jsonb_strip_nulls(coalesce(o.shipping_address, '{}') || jsonb_build_object('phone', coalesce(nullif(o.shipping_address->>'phone', ''), o.phone)))`

// ReturnLine is one product the customer sends back.
type ReturnLine struct {
	ID                     int64   `json:"id"`
	LineID                 int64   `json:"lineId"`
	FulfillmentOrderLineID int64   `json:"fulfillmentOrderLineId"`
	Quantity               int64   `json:"quantity"`
	Received               int64   `json:"received"`
	Reason                 string  `json:"reason"`
	Note                   *string `json:"note"`
	RestockingFee          int64   `json:"restockingFee"`
}

// ExchangeLine is one product the customer gets for what they send back.
type ExchangeLine struct {
	ID            int64   `json:"id"`
	VariantID     *int64  `json:"variantId"`
	ImageID       *string `json:"imageId"`
	Title         string  `json:"title"`
	VariantTitle  *string `json:"variantTitle"`
	SKU           *string `json:"sku"`
	Quantity      int64   `json:"quantity"`
	UnitPrice     int64   `json:"unitPrice"`
	ExtraDiscount int64   `json:"extraDiscount" doc:"What staff took off for this exchange, for all of them together."`
	Total         int64   `json:"total" doc:"What they pay for it, with the tax."`
	KeepsPrice    bool    `json:"keepsPrice" doc:"It has the price of the product it replaces, and not today's."`
	Location      *string `json:"location" doc:"Where it is held for them until it's part of the order. Null while it isn't."`
}

// Return is a request to send products back.
type Return struct {
	ID             int64          `json:"id"`
	Name           string         `json:"name"`
	Status         string         `json:"status" doc:"requested, open, closed, declined or cancelled"`
	Online         bool           `json:"online" doc:"The customer asked for it on the website, where they can follow it."`
	DeclineReason  *string        `json:"declineReason"`
	ShippingFee    int64          `json:"shippingFee"`
	CreatedAt      time.Time      `json:"createdAt"`
	Value          int64          `json:"value" doc:"What still has to come back is worth, after the fees. Zero once the return is over."`
	ExchangeSentAt *time.Time     `json:"exchangeSentAt" doc:"When the new products became part of the order."`
	Lines          []ReturnLine   `json:"lines" nullable:"false"`
	Exchange       []ExchangeLine `json:"exchange" nullable:"false" doc:"What the customer gets instead."`
}

// Transaction is money that moved, or was supposed to.
type Transaction struct {
	ID        int64     `json:"id"`
	Kind      string    `json:"kind"`
	Status    string    `json:"status"`
	Gateway   string    `json:"gateway"`
	Amount    int64     `json:"amount"`
	CreatedAt time.Time `json:"createdAt"`
}

// Event is one entry of the timeline.
type Event struct {
	ID        int64          `json:"id"`
	Type      string         `json:"type"`
	Actor     *string        `json:"actor"`
	Payload   map[string]any `json:"payload"`
	CreatedAt time.Time      `json:"createdAt"`
}

// Profit is what the products of an order bring in and cost, after removals and
// returns. Shipping, tax and other money given back aren't in it.
type Profit struct {
	Goods int64  `json:"goods" doc:"The price of the products after discounts, without tax."`
	Cost  *int64 `json:"cost" doc:"Without what went back into stock. Null when the cost of a product isn't known."`
}

// Order has everything the detail page needs.
type Order struct {
	ID                int64            `json:"id"`
	Number            string           `json:"number"`
	CreatedAt         time.Time        `json:"createdAt"`
	CancelledAt       *time.Time       `json:"cancelledAt"`
	CancelReason      *string          `json:"cancelReason"`
	ClosedAt          *time.Time       `json:"closedAt"`
	FinancialStatus   string           `json:"financialStatus"`
	FulfillmentStatus string           `json:"fulfillmentStatus"`
	ReturnStatus      string           `json:"returnStatus"`
	DeliveryStatus    *string          `json:"deliveryStatus"`
	Channel           *string          `json:"channel"`
	Staff             *string          `json:"staff" doc:"Who made the order in the panel. Null when the customer ordered."`
	Currency          string           `json:"currency"`
	Note              *string          `json:"note"`
	CustomerID        *int64           `json:"customerId"`
	CustomerName      string           `json:"customerName"`
	Email             *string          `json:"email"`
	Phone             *string          `json:"phone"`
	Language          string           `json:"language" doc:"What the customer reads: of the emails and the page to pay. The shop's if nobody knows."`
	ShippingAddress   *address.Address `json:"shippingAddress"`
	BillingAddress    *address.Address `json:"billingAddress"`
	ChannelID         *int64           `json:"channelId"`
	Subtotal          int64            `json:"subtotal"`
	ShippingTotal     int64            `json:"shippingTotal"`
	TaxTotal          int64            `json:"taxTotal"`
	TaxIncluded       bool             `json:"taxIncluded" doc:"Whether the tax is part of the prices, and not added to them."`
	Total             int64            `json:"total" doc:"When the order was placed."`
	CurrentTotal      int64            `json:"currentTotal" doc:"After removals, returns and adjustments."`
	Paid              int64            `json:"paid"`
	Refunded          int64            `json:"refunded"`
	Expected          int64            `json:"expected" doc:"What the customer won't have to pay because products are on their way back, for which they got others already."`
	Balance           int64            `json:"balance" doc:"Above zero the shop owes the customer; below zero the customer still has to pay. After expected."`
	ArrivedDue        int64            `json:"arrivedDue" doc:"How much of what the customer still has to pay is for parcels that arrived. Zero before one does."`

	Profit            *Profit            `json:"profit" db:"-" doc:"Null for people who may not see costs."`
	Lines             []Line             `json:"lines" nullable:"false" db:"-"`
	ShippingLines     []ShippingLine     `json:"shippingLines" nullable:"false" db:"-"`
	Discounts         []AppliedDiscount  `json:"discounts" nullable:"false" db:"-"`
	FulfillmentOrders []FulfillmentOrder `json:"fulfillmentOrders" nullable:"false" db:"-"`
	Fulfillments      []Fulfillment      `json:"fulfillments" nullable:"false" db:"-"`
	Returns           []Return           `json:"returns" nullable:"false" db:"-"`
	Transactions      []Transaction      `json:"transactions" nullable:"false" db:"-"`
	Events            []Event            `json:"events" nullable:"false" db:"-"`
}

// CustomerName is the SQL for who an order is for, from the order "o" and its customer "c".
var CustomerName = `coalesce(nullif(` + address.FullNameSQL("c.last_name", "c.first_name") + `, ''),
	nullif(` + address.FullNameSQL("o.shipping_address->>'last_name'", "o.shipping_address->>'first_name'") + `, ''), o.email, o.phone, '')`

// staffName is who made the order "o", as they are called now.
const staffName = `coalesce((SELECT name FROM users WHERE id = o.staff_id), o.staff_name)`

// Gateway is how the customer of the order "o" chose to pay. The payment that was expected then stays, also once it's paid.
const Gateway = `(SELECT gateway FROM payment_transaction t WHERE t.order_id = o.id AND t.kind = 'sale' AND t.status = 'pending' ORDER BY t.id LIMIT 1)`

// DeliveryStatus is how the parcels of the order "o" are doing: see Row.
const DeliveryStatus = `(SELECT CASE WHEN bool_or(f.delivery_status = 'in_transit') THEN 'in_transit' WHEN bool_or(f.delivery_status = 'refused') THEN 'refused'
	WHEN count(*) > 0 THEN 'delivered' END FROM fulfillment f WHERE f.order_id = o.id AND f.delivery_status <> 'cancelled')`

// Read returns an order as its page shows it.
func Read(ctx context.Context, db rest.DB, id int64) (Order, error) {
	o, err := rest.Row[Order](ctx, db, `
		SELECT o.id, o.number, o.created_at, o.cancelled_at, o.cancel_reason, o.closed_at, o.financial_status, o.fulfillment_status, o.return_status, `+DeliveryStatus+` AS delivery_status,
		       ch.name AS channel, `+staffName+` AS staff, o.channel_id, o.currency, o.note, o.customer_id, `+CustomerName+` AS customer_name, o.email, o.phone, coalesce(o.language, (SELECT language FROM regional_setting)) AS language, o.shipping_address, o.billing_address,
		       o.subtotal, o.shipping_total, o.tax_total, o.tax_included, o.total, b.current_total::bigint, b.paid::bigint, b.refunded::bigint, b.expected::bigint, b.balance::bigint, arrived_due(o.id, -b.balance) AS arrived_due
		FROM orders o JOIN order_balance b ON b.order_id = o.id
		LEFT JOIN customer c ON c.id = o.customer_id LEFT JOIN channel ch ON ch.id = o.channel_id
		WHERE o.id = $1`, id)
	if err != nil {
		return o, err
	}
	customer.HideName(ctx, &o.CustomerName)
	customer.HideEmail(ctx, o.Email)
	customer.HidePhone(ctx, o.Phone)
	customer.HideAddress(ctx, o.ShippingAddress)
	customer.HideAddress(ctx, o.BillingAddress)
	customer.HideNote(ctx, o.Note)
	shop, err := country.OfShop(ctx, db)
	if err != nil {
		return o, err
	}
	if o.Lines, err = rest.Rows[Line](ctx, db, `
		SELECT l.id, l.product_id,
		       coalesce((SELECT v.image_id FROM product_variant v WHERE v.id = l.variant_id),
		         (SELECT m.image_id FROM product_image m WHERE m.product_id = l.product_id ORDER BY m.position LIMIT 1))::text AS image_id, l.title, l.variant_title, l.sku, l.unit_price, l.unit_cost, l.quantity, l.properties,
		       (SELECT coalesce(sum(a.amount), 0)::bigint FROM discount_allocation a WHERE a.order_line_id = l.id) AS discount,
		       (SELECT coalesce(sum(r.quantity), 0) FROM refund_line r WHERE r.order_line_id = l.id AND r.return_line_id IS NULL) AS removed
		FROM order_line l WHERE l.order_id = $1 ORDER BY l.id`, id); err != nil {
		return o, err
	}
	canSeeCosts := auth.Can(ctx, auth.CostsView)
	for i := range o.Lines {
		hideProperties(ctx, shop, o.Lines[i].Properties)
		if !canSeeCosts {
			o.Lines[i].UnitCost = nil
		}
	}
	if canSeeCosts {
		profit, err := rest.Row[Profit](ctx, db, `SELECT goods, cost FROM order_profit WHERE order_id = $1`, id)
		if err != nil {
			return o, err
		}
		o.Profit = &profit
	}
	if o.ShippingLines, err = rest.Rows[ShippingLine](ctx, db, `SELECT title FROM order_shipping_line WHERE order_id = $1 ORDER BY id`, id); err != nil {
		return o, err
	}
	if o.Discounts, err = rest.Rows[AppliedDiscount](ctx, db, `
		SELECT d.title, d.code, (SELECT coalesce(sum(a.amount), 0)::bigint FROM discount_allocation a WHERE a.order_id = d.order_id AND a.index = d.index) AS amount,
		       CASE WHEN d.staff_id IS NOT NULL THEN coalesce((SELECT name FROM users WHERE id = d.staff_id), d.staff_name, '') END AS staff,
		       -- An exchange can have brought it to a later line too.
		       CASE WHEN d.staff_id IS NOT NULL AND d.allocation = 'each' THEN (SELECT min(a.order_line_id) FROM discount_allocation a WHERE a.order_id = d.order_id AND a.index = d.index) END AS line_id
		FROM discount_application d WHERE d.order_id = $1 ORDER BY d.index`, id); err != nil {
		return o, err
	}
	for i := range o.Discounts {
		if o.Discounts[i].Staff != nil {
			customer.HideContacts(ctx, shop, &o.Discounts[i].Title)
		}
	}
	if o.FulfillmentOrders, err = rest.Rows[FulfillmentOrder](ctx, db, `
		WITH waiting AS (SELECT * FROM parcel_lines($1) WHERE fulfillment_id IS NULL)
		SELECT f.id, f.location_id, l.name AS location, f.delivery_method,
		       f.delivery_method = 'shipping' AND EXISTS (SELECT 1 FROM location WHERE id <> f.location_id) AS movable,
		       p.number AS parcel, coalesce(p.due, 0) AS due,
		       (SELECT json_agg(json_build_object('id', x.id, 'lineId', x.order_line_id, 'remaining', x.remaining_quantity, 'worth', coalesce(w.worth, 0)) ORDER BY x.id)
		        FROM fulfillment_order_line x LEFT JOIN waiting w ON w.fulfillment_order_line_id = x.id WHERE x.fulfillment_order_id = f.id) AS lines,
		       (SELECT coalesce(json_agg(json_build_object('transferId', w.id, 'from', w.name, 'quantity', w.coming, 'missing', w.missing) ORDER BY w.id), '[]')
		        FROM (SELECT t.id, s.name, sum(least(x.remaining, n.units)) AS coming,
		                     -- What other orders wait for comes with their own transfers.
		                     sum(CASE WHEN x.rejected + x.cancelled > 0 THEN least(x.rejected + x.cancelled, n.units, greatest(0, -c.available - (
		                       SELECT coalesce(sum(y.remaining), 0) FROM stock_transfer u JOIN stock_transfer_line y ON y.transfer_id = u.id
		                       WHERE u.order_id IS NOT NULL AND u.status = 'in_transit' AND u.to_location_id = f.location_id AND y.inventory_item_id = x.inventory_item_id)))
		                     ELSE 0 END) AS missing
		              FROM stock_transfer t JOIN location s ON s.id = t.from_location_id JOIN stock_transfer_line x ON x.transfer_id = t.id
		              JOIN stock_level c ON c.location_id = t.to_location_id AND c.inventory_item_id = x.inventory_item_id
		              JOIN (SELECT o.inventory_item_id, sum(l.remaining_quantity) AS units FROM fulfillment_order_line l JOIN order_line o ON o.id = l.order_line_id
		                    WHERE l.fulfillment_order_id = f.id GROUP BY 1) n ON n.inventory_item_id = x.inventory_item_id
		              WHERE t.order_id = f.order_id AND t.to_location_id = f.location_id GROUP BY t.id, s.name) w
		        WHERE w.coming + w.missing > 0) AS coming
		FROM fulfillment_order f JOIN location l ON l.id = f.location_id
		LEFT JOIN order_parcels($1) p ON p.fulfillment_order_id = f.id AND p.fulfillment_id IS NULL WHERE f.order_id = $1 ORDER BY f.id`, id); err != nil {
		return o, err
	}
	if o.Fulfillments, err = rest.Rows[Fulfillment](ctx, db, `
		SELECT f.id, f.name, f.carrier, f.tracking_number, f.created_at, f.delivery_status, p.number AS parcel, coalesce(p.due, 0) AS due,
		       fulfillment_stays(f.id) IS NULL AS cancellable,
		       CASE WHEN f.delivery_status = 'delivered' THEN return_until(coalesce(f.delivery_changed_at, f.created_at)) END AS return_until,
		       (SELECT json_agg(json_build_object('fulfillmentOrderLineId', x.fulfillment_order_line_id, 'lineId', r.order_line_id,
		          'quantity', x.quantity, 'returnable', r.returnable,
		          'returned', (SELECT coalesce(sum(b.quantity), 0) FROM refund_line b JOIN return_line t ON t.id = b.return_line_id
		             WHERE t.fulfillment_id = x.fulfillment_id AND t.fulfillment_order_line_id = x.fulfillment_order_line_id)) ORDER BY x.fulfillment_order_line_id)
		        FROM fulfillment_line x JOIN returnable_line r ON r.fulfillment_id = x.fulfillment_id AND r.fulfillment_order_line_id = x.fulfillment_order_line_id
		        WHERE x.fulfillment_id = f.id) AS lines,
		       (SELECT json_build_object('carrier', w.carrier, 'code', w.code, 'status', w.status, 'test', w.test, 'cod', w.cod, 'fee', w.fee, 'expectedAt', w.expected_at,
		          'addressChanged', coalesce(w.ship_to <> `+ShipTo+`, false))
		        FROM waybill w WHERE w.fulfillment_id = f.id AND w.cancelled_at IS NULL) AS waybill
		FROM fulfillment f JOIN orders o ON o.id = f.order_id LEFT JOIN order_parcels($1) p ON p.fulfillment_id = f.id
		WHERE f.order_id = $1 AND f.delivery_status <> 'cancelled' ORDER BY f.id`, id); err != nil {
		return o, err
	}
	if o.Returns, err = rest.Rows[Return](ctx, db, `
		SELECT r.id, r.name, r.status, r.online, r.decline_reason, r.shipping_fee, r.created_at, r.exchange_sent_at,
		       CASE WHEN r.status IN ('requested', 'open') THEN return_value(r.id) ELSE 0 END AS value,
		       (SELECT coalesce(json_agg(json_build_object('id', e.id, 'variantId', e.variant_id,
		          'imageId', coalesce((SELECT v.image_id FROM product_variant v WHERE v.id = e.variant_id),
		            (SELECT m.image_id FROM product_image m WHERE m.product_id = e.product_id ORDER BY m.position LIMIT 1)),
		          'title', e.title, 'variantTitle', e.variant_title, 'sku', e.sku, 'quantity', e.quantity, 'unitPrice', e.unit_price,
		          'extraDiscount', e.extra_discount,
		          'total', e.unit_price * e.quantity - e.kept_discount - e.extra_discount + CASE WHEN o.tax_included THEN 0 ELSE e.tax END,
		          'keepsPrice', e.replaces_line_id IS NOT NULL, 'location', (SELECT name FROM location WHERE id = e.location_id)) ORDER BY e.id), '[]')
		        FROM exchange_line e WHERE e.return_id = r.id) AS exchange,
		       (SELECT json_agg(json_build_object('id', x.id, 'lineId', l.order_line_id, 'fulfillmentOrderLineId', l.id, 'quantity', x.quantity, 'reason', x.reason, 'note', x.note,
		          'restockingFee', x.restocking_fee,
		          'received', (SELECT coalesce(sum(quantity), 0) FROM refund_line WHERE return_line_id = x.id)) ORDER BY x.id)
		        FROM return_line x JOIN fulfillment_order_line l ON l.id = x.fulfillment_order_line_id WHERE x.return_id = r.id) AS lines
		FROM order_return r JOIN orders o ON o.id = r.order_id WHERE r.order_id = $1 ORDER BY r.id`, id); err != nil {
		return o, err
	}
	for _, r := range o.Returns {
		customer.HideContacts(ctx, shop, r.DeclineReason)
		for _, line := range r.Lines {
			customer.HideContacts(ctx, shop, line.Note)
		}
	}
	if o.Transactions, err = rest.Rows[Transaction](ctx, db, `
		SELECT id, kind, status, gateway, amount, created_at FROM payment_transaction WHERE order_id = $1 ORDER BY id`, id); err != nil {
		return o, err
	}
	o.Events, err = rest.Rows[Event](ctx, db, `
		SELECT e.id, e.type, u.name AS actor, e.payload, e.created_at
		FROM order_event e LEFT JOIN users u ON u.id = e.actor_id WHERE e.order_id = $1 ORDER BY e.id DESC`, id)
	for _, event := range o.Events {
		hideProperties(ctx, shop, event.Payload) // The reason for a refund, for one.
	}
	return o, err
}

// hideProperties is customer.HideContacts for each text in properties.
func hideProperties(ctx context.Context, shop string, properties map[string]any) {
	for name, value := range properties {
		if text, ok := value.(string); ok {
			customer.HideContacts(ctx, shop, &text)
			properties[name] = text
		}
	}
}
