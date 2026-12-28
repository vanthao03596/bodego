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
	"product_handle_key":               {"handle", "Đường dẫn này đã dùng cho sản phẩm khác."},
	"inventory_item_sku_key":           {"variants", "Một trong các SKU này đã dùng cho biến thể khác."},
	"collection_handle_key":            {"handle", "Đường dẫn này đã dùng cho bộ sưu tập khác."},
	"customer_email_ci":                {"email", "Email này đã thuộc về khách hàng khác."},
	"customer_phone_uq":                {"phone", "Số điện thoại này đã thuộc về khách hàng khác."},
	"customer_group_name_key":          {"name", "Đã có nhóm khác dùng tên này."},
	"discount_code_ci":                 {"codes", "Một trong các mã này đã dùng cho khuyến mãi khác."},
	"shipping_zone_name_key":           {"name", "Đã có khu vực khác dùng tên này."},
	"shipping_zone_region_pkey":        {"regions", "Một trong các nơi này đã thuộc khu vực khác."},
	"shipping_method_zone_id_name_key": {"methods", "Hai phương thức trong một khu vực không được trùng tên."},
	"channel_name_key":                 {"name", "Đã có kênh khác dùng tên này."},
	"price_list_price_pkey":            {"prices", "Một biến thể đang có hai giá cho cùng số lượng."},
	"product_image_pkey":               {"images", "Một ảnh được thêm hai lần."},
	"category_name_key":                {"name", "Đã có danh mục khác dùng tên này."},
	"spec_name_key":                    {"name", "Đã có thông số khác dùng tên này."},
	"spec_value_name_key":              {"values", "Hai giá trị trùng tên."},
	"category_spec_pkey":               {"groups", "Một thông số được thêm hai lần."},
	"product_spec_one_key":             {"specs", "Một thông số được điền hai lần."},
	"product_spec_value_key":           {"specs", "Một thông số được điền hai lần."},
	"color_name_key":                   {"name", "Đã có màu khác dùng tên này."},
	"saved_view_name_key":              {"name", "Bạn đã có tab khác dùng tên này."},
	"staff_role_name_key":              {"name", "Đã có vai trò khác dùng tên này."},
	"supplier_name_key":                {"name", "Đã có nhà cung cấp khác dùng tên này."},
	"users_email_key":                  {"email", "Email này đã có quyền truy cập."},
}

// inUse explains the foreign keys that stop a delete.
var inUse = map[string]string{
	"discount_redemption_discount_id_fkey":  "Khuyến mãi này đã dùng trong đơn hàng nên không xóa được. Hãy kết thúc nó.",
	"discount_customer_group_group_id_fkey": "Có khuyến mãi chỉ dành cho nhóm này. Hãy sửa khuyến mãi đó trước.",
	"stock_level_location_id_fkey":          "Địa điểm này đã có dữ liệu tồn kho nên không xóa được.",
	"orders_channel_id_fkey":                "Đã có đơn hàng hoặc giỏ hàng từ kênh này nên không xóa được.",
	"cart_channel_id_fkey":                  "Đã có đơn hàng hoặc giỏ hàng từ kênh này nên không xóa được.",
	"product_image_image_id_fkey":           "Một trong các ảnh không còn nữa. Hãy tải lên lại.",
	"product_variant_image_fkey":            "Ảnh của biến thể phải là một trong các ảnh của sản phẩm.",
	"fulfillment_order_location_id_fkey":    "Có đơn hàng giao từ địa điểm này nên không xóa được.",
	"cart_pickup_location_id_fkey":          "Có đơn hàng hoặc đơn nháp nhận tại địa điểm này nên không xóa được.",
	"stock_transfer_from_location_id_fkey":  "Đã có phiếu chuyển kho từ hoặc đến địa điểm này nên không xóa được.",
	"stock_transfer_to_location_id_fkey":    "Đã có phiếu chuyển kho từ hoặc đến địa điểm này nên không xóa được.",
	"purchase_order_to_location_id_fkey":    "Đã có đơn nhập hàng về địa điểm này nên không xóa được.",
	"purchase_order_supplier_id_fkey":       "Đã có đơn nhập từ nhà cung cấp này nên không xóa được. Hãy ngừng dùng thay vì xóa.",
	"stock_transfer_supplier_id_fkey":       "Đã có phiếu chuyển kho từ nhà cung cấp này nên không xóa được. Hãy ngừng dùng thay vì xóa.",
	"product_spec_spec_fkey":                "Có sản phẩm đang dùng thông số này nên không xóa được.",
	"product_spec_value_fkey":               "Có sản phẩm đang dùng giá trị này nên không bỏ được. Hãy đổi tên thay vì bỏ.",
	"category_spec_spec_id_fkey":            "Một thông số không còn nữa. Tải lại trang rồi thử lại.",
	"exchange_line_location_id_fkey":        "Có hàng đổi giao từ địa điểm này nên không xóa được.",
	"product_category_id_fkey":              "Danh mục này không còn nữa.",
	"users_role_id_fkey":                    "Vai trò này không còn nữa, hoặc vẫn có nhân viên giữ nó.",
}

type explanation struct {
	status  int
	message string
}

// business explains the codes that the SQL functions raise.
var business = map[string]explanation{
	"ORDER_NOT_FOUND":             {404, "Đơn hàng này không tồn tại."},
	"FULFILLMENT_ORDER_NOT_FOUND": {404, "Lần giao hàng này không tồn tại."},
	"RETURN_NOT_FOUND":            {404, "Phiếu trả hàng này không tồn tại."},
	"ORDER_CANCELLED":             {409, "Đơn hàng này đã bị hủy."},
	"ORDER_ALREADY_FULFILLED":     {409, "Đơn hàng đã giao một phần nên không hủy được. Hãy bớt các sản phẩm chưa giao."},
	"ORDER_NOT_SHIPPED":           {409, "Đơn này còn hàng chưa giao nên chưa lưu trữ được. Hãy giao hoặc bớt các sản phẩm đó trước."},
	"NOTHING_DUE":                 {409, "Đơn hàng này không còn khoản nào phải thu."},
	"NOTHING_LEFT":                {409, "Không còn gì để giao."},
	"NOTHING_TO_REFUND":           {409, "Cửa hàng không nợ khách khoản nào. Nếu vẫn muốn hoàn tiền, hãy nhập số tiền."},
	"PARCEL_CAME_BACK":            {409, "Hàng của kiện này đã về cửa hàng nên không đổi được trạng thái."},
	"RETURN_NOT_REQUESTED":        {409, "Phiếu trả hàng này đã được duyệt, từ chối hoặc đóng."},
	"TRANSFER_NOT_FOUND":          {404, "Phiếu chuyển kho này không tồn tại."},
	"TRANSFER_NOT_OPEN":           {409, "Phiếu chuyển kho này đã đóng."},
	"TRANSFER_NOT_DRAFT":          {409, "Hàng của phiếu này đã lên đường nên không sửa hay xóa được nữa."},
	"TRANSFER_IS_DRAFT":           {409, "Phiếu này còn là bản nháp, chưa có hàng nào đang về."},
	"PURCHASE_ORDER_NOT_FOUND":    {404, "Đơn nhập này không tồn tại."},
	"CUSTOMER_BLOCKED":            {409, "Khách hàng này đã bị chặn nên không đặt hàng được."},
	"RETURN_NOT_OPEN":             {409, "Phiếu trả hàng này đã đóng."},
	"EXCHANGE_SENT":               {409, "Hàng đổi của phiếu này đã chuyển sang chờ giao. Hãy sửa ở phần sản phẩm của đơn."},
	"REFUND_CHANGED":              {409, "Số tiền cần hoàn vừa thay đổi. Kiểm tra số mới rồi thử lại."},
	"EXCHANGE_DISCOUNT_TOO_BIG":   {422, "Tiền giảm lớn hơn giá của món đổi."},
	"IDEMPOTENCY_CONFLICT":        {409, "Yêu cầu này đã được gửi với giá trị khác. Đóng hộp thoại rồi thử lại."},
	"QUANTITY_INVALID":            {409, "Một trong các số lượng không còn hợp lệ. Có thể người khác vừa sửa đơn này; hãy tải lại và kiểm tra."},
	"AMOUNT_INVALID":              {422, "Nhập số tiền lớn hơn 0."},
	"LOCATION_REQUIRED":           {422, "Chọn nơi nhập lại hàng."},
	"ITEM_NOT_TRACKED":            {409, "Sản phẩm này không theo dõi tồn kho."},
	"CART_NOT_FOUND":              {404, "Đơn nháp này không tồn tại."},
	"CART_EXPIRED":                {409, "Đơn nháp này đã hết hạn."},
	"CART_CHANGED":                {409, "Sản phẩm trong đơn đã thay đổi. Kiểm tra lại đơn rồi thử lại."},
	"CONTACT_REQUIRED":            {422, "Nhập email hoặc số điện thoại."},
	"ADDRESS_REQUIRED":            {422, "Nhập địa chỉ giao hàng, có số nhà, tên đường và tỉnh, thành phố."},
	"SHIPPING_REQUIRED":           {422, "Chọn phương thức vận chuyển."},
	"ITEM_UNAVAILABLE":            {409, "Một sản phẩm chưa mở bán, hoặc chưa bán trên kênh này."},
	"PRICE_CHANGED":               {409, "Giá đã thay đổi. Kiểm tra tổng tiền mới rồi thử lại."},
	"SHIPPING_CHANGED":            {409, "Phí vận chuyển đã thay đổi. Kiểm tra tổng tiền mới rồi thử lại."},
	"DISCOUNT_UNAVAILABLE":        {409, "Một khuyến mãi không còn dùng được."},
	"OUT_OF_STOCK":                {409, "Không có địa điểm nào đủ hàng cho đơn này."},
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
		return huma.Error404NotFound("Không tìm thấy.")
	case errors.Is(err, store.ErrCartNotFound):
		return huma.Error404NotFound(business["CART_NOT_FOUND"].message)
	case errors.Is(err, store.ErrCartExpired), errors.Is(err, store.ErrCartCompleted):
		return Conflict("Đơn nháp này đã được đặt hoặc đã hết hạn.")
	case errors.Is(err, store.ErrCartEmpty):
		return Invalid("lines", "Thêm ít nhất một sản phẩm.")
	case errors.Is(err, store.ErrTotalChanged):
		return Conflict("Tổng tiền đã thay đổi. Kiểm tra tổng tiền mới rồi thử lại.")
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
		return Invalid("amount", "Khách chỉ còn nợ "+grouped(detail.Due)+".")
	case "AMOUNT_EXCEEDS_PAID":
		return Invalid("amount", "Chỉ hoàn được tối đa "+grouped(detail.Refundable)+".")
	case "STOCK_BELOW_ZERO":
		return Invalid("delta", "Tồn thực tế chỉ có "+grouped(detail.OnHand)+" nên không bớt nhiều hơn được.")
	case "STOCK_CHANGED":
		return Conflict("Tồn vừa đổi thành " + grouped(detail.OnHand) + ". Kiểm lại rồi nhập số mới.")
	case "NOT_ENOUGH_STOCK":
		message := "Ở đó chỉ còn " + grouped(detail.Available)
		if detail.Item != "" {
			message += " " + detail.Item
		}
		return Conflict(message + ".")
	case "OUT_OF_STOCK":
		if detail.Item != "" {
			return Conflict("Không có địa điểm nào đủ hàng: " + detail.Item + ".")
		}
	case "NOT_ENOUGH_SET_ASIDE":
		return Conflict("Ở đó chỉ đang giữ lại " + grouped(detail.Available) + ".")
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
		return Conflict("Dữ liệu này trùng với dữ liệu đã có.")
	case "23503": // foreign_key_violation
		if message, ok := inUse[err.ConstraintName]; ok {
			return Conflict(message)
		}
		return Conflict("Dữ liệu liên quan không còn tồn tại hoặc vẫn đang được dùng.")
	case "23502": // not_null_violation
		return Invalid(camel(err.ColumnName), "Không được để trống.")
	case "23514", "22003": // check_violation, numeric_value_out_of_range
		return huma.Error422UnprocessableEntity("Một số giá trị không dùng cùng nhau được. Kiểm tra lại rồi thử lại.")
	}
	return err
}

// grouped writes a number as Vietnamese does: 1.377.040.
func grouped(n int64) string {
	text := strconv.FormatInt(n, 10)
	for i := len(text) - 3; i > 0 && text[i-1] != '-'; i -= 3 {
		text = text[:i] + "." + text[i:]
	}
	return text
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
