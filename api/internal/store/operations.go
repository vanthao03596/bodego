package store

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strconv"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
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

// SetDelivery ghi kiện hàng ra sao sau khi gửi: in_transit, delivered hoặc refused. Khách không nhận thì tự mở phiếu trả cho cả kiện.
func (s *Store) SetDelivery(ctx context.Context, fulfillmentID int64, status string, actorID int64) error {
	return s.do(ctx, `SELECT set_delivery($1, $2, nullif($3::bigint, 0))`, fulfillmentID, status, actorID)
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

// RequestReturn giống CreateReturn, nhưng phiếu phải được duyệt (AnswerReturn) rồi mới nhận hàng được.
func (s *Store) RequestReturn(ctx context.Context, key string, orderID int64, items []ReturnItem, shippingFee, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT create_return($1, nullif($2, '')::uuid, $3::jsonb, $4, nullif($5::bigint, 0), true)`, orderID, key, list(items), shippingFee, actorID)
}

// AnswerReturn duyệt hoặc từ chối phiếu trả mà khách xin. reason chỉ dùng khi từ chối.
func (s *Store) AnswerReturn(ctx context.Context, returnID int64, approve bool, reason string, actorID int64) error {
	return s.do(ctx, `SELECT answer_return($1, $2, nullif($3, ''), nullif($4::bigint, 0))`, returnID, approve, reason, actorID)
}

// AddItem thêm món vào đơn đã đặt, theo giá hiện tại và không giảm giá. Trả về order_line.id.
func (s *Store) AddItem(ctx context.Context, key string, orderID, variantID, quantity, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT add_order_item($1, nullif($2, '')::uuid, $3, $4::integer, (SELECT rate_bps FROM tax_setting), nullif($5::bigint, 0))`,
		orderID, key, variantID, quantity, actorID)
}

type ReceivedItem struct {
	ReturnLineID int64 `json:"return_line_id"`
	Quantity     int64 `json:"quantity"`
	Restock      bool  `json:"restock"`
	LocationID   int64 `json:"location_id,omitempty"` // 0 = dùng kho chung của lần nhận
}

// ProcessReturn ghi nhận hàng khách gửi về, trả về refund.id. items rỗng = nhận hết và nhập vào locationID.
func (s *Store) ProcessReturn(ctx context.Context, key string, returnID, locationID int64, items []ReceivedItem, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT receive_return($1, nullif($2, '')::uuid, nullif($3::bigint, 0), $4::jsonb, nullif($5::bigint, 0))`, returnID, key, locationID, list(items), actorID)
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

// Count là số vừa đếm của một món. Was là số trang đang hiện: nếu tồn đã đổi từ lúc đó thì từ chối.
type Count struct {
	Key                           string
	InventoryItemID, Was, Counted int64
}

// CountStock đặt tồn thực tế bằng số vừa đếm. Mỗi món một giao dịch, nên món này bị từ chối thì món khác vẫn được ghi.
// Trả về lỗi của từng món, theo đúng thứ tự.
func (s *Store) CountStock(ctx context.Context, locationID int64, reason string, counts []Count, actorID int64) []error {
	text := func(n int64) []byte { return strconv.AppendInt(nil, n, 10) }
	args := make([][][]byte, len(counts))
	for i, c := range counts {
		args[i] = [][]byte{text(locationID), text(c.InventoryItemID), []byte(c.Key), text(c.Was), text(c.Counted), []byte(reason), text(actorID)}
	}
	return s.doEach(ctx, `SELECT set_config('synchronous_commit', 'off', true), count_stock($1, $2, nullif($3, '')::uuid, $4::integer, $5::integer, $6, nullif($7::bigint, 0))`, args)
}

// SetAside để riêng hàng (delta > 0) hoặc đưa trở lại bán (delta < 0), trả về số available mới.
func (s *Store) SetAside(ctx context.Context, key string, locationID, inventoryItemID, delta int64, reason string, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT set_aside_stock($1, $2, nullif($3, '')::uuid, $4::integer, $5, nullif($6::bigint, 0))`,
		locationID, inventoryItemID, key, delta, reason, actorID)
}

// Transfer là một chuyến hàng: từ kho khác, hoặc từ nhà cung cấp khi FromLocationID = 0.
type Transfer struct {
	FromLocationID, ToLocationID int64
	SupplierID                   int64 // 0 = không rõ. Chỉ có khi FromLocationID = 0.
	Reference                    string
	ExpectedOn                   string // 2006-01-02, rỗng = không rõ
	Items                        []TransferItem
	Draft                        bool // chưa gửi: kho chưa đổi gì
}

type TransferItem struct {
	InventoryItemID int64 `json:"inventory_item_id"`
	Quantity        int64 `json:"quantity"`
}

// CreateTransfer gửi hàng đi: kho gửi bị trừ ngay, kho nhận thấy hàng đang về. Trả về stock_transfer.id.
func (s *Store) CreateTransfer(ctx context.Context, key string, t Transfer, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT create_transfer(nullif($1, '')::uuid, nullif($2::bigint, 0), $3, $4, nullif($5, '')::date, $6::jsonb,
		nullif($7::bigint, 0), nullif($8::bigint, 0), $9)`,
		key, t.FromLocationID, t.ToLocationID, t.Reference, t.ExpectedOn, list(t.Items), actorID, t.SupplierID, t.Draft)
}

// ChangeTransfer ghi lại toàn bộ một phiếu nháp, và gửi hàng đi nếu t.Draft = false.
func (s *Store) ChangeTransfer(ctx context.Context, id int64, t Transfer, actorID int64) error {
	return s.do(ctx, `SELECT change_transfer($1, nullif($2::bigint, 0), $3, $4, nullif($5, '')::date, $6::jsonb, nullif($7::bigint, 0), nullif($8::bigint, 0), $9)`,
		id, t.FromLocationID, t.ToLocationID, t.Reference, t.ExpectedOn, list(t.Items), actorID, t.SupplierID, t.Draft)
}

// DeleteTransfer xoá phiếu nháp. Phiếu đã gửi thì ở lại vì sổ kho trỏ tới nó.
func (s *Store) DeleteTransfer(ctx context.Context, id int64) error {
	return s.do(ctx, `SELECT delete_transfer($1)`, id)
}

type ArrivedItem struct {
	LineID   int64  `json:"line_id"`
	Quantity int64  `json:"quantity"`
	Action   string `json:"action"` // accept: nhập kho. reject: hỏng hoặc sai, không vào kho nào. cancel: không về nữa.
	Note     string `json:"note,omitempty"`
}

// ReceiveTransfer nhập phần hàng đã về. Nhận nhiều đợt được; không còn gì phải chờ thì chuyến hàng tự đóng.
// allowExtra cho nhận nhiều hơn số trên phiếu, chỉ với hàng từ nhà cung cấp.
func (s *Store) ReceiveTransfer(ctx context.Context, key string, id int64, items []ArrivedItem, allowExtra bool, actorID int64) error {
	return s.do(ctx, `SELECT receive_transfer($1, nullif($2, '')::uuid, $3::jsonb, nullif($4::bigint, 0), $5)`, id, key, list(items), actorID, allowExtra)
}

// PlacePurchaseOrder đặt đơn nhập: đơn thôi là nháp, hàng của nó thành hàng đang về.
// Nhận tx vì đơn thường vừa được lưu trong cùng giao dịch.
func (s *Store) PlacePurchaseOrder(ctx context.Context, tx pgx.Tx, id, actorID int64) error {
	_, err := tx.Exec(ctx, `SELECT place_purchase_order($1, nullif($2::bigint, 0))`, id, actorID)
	return businessError(err)
}

// CancelTransfer: phần chưa về sẽ không về nữa, được trả lại kho gửi.
func (s *Store) CancelTransfer(ctx context.Context, id, actorID int64) error {
	return s.do(ctx, `SELECT cancel_transfer($1, nullif($2::bigint, 0))`, id, actorID)
}

func (s *Store) do(ctx context.Context, sql string, args ...any) error {
	_, err := s.DB.Exec(ctx, sql, args...)
	return businessError(err)
}

// doEach chạy sql một lần cho mỗi bộ tham số, lần lượt, mỗi lần một giao dịch như do. Các câu được gửi đi cùng lúc
// thay vì chờ câu trước trả lời, nên cả loạt chỉ tốn một lượt đi về tới Postgres. Trả về lỗi của từng lần.
//
// sql được tắt synchronous_commit để không chờ ghi đĩa sau từng câu: ở cuối có một lần ghi đĩa chung cho cả loạt,
// chưa tới đó thì chưa câu nào được báo là xong.
func (s *Store) doEach(ctx context.Context, sql string, args [][][]byte) []error {
	errs := make([]error, len(args))
	// Không biết những câu chưa có lỗi đã được ghi hay chưa.
	unknown := func(err error) []error {
		for i := range errs {
			errs[i] = cmp.Or(errs[i], err)
		}
		return errs
	}
	conn, err := s.DB.Acquire(ctx)
	if err != nil {
		return unknown(err)
	}
	defer conn.Release()
	p := conn.Conn().PgConn().StartPipeline(ctx)
	defer func() { _ = p.Close() }()
	for _, a := range args {
		p.SendQueryParams(sql, a, nil, nil, nil)
		p.SendPipelineSync() // Hết một giao dịch: lỗi trước chỗ này không chạm tới câu sau.
	}
	// Một giao dịch có ghi gì đó thì khi xong, mọi giao dịch trước nó cũng đã nằm trên đĩa.
	p.SendQueryParams(`SELECT pg_logical_emit_message(true, 'flush', '')`, nil, nil, nil, nil)
	if err := p.Sync(); err != nil {
		return unknown(err)
	}
	for i := range errs {
		if errs[i], err = nextSync(p); err != nil {
			return unknown(err)
		}
		errs[i] = businessError(errs[i])
	}
	failed, err := nextSync(p)
	return unknown(cmp.Or(err, failed))
}

// nextSync đọc hết kết quả của một giao dịch. failed là lỗi của riêng nó, err là mất kết nối.
func nextSync(p *pgconn.Pipeline) (failed, err error) {
	for {
		result, err := p.GetResults()
		var pg *pgconn.PgError
		switch _, done := result.(*pgconn.PipelineSync); {
		case done:
			return failed, nil
		case errors.As(err, &pg) && pg.SeverityUnlocalized == "ERROR":
			failed = err
		case err != nil:
			return nil, err
		case result == nil:
			return nil, io.ErrUnexpectedEOF
		}
	}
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
