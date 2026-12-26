package order

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/customer"
	"github.com/vanthao03596/tanstack-admin/api/internal/pricing"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Draft is an order that staff enter for a customer, for example one that came
// in by phone. It is stored as a cart, so prices, discounts, shipping and stock
// follow the same rules as orders from the website.
type Draft struct {
	CustomerID       *int64            `json:"customerId" required:"false"`
	Email            string            `json:"email" maxLength:"200" required:"false"`
	Phone            string            `json:"phone" maxLength:"30" required:"false"`
	Address          *customer.Address `json:"address" required:"false"`
	BillingAddress   *customer.Address `json:"billingAddress" required:"false" doc:"Leave out when it's the delivery address."`
	ChannelID        *int64            `json:"channelId" required:"false" doc:"Where the order came from. Its prices apply, and only what is on sale there can be ordered."`
	PickupLocationID *int64            `json:"pickupLocationId" required:"false" doc:"The customer collects the order here instead of having it delivered."`
	Lines            []DraftLine       `json:"lines" minItems:"1" maxItems:"200" nullable:"false"`
	Codes            []string          `json:"codes" maxItems:"10" required:"false" nullable:"false"`
	ShippingMethodID *int64            `json:"shippingMethodId" required:"false"`
	PaymentMethod    string            `json:"paymentMethod" enum:"cash,bank_transfer,cod,card,other"`
	Note             string            `json:"note" maxLength:"1000" required:"false"`
}

// DraftLine is one product in a draft.
type DraftLine struct {
	VariantID  int64          `json:"variantId" minimum:"1"`
	Quantity   int32          `json:"quantity" minimum:"1" maximum:"100000"`
	Properties map[string]any `json:"properties,omitempty" doc:"What the customer asked for, such as a name to engrave."`
}

// Quote is what a draft costs right now.
type Quote struct {
	Subtotal        int64           `json:"subtotal"`
	DiscountTotal   int64           `json:"discountTotal"`
	ShippingTotal   int64           `json:"shippingTotal"`
	TaxTotal        int64           `json:"taxTotal"`
	Total           int64           `json:"total"`
	Lines           []QuoteLine     `json:"lines" nullable:"false"`
	Codes           []QuoteCode     `json:"codes" nullable:"false"`
	ShippingOptions []QuoteShipping `json:"shippingOptions" nullable:"false"`
	NeedsShipping   bool            `json:"needsShipping" doc:"True until a shipping method that still exists is chosen."`
	InStock         bool            `json:"inStock" doc:"Whether one location has everything, which it takes to place the order."`
}

// QuoteLine is the price of one line.
type QuoteLine struct {
	VariantID int64  `json:"variantId"`
	UnitPrice int64  `json:"unitPrice"`
	Discount  int64  `json:"discount"`
	Available *int64 `json:"available" doc:"The most that one location can send. Null when it can always be sold."`
}

// QuoteCode says whether a discount code works, and if not, why.
type QuoteCode struct {
	Code    string `json:"code"`
	Applied bool   `json:"applied"`
	Reason  string `json:"reason"`
}

// QuoteShipping is a way to deliver this draft.
type QuoteShipping struct {
	MethodID int64  `json:"methodId"`
	Name     string `json:"name"`
	Price    int64  `json:"price"`
}

type draftChange[T any] struct {
	ID   string `path:"id" format:"uuid" doc:"Made by the page that creates the order."`
	Body T
}

func registerDrafts(api huma.API, h handlers, currency string) {
	registerSavedDrafts(api, h)
	rest.Handle(api, http.MethodPut, "/v1/draft-orders/{id}", "Save a draft order and work out its price",
		func(ctx context.Context, in *draftChange[Draft]) (*rest.Output[Quote], error) {
			unknown, err := h.saveDraft(ctx, in.ID, in.Body, currency)
			if err != nil {
				return nil, err
			}
			res, err := h.shop.Quote(ctx, in.ID)
			if err != nil {
				return nil, err
			}
			return rest.Reply(h.quote(ctx, in.ID, res, unknown))
		}, auth.Needs(auth.OrdersEdit))

	type placeBody struct {
		Total int64 `json:"total" doc:"The total on screen. The order is refused if the real one differs."`
	}
	rest.Handle(api, http.MethodPost, "/v1/draft-orders/{id}/place", "Turn a draft into an order",
		func(ctx context.Context, in *draftChange[placeBody]) (*rest.Output[Order], error) {
			id, _, err := h.shop.Checkout(ctx, in.ID, in.Body.Total)
			if err != nil {
				return nil, err
			}
			// Placing twice returns the same order; the note about who did it is added once.
			if _, err := h.pool.Exec(ctx, `INSERT INTO order_event (order_id, type, actor_id)
				SELECT $1, 'order_created_in_admin', $2 WHERE NOT EXISTS (SELECT 1 FROM order_event WHERE order_id = $1 AND type = 'order_created_in_admin')`,
				id, auth.User(ctx).ID); err != nil {
				return nil, err
			}
			return rest.Reply(read(ctx, h.pool, id))
		}, rest.Created, auth.Needs(auth.OrdersEdit))
}

// maxTotal is as much as one order can cost. JavaScript can count a few times further.
const maxTotal = 1_000_000_000_000_000

// saveDraft replaces the cart's contents and returns the codes that don't exist.
func (h handlers) saveDraft(ctx context.Context, id string, in Draft, currency string) (unknown []string, err error) {
	if err := customer.CheckAddresses(in.Address, in.BillingAddress); err != nil {
		return nil, err
	}
	phone, err := customer.NormalizePhone(in.Phone)
	if err != nil {
		return nil, err
	}
	if in.PickupLocationID != nil {
		in.Address, in.ShippingMethodID = nil, nil
		var pickup bool
		if err := h.pool.QueryRow(ctx, `SELECT pickup FROM location WHERE id = $1`, in.PickupLocationID).Scan(&pickup); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		if !pickup {
			return nil, rest.Invalid("pickupLocationId", "Không nhận hàng được tại địa điểm này.")
		}
	}
	err = pgx.BeginFunc(ctx, h.pool, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			INSERT INTO cart (id, customer_id, currency, email, phone, shipping_address, shipping_method_id, payment_method, note,
			  billing_address, channel_id, pickup_location_id, draft)
			VALUES ($1, $2, $3, nullif(lower($4), ''), nullif($5, ''), $6, $7, $8, nullif($9, ''), $10, $11, $12, true)
			ON CONFLICT (id) DO UPDATE SET customer_id = EXCLUDED.customer_id, email = EXCLUDED.email, phone = EXCLUDED.phone,
			  shipping_address = EXCLUDED.shipping_address, shipping_method_id = EXCLUDED.shipping_method_id,
			  payment_method = EXCLUDED.payment_method, note = EXCLUDED.note,
			  billing_address = EXCLUDED.billing_address, channel_id = EXCLUDED.channel_id, pickup_location_id = EXCLUDED.pickup_location_id, updated_at = now()
			WHERE cart.status = 'active' AND cart.draft`, // Never a customer's own cart.
			id, in.CustomerID, currency, strings.TrimSpace(in.Email), phone, in.Address, in.ShippingMethodID, in.PaymentMethod, in.Note,
			in.BillingAddress, in.ChannelID, in.PickupLocationID)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return rest.Conflict("Đơn này đã được đặt.")
		}
		if _, err := tx.Exec(ctx, `DELETE FROM cart_line WHERE cart_id = $1`, id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM cart_discount_code WHERE cart_id = $1`, id); err != nil {
			return err
		}
		for _, line := range in.Lines {
			if _, err := tx.Exec(ctx, `INSERT INTO cart_line (cart_id, variant_id, quantity, properties) VALUES ($1, $2, $3, coalesce($4::jsonb, '{}'))
				ON CONFLICT (cart_id, variant_id, properties_hash) DO UPDATE SET quantity = cart_line.quantity + EXCLUDED.quantity`,
				id, line.VariantID, line.Quantity, properties(line.Properties)); err != nil {
				return err
			}
		}
		// Before it's saved: the list of drafts couldn't show it either.
		var tooMuch bool
		if err := tx.QueryRow(ctx, `SELECT coalesce(sum(l.quantity * variant_price(l.variant_id, l.quantity, c.currency, c.channel_id, c.customer_id)::numeric), 0) > $2
			FROM cart_line l JOIN cart c ON c.id = l.cart_id WHERE c.id = $1`, id, maxTotal).Scan(&tooMuch); err != nil {
			return err
		}
		if tooMuch {
			return rest.Invalid("lines", "Tổng tiền quá lớn. Kiểm tra lại số lượng và giá.")
		}
		for _, code := range in.Codes {
			tag, err := tx.Exec(ctx, `INSERT INTO cart_discount_code (cart_id, discount_code_id) SELECT $1, id FROM discount_code WHERE lower(code) = lower($2)
				ON CONFLICT (cart_id, discount_code_id) DO UPDATE SET cart_id = EXCLUDED.cart_id`, id, strings.TrimSpace(code))
			if err != nil {
				return err
			}
			if tag.RowsAffected() == 0 {
				unknown = append(unknown, code)
			}
		}
		return nil
	})
	return unknown, err
}

func (h handlers) quote(ctx context.Context, cart string, res *pricing.Result, unknown []string) (Quote, error) {
	q := res.Quote
	out := Quote{
		Subtotal: q.Subtotal, DiscountTotal: q.DiscountTotal, ShippingTotal: q.ShippingTotal, TaxTotal: q.TaxTotal, Total: q.Total,
		Lines: []QuoteLine{}, Codes: []QuoteCode{}, ShippingOptions: []QuoteShipping{}, NeedsShipping: res.NeedsShipping,
	}
	for _, line := range q.Lines {
		row := QuoteLine{UnitPrice: line.UnitPrice}
		if err := h.pool.QueryRow(ctx, `
			SELECT l.variant_id, CASE WHEN i.tracked AND NOT v.oversell THEN
			  greatest(0, (SELECT coalesce(max(s.available), 0) FROM stock_level s WHERE s.inventory_item_id = i.id)) END
			FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id WHERE l.id = $1`,
			line.CartLineID).Scan(&row.VariantID, &row.Available); err != nil {
			return out, err
		}
		for _, amount := range line.Allocations {
			row.Discount += amount
		}
		out.Lines = append(out.Lines, row)
	}
	for _, c := range res.Codes {
		out.Codes = append(out.Codes, QuoteCode{Code: c.Code, Applied: c.Applied, Reason: string(c.Reason)})
	}
	for _, code := range unknown {
		out.Codes = append(out.Codes, QuoteCode{Code: code, Reason: "NOT_FOUND"})
	}
	for _, o := range res.ShippingOptions {
		out.ShippingOptions = append(out.ShippingOptions, QuoteShipping{MethodID: o.MethodID, Name: o.Name, Price: o.Price})
	}
	// The same test as in place_order.
	err := h.pool.QueryRow(ctx, `
		WITH n AS (
		  SELECT v.inventory_item_id, bool_or(v.oversell) AS oversell, sum(l.quantity) AS qty
		  FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
		  WHERE l.cart_id = $1 AND i.tracked GROUP BY v.inventory_item_id)
		SELECT EXISTS (SELECT 1 FROM location c WHERE NOT EXISTS (
		  SELECT 1 FROM n LEFT JOIN stock_level s ON s.location_id = c.id AND s.inventory_item_id = n.inventory_item_id
		  WHERE NOT n.oversell AND coalesce(s.available, 0) < n.qty))`, cart).Scan(&out.InStock)
	return out, err
}

// properties makes "none" NULL instead of the JSON value null.
func properties(p map[string]any) any {
	if len(p) == 0 {
		return nil
	}
	return p
}
