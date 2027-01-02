package order

import (
	"context"
	"net/http"
	"strconv"
	"time"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/pricing"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// CartRow is a draft or a customer's cart that hasn't become an order.
type CartRow struct {
	ID        string    `json:"id"`
	Customer  string    `json:"customer" doc:"Name, email or phone number, whatever is known."`
	Contact   string    `json:"contact"`
	Channel   *string   `json:"channel"`
	ItemCount int64     `json:"itemCount"`
	Subtotal  int64     `json:"subtotal" doc:"At today's prices, before discounts, shipping and tax."`
	UpdatedAt time.Time `json:"updatedAt"`
}

// SavedDraft is everything that was entered in a draft or a cart.
type SavedDraft struct {
	ID               string           `json:"id"`
	Draft            bool             `json:"draft" doc:"False for a customer's own cart: copy it to a new draft, it can't be changed."`
	CustomerID       *int64           `json:"customerId"`
	CustomerName     string           `json:"customerName"`
	Email            string           `json:"email"`
	Phone            string           `json:"phone"`
	Language         string           `json:"language" doc:"What the customer reads. The shop's if nobody knows."`
	Address          *address.Address `json:"address"`
	BillingAddress   *address.Address `json:"billingAddress"`
	ChannelID        *int64           `json:"channelId"`
	PickupLocationID *int64           `json:"pickupLocationId"`
	ShippingMethodID *int64           `json:"shippingMethodId"`
	PaymentMethod    string           `json:"paymentMethod"`
	Note             string           `json:"note"`
	Codes            []string         `json:"codes" nullable:"false"`
	Discount         *ManualDiscount  `json:"discount" doc:"What staff took off the whole order."`
	Lines            []SavedLine      `json:"lines" nullable:"false"`
}

// SavedLine is one product in a SavedDraft.
type SavedLine struct {
	VariantID    int64           `json:"variantId"`
	ProductTitle string          `json:"productTitle"`
	VariantTitle string          `json:"variantTitle"`
	Quantity     int64           `json:"quantity"`
	Properties   map[string]any  `json:"properties"`
	Discount     *ManualDiscount `json:"discount" doc:"What staff took off this line."`
	ImageID      *uuid.UUID      `json:"imageId" doc:"The variant's own image, or else the product's first."`
}

type draftID struct {
	ID string `path:"id" format:"uuid"`
}

var cartCustomer = `nullif(` + address.FullNameSQL("k.last_name", "k.first_name") + `, '')`

// cartLines adds up the products of a cart "c", as "l". The price goes by all units of a variant together, as in place_order.
var cartLines = `CROSS JOIN LATERAL (SELECT coalesce(sum(x.quantity), 0) AS item_count,
				    -- A price can go up after saveDraft looked at the total.
				    least(coalesce(sum(x.quantity * variant_price(x.variant_id, x.together, c.currency, c.channel_id, c.customer_id)::numeric), 0), ` + strconv.Itoa(pricing.MaxMoney) + `)::bigint AS subtotal
				  FROM (SELECT variant_id, quantity, sum(quantity) OVER (PARTITION BY variant_id) AS together FROM cart_line WHERE cart_id = c.id) x) l`

// abandoned is whether a customer left a cart "c" behind that they can be reached about.
// The orders are looked up in three steps, as an index can't serve them joined by OR. The one on
// email holds it in lower case; the exact email still has to match.
const abandoned = `(NOT c.draft AND num_nonnulls(c.email, c.phone, c.customer_id) > 0 AND c.updated_at < now() - interval '1 hour'
				    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.created_at > c.updated_at AND o.customer_id = c.customer_id)
				    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.created_at > c.updated_at AND lower(o.email) = lower(c.email) AND o.email = c.email)
				    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.created_at > c.updated_at AND o.phone = c.phone))`

func registerSavedDrafts(api huma.API, h handlers) {
	type listInput struct {
		rest.ListQuery
		Kind string `query:"kind" enum:"draft,abandoned" default:"draft" doc:"abandoned: carts of customers who can be reached and did nothing for an hour, nor ordered since."`
	}
	activity.List(api, h.pool, "/v1/draft-orders", "List drafts and abandoned carts", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[CartRow]], error) {
		args, err := customer.ContactSearch(ctx, h.pool, in.Q)
		if err != nil {
			return nil, err
		}
		args["kind"] = in.Kind
		page, err := rest.Find[CartRow](ctx, h.pool, in.ListQuery, rest.List{
			SQL: `SELECT c.id::text AS id, coalesce(` + cartCustomer + `, nullif(` + address.FullNameSQL("c.shipping_address->>'last_name'", "c.shipping_address->>'first_name'") + `, ''), c.email, c.phone, '') AS customer,
				coalesce(c.phone, c.email, k.phone, k.email, '') AS contact, h.name AS channel, l.item_count, l.subtotal, c.updated_at
				FROM cart c LEFT JOIN customer k ON k.id = c.customer_id LEFT JOIN channel h ON h.id = c.channel_id
				` + cartLines + `
				WHERE c.status = 'active' AND l.item_count > 0 AND CASE @kind WHEN 'draft' THEN c.draft
				  ELSE ` + abandoned + ` END
				AND (` + rest.Found(`concat_ws(' ', k.last_name, k.first_name, k.last_name, c.shipping_address->>'last_name', c.shipping_address->>'first_name', c.shipping_address->>'last_name', CASE WHEN @contacts THEN c.note END)`) + `
				  OR ` + customer.ContactMatches([]string{"c.email"}, []string{"c.phone", "k.phone"}) + `)`,
			Args:  args,
			Sorts: map[string]string{"": "updated_at", "updatedAt": "updated_at", "customer": rest.ByText("customer"), "subtotal": "subtotal"},
		})
		for i := range page.Items {
			customer.HideName(ctx, &page.Items[i].Customer)
			customer.HideName(ctx, &page.Items[i].Contact)
		}
		return rest.Reply(page, err)
	}, auth.Needs(auth.OrdersView))
	rest.Handle(api, http.MethodGet, "/v1/draft-orders/{id}", "Get a draft or an abandoned cart", func(ctx context.Context, in *draftID) (*rest.Output[SavedDraft], error) {
		draft, err := rest.Row[SavedDraft](ctx, h.pool, `
			SELECT c.id::text AS id, c.draft, c.customer_id, coalesce(`+cartCustomer+`, k.email, k.phone, '') AS customer_name, coalesce(c.email, '') AS email, coalesce(c.phone, '') AS phone, coalesce(c.language, (SELECT language FROM regional_setting)) AS language,
			       c.shipping_address AS address, c.billing_address, c.channel_id, c.pickup_location_id, c.shipping_method_id,
			       coalesce(c.payment_method, '') AS payment_method, coalesce(c.note, '') AS note,
			       ARRAY(SELECT d.code FROM cart_discount_code x JOIN discount_code d ON d.id = x.discount_code_id WHERE x.cart_id = c.id ORDER BY d.id) AS codes,
			       `+discountJSON("c")+` AS discount,
			       (SELECT coalesce(json_agg(json_build_object('variantId', l.variant_id, 'productTitle', p.title, 'variantTitle', v.title, 'quantity', l.quantity, 'properties', l.properties, 'discount', `+discountJSON("l")+`,
			          'imageId', coalesce(v.image_id, (SELECT m.image_id FROM product_image m WHERE m.product_id = p.id ORDER BY m.position LIMIT 1))) ORDER BY l.id), '[]')
			        FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN product p ON p.id = v.product_id WHERE l.cart_id = c.id) AS lines
			FROM cart c LEFT JOIN customer k ON k.id = c.customer_id WHERE c.id = $1 AND c.status = 'active'`, in.ID)
		if err != nil {
			return nil, err
		}
		customer.HideName(ctx, &draft.CustomerName)
		customer.HideEmail(ctx, &draft.Email)
		customer.HidePhone(ctx, &draft.Phone)
		customer.HideAddress(ctx, draft.Address)
		customer.HideAddress(ctx, draft.BillingAddress)
		customer.HideNote(ctx, &draft.Note)
		shop, err := country.OfShop(ctx, h.pool)
		if err != nil {
			return nil, err
		}
		if draft.Discount != nil {
			customer.HideContacts(ctx, shop, &draft.Discount.Reason)
		}
		for _, line := range draft.Lines {
			hideProperties(ctx, shop, line.Properties)
			if line.Discount != nil {
				customer.HideContacts(ctx, shop, &line.Discount.Reason)
			}
		}
		return rest.Reply(draft, nil)
	}, auth.Needs(auth.OrdersView))
	rest.Handle(api, http.MethodDelete, "/v1/draft-orders/{id}", "Delete a draft", func(ctx context.Context, in *draftID) (*struct{}, error) {
		return nil, rest.Changed(h.pool.Exec(ctx, `DELETE FROM cart WHERE id = $1 AND draft AND status = 'active'`, in.ID))
	}, auth.Needs(auth.OrdersEdit))
}
