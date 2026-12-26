package rest

import (
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/vanthao03596/tanstack-admin/api/internal/store"
)

// Invalid is a 422 that points at one field of the request body.
func Invalid(field, message string) error {
	return huma.Error422UnprocessableEntity(message, &huma.ErrorDetail{Location: "body." + field, Message: message})
}

// Conflict is a 409.
func Conflict(message string) error { return huma.Error409Conflict(message) }

// taken explains the unique constraints that a request can run into.
var taken = map[string]struct{ field, message string }{
	"product_handle_key":               {"handle", "Another product already uses this handle."},
	"inventory_item_sku_key":           {"variants", "Another variant already uses one of these SKUs."},
	"collection_handle_key":            {"handle", "Another collection already uses this handle."},
	"customer_email_ci":                {"email", "Another customer already uses this email."},
	"customer_phone_uq":                {"phone", "Another customer already uses this phone number."},
	"customer_group_name_key":          {"name", "Another group already has this name."},
	"discount_code_ci":                 {"codes", "Another discount already uses one of these codes."},
	"shipping_zone_name_key":           {"name", "Another zone already has this name."},
	"shipping_zone_region_pkey":        {"regions", "One of these places already belongs to another zone."},
	"shipping_method_zone_id_name_key": {"methods", "Two methods in one zone can't have the same name."},
	"channel_name_key":                 {"name", "Another channel already has this name."},
	"price_list_price_pkey":            {"prices", "The same variant has two prices for the same quantity."},
	"product_image_pkey":               {"images", "The same image was added twice."},
	"category_name_key":                {"name", "Another category already has this name."},
	"users_email_key":                  {"email", "Someone with this email already has access."},
}

// inUse explains the foreign keys that stop a delete.
var inUse = map[string]string{
	"discount_redemption_discount_id_fkey":  "This discount was used in orders, so it can't be deleted. End it instead.",
	"discount_customer_group_group_id_fkey": "A discount is limited to this group. Change that discount first.",
	"stock_level_location_id_fkey":          "This location has stock records, so it can't be deleted.",
	"orders_channel_id_fkey":                "Orders or carts came in through this channel, so it can't be deleted.",
	"cart_channel_id_fkey":                  "Orders or carts came in through this channel, so it can't be deleted.",
	"product_image_image_id_fkey":           "One of the images no longer exists. Upload it again.",
	"fulfillment_order_location_id_fkey":    "Orders ship from this location, so it can't be deleted.",
	"cart_pickup_location_id_fkey":          "Orders or drafts are collected at this location, so it can't be deleted.",
	"stock_transfer_from_location_id_fkey":  "Stock was moved from or to this location, so it can't be deleted.",
	"stock_transfer_to_location_id_fkey":    "Stock was moved from or to this location, so it can't be deleted.",
	"product_category_id_fkey":              "This category no longer exists.",
}

type explanation struct {
	status  int
	message string
}

// business explains the codes that the SQL functions raise.
var business = map[string]explanation{
	"ORDER_NOT_FOUND":             {404, "This order doesn't exist."},
	"FULFILLMENT_ORDER_NOT_FOUND": {404, "This shipment doesn't exist."},
	"RETURN_NOT_FOUND":            {404, "This return doesn't exist."},
	"ORDER_CANCELLED":             {409, "This order was cancelled."},
	"ORDER_ALREADY_FULFILLED":     {409, "Part of this order has shipped, so it can't be cancelled. Remove the unshipped items instead."},
	"NOTHING_DUE":                 {409, "This order has nothing left to collect."},
	"NOTHING_LEFT":                {409, "There's nothing left to ship."},
	"NOTHING_TO_REFUND":           {409, "The shop doesn't owe this customer anything. Enter an amount to refund anyway."},
	"RETURN_NOT_REQUESTED":        {409, "This return was already approved, declined or closed."},
	"TRANSFER_NOT_FOUND":          {404, "This transfer doesn't exist."},
	"TRANSFER_NOT_OPEN":           {409, "This transfer is already closed."},
	"CUSTOMER_BLOCKED":            {409, "This customer is blocked, so they can't order."},
	"RETURN_NOT_OPEN":             {409, "This return is already closed."},
	"IDEMPOTENCY_CONFLICT":        {409, "This was already submitted with other values. Close the dialog and try again."},
	"QUANTITY_INVALID":            {409, "One of the quantities is no longer available. Someone may have changed this order; reload and check."},
	"AMOUNT_INVALID":              {422, "Enter an amount above zero."},
	"LOCATION_REQUIRED":           {422, "Choose where to restock the items."},
	"ITEM_NOT_TRACKED":            {409, "Stock isn't tracked for this item."},
	"CART_NOT_FOUND":              {404, "This draft order doesn't exist."},
	"CART_EXPIRED":                {409, "This draft order has expired."},
	"CART_CHANGED":                {409, "The items changed. Check the order and try again."},
	"CONTACT_REQUIRED":            {422, "Enter an email address or a phone number."},
	"ADDRESS_REQUIRED":            {422, "Enter a delivery address."},
	"SHIPPING_REQUIRED":           {422, "Choose a shipping method."},
	"ITEM_UNAVAILABLE":            {409, "One of the products isn't active, or isn't on sale on this channel yet."},
	"PRICE_CHANGED":               {409, "A price changed. Check the new total and try again."},
	"SHIPPING_CHANGED":            {409, "The shipping price changed. Check the new total and try again."},
	"DISCOUNT_UNAVAILABLE":        {409, "One of the discounts is no longer available."},
	"OUT_OF_STOCK":                {409, "No single location has enough stock for this."},
}

// Translate turns database and business errors into HTTP errors. Anything it
// doesn't know becomes a logged 500 with a generic message.
func Translate(err error) error {
	var status huma.StatusError
	var order *store.OrderError
	var pg *pgconn.PgError
	switch {
	case errors.As(err, &status):
		return err
	case errors.Is(err, pgx.ErrNoRows):
		return huma.Error404NotFound("not found")
	case errors.Is(err, store.ErrCartNotFound):
		return huma.Error404NotFound(business["CART_NOT_FOUND"].message)
	case errors.Is(err, store.ErrCartExpired), errors.Is(err, store.ErrCartCompleted):
		return Conflict("This draft was already placed or has expired.")
	case errors.Is(err, store.ErrCartEmpty):
		return Invalid("lines", "Add at least one product.")
	case errors.Is(err, store.ErrTotalChanged):
		return Conflict("The total changed. Check the new total and try again.")
	case errors.As(err, &order):
		return translateOrder(order)
	case errors.As(err, &pg):
		return translatePostgres(pg)
	}
	return err
}

func translateOrder(err *store.OrderError) error {
	// Some codes say how much is possible.
	var detail struct {
		Due        int64  `json:"due"`
		Refundable int64  `json:"refundable"`
		OnHand     int64  `json:"on_hand"`
		Available  int64  `json:"available"`
		Item       string `json:"item"`
	}
	_ = json.Unmarshal([]byte(err.Detail), &detail)
	switch err.Code {
	case "AMOUNT_EXCEEDS_BALANCE":
		return Invalid("amount", "The customer only owes "+strconv.FormatInt(detail.Due, 10)+".")
	case "AMOUNT_EXCEEDS_PAID":
		return Invalid("amount", "Only "+strconv.FormatInt(detail.Refundable, 10)+" can be refunded.")
	case "STOCK_BELOW_ZERO":
		return Invalid("delta", "Only "+strconv.FormatInt(detail.OnHand, 10)+" on hand, so you can't remove more than that.")
	case "NOT_ENOUGH_STOCK":
		message := "Only " + strconv.FormatInt(detail.Available, 10) + " available there"
		if detail.Item != "" {
			message += " of " + detail.Item
		}
		return Conflict(message + ".")
	case "NOT_ENOUGH_SET_ASIDE":
		return Conflict("Only " + strconv.FormatInt(detail.Available, 10) + " set aside there.")
	}
	if e, ok := business[err.Code]; ok {
		return huma.NewError(e.status, e.message)
	}
	return err
}

func translatePostgres(err *pgconn.PgError) error {
	switch err.Code {
	case "23505": // unique_violation
		if e, ok := taken[err.ConstraintName]; ok {
			return huma.NewError(http.StatusConflict, e.message, &huma.ErrorDetail{Location: "body." + e.field, Message: e.message})
		}
		return Conflict("This conflicts with an existing record.")
	case "23503": // foreign_key_violation
		if message, ok := inUse[err.ConstraintName]; ok {
			return Conflict(message)
		}
		return Conflict("Something this refers to no longer exists, or is still in use.")
	case "23502": // not_null_violation
		return Invalid(camel(err.ColumnName), "This is required.")
	case "23514", "22003": // check_violation, numeric_value_out_of_range
		return huma.Error422UnprocessableEntity("Some values aren't allowed together. Check the form and try again.")
	}
	return err
}

// camel turns a column name into the JSON name of its field.
func camel(column string) string {
	words := strings.Split(column, "_")
	for i, word := range words[1:] {
		if word != "" {
			words[i+1] = strings.ToUpper(word[:1]) + word[1:]
		}
	}
	return strings.Join(words, "")
}
