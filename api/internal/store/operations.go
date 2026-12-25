package store

import (
	"context"
	"encoding/json"
)

// Các thao tác trên đơn đã đặt. Luật nằm trong sql/order_operations.sql; ở đây chỉ chuyển tham số.
//
// key là uuid tạo khi MỞ hộp thoại, mỗi thao tác một khoá. Gọi lại với cùng khoá trả về kết quả cũ.
// actorID là nhân viên thực hiện, 0 = không rõ. Phải kiểm tra quyền trước khi gọi.
// Lỗi nghiệp vụ là *OrderError.

// Item chỉ một món chưa giao. Danh sách rỗng nghĩa là tất cả các món còn lại.
type Item struct {
	FulfillmentOrderLineID int64 `json:"fulfillment_order_line_id"`
	Quantity               int64 `json:"quantity"`
}

type Shipment struct {
	FulfillmentOrderID int64
	Items              []Item
	Carrier            string
	TrackingNumber     string
}

// Fulfill ghi nhận một kiện đã giao cho bên vận chuyển, trả về fulfillment.id.
func (s *Store) Fulfill(ctx context.Context, key string, p Shipment, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT fulfill_order($1, nullif($2, '')::uuid, $3::jsonb, nullif($4, ''), nullif($5, ''), nullif($6::bigint, 0))`,
		p.FulfillmentOrderID, key, list(p.Items), p.Carrier, p.TrackingNumber, actorID)
}

// RemoveItems bỏ món chưa giao khỏi đơn, trả về refund.id. restock = false khi hàng hỏng hoặc mất.
func (s *Store) RemoveItems(ctx context.Context, key string, orderID int64, items []Item, restock bool, reason string, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT remove_items($1, nullif($2, '')::uuid, $3::jsonb, $4, nullif($5, ''), nullif($6::bigint, 0))`,
		orderID, key, list(items), restock, reason, actorID)
}

// Cancel huỷ đơn chưa giao món nào. Đã thu tiền thì gọi RefundPayment để trả. Gọi lần hai không làm gì thêm.
func (s *Store) Cancel(ctx context.Context, orderID int64, reason string, restock bool, actorID int64) error {
	_, err := s.DB.Exec(ctx, `SELECT cancel_order($1, coalesce(nullif($2, ''), 'other'), $3, nullif($4::bigint, 0))`, orderID, reason, restock, actorID)
	return businessError(err)
}

type ReturnItem struct {
	FulfillmentID          int64  `json:"fulfillment_id"`
	FulfillmentOrderLineID int64  `json:"fulfillment_order_line_id"`
	Quantity               int64  `json:"quantity"`
	Reason                 string `json:"reason"` // too_small, changed_mind, not_as_described, wrong_item...
	Note                   string `json:"note,omitempty"`
	RestockingFee          int64  `json:"restocking_fee,omitempty"`
}

// CreateReturn tạo phiếu trả, trả về order_return.id. Chưa đổi tiền, chưa đổi kho.
func (s *Store) CreateReturn(ctx context.Context, key string, orderID int64, items []ReturnItem, shippingFee, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT create_return($1, nullif($2, '')::uuid, $3::jsonb, $4, nullif($5::bigint, 0))`, orderID, key, list(items), shippingFee, actorID)
}

type ReceivedItem struct {
	ReturnLineID int64 `json:"return_line_id"`
	Quantity     int64 `json:"quantity"`
	Restock      bool  `json:"restock"`
	LocationID   int64 `json:"location_id,omitempty"` // 0 = dùng kho chung của lần nhận
}

// ProcessReturn ghi nhận hàng khách gửi về, trả về refund.id. items rỗng = nhận hết và nhập vào locationID.
func (s *Store) ProcessReturn(ctx context.Context, key string, returnID, locationID int64, items []ReceivedItem, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT process_return($1, nullif($2, '')::uuid, nullif($3::bigint, 0), $4::jsonb, nullif($5::bigint, 0))`, returnID, key, locationID, list(items), actorID)
}

// CloseReturn đóng phiếu khi khách không gửi (hết) hàng về.
func (s *Store) CloseReturn(ctx context.Context, returnID, actorID int64) error {
	_, err := s.DB.Exec(ctx, `SELECT close_return($1, nullif($2::bigint, 0))`, returnID, actorID)
	return businessError(err)
}

type Refund struct {
	OrderID int64
	Amount  int64 // 0 = đúng số shop đang nợ
	// KeepOwing: trả ít hơn số nợ thì vẫn nợ phần còn lại. Mặc định (false) coi như xong, như Shopify.
	KeepOwing bool
	Reason    string
}

// RefundPayment ghi nhận tiền đã trả cho khách, trả về refund.id.
func (s *Store) RefundPayment(ctx context.Context, key string, p Refund, actorID int64) (int64, error) {
	if p.Amount < 0 {
		return 0, &OrderError{Code: "AMOUNT_INVALID"}
	}
	return s.call(ctx, `SELECT refund_payment($1, nullif($2, '')::uuid, nullif($3::bigint, 0), $4, nullif($5, ''), nullif($6::bigint, 0))`,
		p.OrderID, key, p.Amount, !p.KeepOwing, p.Reason, actorID)
}

// RecordGatewayPayment ghi kết quả cổng thanh toán báo về, trả về payment_transaction.id.
// Chỉ gọi SAU KHI đã kiểm tra chữ ký của cổng. reference là mã giao dịch bên cổng; cổng gọi lại nhiều lần vẫn chỉ ghi một lần.
func (s *Store) RecordGatewayPayment(ctx context.Context, orderID int64, gateway, reference string, amount int64, success bool) (int64, error) {
	return s.call(ctx, `SELECT record_gateway_payment($1, $2, nullif($3, ''), $4, $5)`, orderID, gateway, reference, amount, success)
}

// AdjustStock chỉnh tồn kho bằng tay, trả về số available mới.
func (s *Store) AdjustStock(ctx context.Context, key string, locationID, inventoryItemID, delta int64, reason string, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT adjust_stock($1, $2, nullif($3, '')::uuid, $4::integer, coalesce(nullif($5, ''), 'manual_adjustment'), nullif($6::bigint, 0))`,
		locationID, inventoryItemID, key, delta, reason, actorID)
}

func (s *Store) call(ctx context.Context, sql string, args ...any) (id int64, err error) {
	err = s.DB.QueryRow(ctx, sql, args...).Scan(&id)
	return id, businessError(err)
}

// list trả về nil (NULL trong SQL) cho danh sách rỗng, tức là "tất cả".
func list[T any](items []T) *string {
	if len(items) == 0 {
		return nil
	}
	b, _ := json.Marshal(items) // chỉ gồm số, chuỗi, bool nên không thể lỗi
	text := string(b)
	return &text
}
