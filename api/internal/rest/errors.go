package rest

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// taken explains the unique constraints that a request can run into.
var taken = map[string]struct {
	field   string
	message *text.Message
}{
	"product_handle_key":               {"handle", msg.ProductAddressTaken()},
	"inventory_item_sku_key":           {"variants", msg.SkuTaken()},
	"collection_handle_key":            {"handle", msg.CollectionAddressTaken()},
	"website_page_handle_key":          {"handle", msg.PageAddressTaken()},
	"website_page_policy_key":          {"policy", msg.ChangedBySomeoneElse()},
	"customer_email_ci":                {"email", msg.CustomerEmailTaken()},
	"customer_phone_uq":                {"phone", msg.CustomerPhoneTaken()},
	"customer_group_name_key":          {"name", msg.CustomerGroupNameTaken()},
	"discount_code_ci":                 {"codes", msg.DiscountCodeTaken()},
	"shipping_zone_name_key":           {"name", msg.ShippingZoneNameTaken()},
	"shipping_zone_region_pkey":        {"regions", msg.ShippingRegionTaken()},
	"shipping_method_zone_id_name_key": {"methods", msg.ShippingMethodNameTwice()},
	"channel_name_key":                 {"name", msg.ChannelNameTaken()},
	"price_list_price_pkey":            {"prices", msg.PriceTwiceForQuantity()},
	"product_image_pkey":               {"images", msg.ImageTwice()},
	"category_name_key":                {"name", msg.CategoryNameTaken()},
	"spec_name_key":                    {"name", msg.SpecNameTaken()},
	"spec_value_name_key":              {"values", msg.SpecValueTwice()},
	"category_spec_pkey":               {"groups", msg.SpecAddedTwice()},
	"product_spec_one_key":             {"specs", msg.SpecFilledInTwice()},
	"product_spec_value_key":           {"specs", msg.SpecFilledInTwice()},
	"color_name_key":                   {"name", msg.ColorNameTaken()},
	"saved_view_name_key":              {"name", msg.SavedViewNameTaken()},
	"staff_role_name_key":              {"name", msg.RoleNameTaken()},
	"supplier_name_key":                {"name", msg.SupplierNameTaken()},
	"users_email_key":                  {"email", msg.StaffEmailTaken()},
	"image_folder_name_key":            {"name", msg.FolderNameTaken()},
}

// inUse explains the foreign keys that stop a delete.
var inUse = map[string]*text.Message{
	"discount_redemption_discount_id_fkey":    msg.DiscountInUse(),
	"discount_customer_group_group_id_fkey":   msg.CustomerGroupInUse(),
	"stock_level_location_id_fkey":            msg.LocationHasStock(),
	"orders_channel_id_fkey":                  msg.ChannelInUse(),
	"cart_channel_id_fkey":                    msg.ChannelInUse(),
	"product_image_image_id_fkey":             msg.ImageIsGone(),
	"description_image_image_id_fkey":         msg.ImageIsGone(),
	"product_variant_image_fkey":              msg.VariantImageNotOfProduct(),
	"fulfillment_order_location_id_fkey":      msg.LocationShipsOrders(),
	"cart_pickup_location_id_fkey":            msg.LocationHasPickups(),
	"stock_transfer_from_location_id_fkey":    msg.LocationHasTransfers(),
	"stock_transfer_to_location_id_fkey":      msg.LocationHasTransfers(),
	"purchase_order_to_location_id_fkey":      msg.LocationHasPurchaseOrders(),
	"purchase_order_supplier_id_fkey":         msg.SupplierHasPurchaseOrders(),
	"stock_transfer_supplier_id_fkey":         msg.SupplierHasTransfers(),
	"product_spec_spec_fkey":                  msg.SpecInUse(),
	"product_spec_value_fkey":                 msg.SpecValueInUse(),
	"category_spec_spec_id_fkey":              msg.SpecIsGone(),
	"exchange_line_location_id_fkey":          msg.LocationShipsExchanges(),
	"product_category_id_fkey":                msg.CategoryIsGone(),
	"users_role_id_fkey":                      msg.RoleIsGoneOrInUse(),
	"website_setting_logo_image_id_fkey":      msg.ImageIsGone(),
	"website_banner_image_id_fkey":            msg.ImageIsGone(),
	"website_banner_phone_image_id_fkey":      msg.ImageIsGone(),
	"website_block_image_id_fkey":             msg.ImageIsGone(),
	"article_image_image_id_fkey":             msg.ImageIsGone(),
	"website_item_image_id_fkey":              msg.ImageIsGone(),
	"website_banner_category_id_fkey":         msg.ChosenIsGone(),
	"website_banner_collection_id_fkey":       msg.ChosenIsGone(),
	"website_banner_product_id_fkey":          msg.ChosenIsGone(),
	"website_block_collection_id_fkey":        msg.ChosenIsGone(),
	"website_block_link_category_id_fkey":     msg.ChosenIsGone(),
	"website_block_link_collection_id_fkey":   msg.ChosenIsGone(),
	"website_block_link_product_id_fkey":      msg.ChosenIsGone(),
	"website_block_link_page_id_fkey":         msg.ChosenIsGone(),
	"website_banner_page_id_fkey":             msg.ChosenIsGone(),
	"website_block_category_category_id_fkey": msg.CategoryIsGone(),
	"image_folder_id_fkey":                    msg.FolderIsGone(),
	"image_folder_parent_id_fkey":             msg.FolderIsGone(),
}

type explanation struct {
	status  int
	message *text.Message
}

// business explains the codes that the SQL functions raise.
var business = map[string]explanation{
	"ORDER_NOT_FOUND":             {404, msg.OrderNotFound()},
	"FULFILLMENT_ORDER_NOT_FOUND": {404, msg.ShipmentNotFound()},
	"RETURN_NOT_FOUND":            {404, msg.ReturnNotFound()},
	"LOCATION_NOT_FOUND":          {404, msg.LocationIsGone()},
	"SAME_LOCATION":               {422, msg.ChooseAnotherLocation()},
	"NOT_SHIPPED_TO_CUSTOMER":     {409, msg.OnlyShippedProductsMove()},
	"ORDER_CANCELLED":             {409, msg.OrderIsCancelled()},
	"ORDER_ALREADY_FULFILLED":     {409, msg.OrderPartlyShipped()},
	"ORDER_NOT_SHIPPED":           {409, msg.OrderNotShipped()},
	"NOTHING_DUE":                 {409, msg.NothingDue()},
	"NOTHING_LEFT":                {409, msg.NothingLeftToShip()},
	"NOTHING_TO_REFUND":           {409, msg.NothingToRefund()},
	"PARCEL_CAME_BACK":            {409, msg.ParcelCameBack()},
	"PARCEL_CANCELLED":            {409, msg.ParcelIsCancelled()},
	"PARCEL_ARRIVED":              {409, msg.ParcelArrived()},
	"PARCEL_HAS_RETURN":           {409, msg.ParcelHasReturn()},
	"PARCEL_HAS_WAYBILL":          {409, msg.ParcelHasWaybill()},
	"RETURN_NOT_REQUESTED":        {409, msg.ReturnAlreadyDecided()},
	"TRANSFER_NOT_FOUND":          {404, msg.TransferNotFound()},
	"TRANSFER_NOT_OPEN":           {409, msg.TransferIsClosed()},
	"TRANSFER_NOT_DRAFT":          {409, msg.TransferIsOnItsWay()},
	"TRANSFER_IS_DRAFT":           {409, msg.TransferIsDraft()},
	"PURCHASE_ORDER_NOT_FOUND":    {404, msg.PurchaseOrderNotFound()},
	"CUSTOMER_BLOCKED":            {409, msg.CustomerIsBlocked()},
	"RETURN_NOT_OPEN":             {409, msg.ReturnIsClosed()},
	"EXCHANGE_SENT":               {409, msg.ExchangeAlreadySent()},
	"REFUND_CHANGED":              {409, msg.RefundChanged()},
	"EXCHANGE_DISCOUNT_TOO_BIG":   {422, msg.ExchangeDiscountTooBig()},
	"IDEMPOTENCY_CONFLICT":        {409, msg.AlreadySentWithOtherValues()},
	"QUANTITY_INVALID":            {409, msg.QuantityNoLongerValid()},
	"AMOUNT_INVALID":              {422, msg.EnterAmountAboveZero()},
	"LOCATION_REQUIRED":           {422, msg.ChooseRestockLocation()},
	"ITEM_NOT_TRACKED":            {409, msg.StockNotTracked()},
	"CART_NOT_FOUND":              {404, msg.DraftNotFound()},
	"CART_EXPIRED":                {409, msg.DraftExpired()},
	"CART_CHANGED":                {409, msg.DraftProductsChanged()},
	"CONTACT_REQUIRED":            {422, msg.EnterEmailOrPhone()},
	"ADDRESS_REQUIRED":            {422, msg.EnterFullShippingAddress()},
	"SHIPPING_REQUIRED":           {422, msg.ChooseShippingMethod()},
	"ITEM_UNAVAILABLE":            {409, msg.ProductNotForSale()},
	"PRICE_CHANGED":               {409, msg.PriceChanged()},
	"SHIPPING_CHANGED":            {409, msg.ShippingFeeChanged()},
	"DISCOUNT_UNAVAILABLE":        {409, msg.DiscountUnavailable()},
	"BANK_TRANSFER_NOT_FOUND":     {404, msg.NotFound()},
	"BANK_TRANSFER_MATCHED":       {409, msg.BankTransferHasOrder()},
	"OUT_OF_STOCK":                {409, msg.NoLocationHasEnough()},
}

// Translate turns database and business errors into HTTP errors. Anything it
// doesn't know becomes a logged 500 with a generic message.
func Translate(err error) error {
	var problem *Problem
	var order *store.OrderError
	var pg *pgconn.PgError
	switch {
	case errors.As(err, &problem):
		return err
	case errors.Is(err, pgx.ErrNoRows):
		return Refuse(http.StatusNotFound, msg.NotFound())
	case errors.Is(err, store.ErrCartNotFound):
		return Refuse(http.StatusNotFound, business["CART_NOT_FOUND"].message)
	case errors.Is(err, store.ErrCartExpired), errors.Is(err, store.ErrCartCompleted):
		return Conflict(msg.DraftPlacedOrExpired())
	case errors.Is(err, store.ErrCartEmpty):
		return Invalid("lines", msg.AddAProduct())
	case errors.Is(err, store.ErrTotalChanged):
		return Conflict(msg.TotalChanged())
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
		OnHand    int64  `json:"on_hand"`
		Available int64  `json:"available"`
		Item      string `json:"item"`
	}
	_ = json.Unmarshal([]byte(err.Detail), &detail)
	detail.Available = max(detail.Available, 0) // Orders can wait for more than a location has.
	switch err.Code {
	case "STOCK_BELOW_ZERO":
		return Invalid("delta", msg.StockCantGoBelowZero(text.Count(detail.OnHand)))
	case "STOCK_CHANGED":
		return Conflict(msg.StockHasChanged(text.Count(detail.OnHand)))
	case "NOT_ENOUGH_STOCK":
		if detail.Item != "" {
			return Conflict(msg.LocationHasOnlyOf(text.Count(detail.Available), detail.Item))
		}
		return Conflict(msg.LocationHasOnly(text.Count(detail.Available)))
	case "OUT_OF_STOCK":
		if detail.Item != "" {
			return Conflict(msg.NoLocationHasEnoughOf(detail.Item))
		}
	case "NOT_ENOUGH_SET_ASIDE":
		return Conflict(msg.LocationHasOnlySetAside(text.Count(detail.Available)))
	}
	if e, ok := business[err.Code]; ok {
		return Refuse(e.status, e.message)
	}
	return err
}

func translatePostgres(err *pgconn.PgError) error {
	switch err.Code {
	case "23505": // unique_violation
		if e, ok := taken[err.ConstraintName]; ok {
			return NewProblem(http.StatusConflict, e.field, e.message)
		}
		return Conflict(msg.AlreadyExists())
	case "23503": // foreign_key_violation
		if message, ok := inUse[err.ConstraintName]; ok {
			return Conflict(message)
		}
		return Conflict(msg.LinkedDataIsGoneOrInUse())
	case "23502": // not_null_violation
		return Invalid(camel(err.ColumnName), msg.CantBeEmpty())
	case "23514", "22003": // check_violation, numeric_value_out_of_range
		return Refuse(http.StatusUnprocessableEntity, msg.ValuesDontFitTogether())
	case "22021", "22P05": // character_not_in_repertoire, untranslatable_character: Postgres keeps no NUL
		return Refuse(http.StatusUnprocessableEntity, msg.TextHasHiddenCharacter())
	}
	return err
}

// camel turns a column name into the JSON name of its field.
func camel(column string) string {
	words := strings.Split(column, "_")
	for i, word := range words[1:] {
		words[i+1] = strings.ToUpper(word[:1]) + word[1:]
	}
	return strings.Join(words, "")
}
