package store

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strconv"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Các thao tác trên đơn đã đặt. Luật nằm trong các hàm SQL ở db/migrations; ở đây chỉ chuyển tham số.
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
	// Also ghi thêm về kiện vừa tạo trong chính giao dịch này, ví dụ vận đơn của bên vận chuyển. nil = không có gì thêm.
	Also func(ctx context.Context, tx pgx.Tx, fulfillmentID int64) error
}

// Fulfill ghi nhận một kiện đã giao cho bên vận chuyển, trả về fulfillment.id.
func (s *Store) Fulfill(ctx context.Context, key string, p Shipment, actorID int64) (id int64, err error) {
	err = pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		var orderID int64
		if err := tx.QueryRow(ctx, `SELECT fulfill_order($1, nullif($2, '')::uuid, $3::jsonb, nullif($4, ''), nullif($5, ''), nullif($6::bigint, 0)),
			(SELECT order_id FROM fulfillment_order WHERE id = $1)`,
			p.FulfillmentOrderID, key, list(p.Items), p.Carrier, p.TrackingNumber, actorID).Scan(&id, &orderID); err != nil {
			return err
		}
		if p.Also != nil {
			if err := p.Also(ctx, tx, id); err != nil {
				return err
			}
		}
		return s.tell(ctx, tx, orderID)
	})
	return id, businessError(err)
}

// SetDelivery ghi kiện hàng ra sao sau khi gửi: in_transit, delivered hoặc refused (cancelled thì xem CancelFulfillment). Khách không nhận thì tự mở phiếu trả cho cả kiện.
func (s *Store) SetDelivery(ctx context.Context, fulfillmentID int64, status string, actorID int64) error {
	return s.do(ctx, `SELECT set_delivery($1, $2, nullif($3::bigint, 0))`, fulfillmentID, status, actorID)
}

// CancelFulfillment hủy giao một kiện còn ở cửa hàng: món của nó về lại phần chưa giao và vẫn được giữ cho đơn. Kiện có
// vận đơn thì bên vận chuyển phải hủy trước (PARCEL_HAS_WAYBILL). Gọi lần hai không làm gì thêm.
func (s *Store) CancelFulfillment(ctx context.Context, fulfillmentID, actorID int64) error {
	return s.do(ctx, `SELECT cancel_fulfillment($1, nullif($2::bigint, 0))`, fulfillmentID, actorID)
}

// Move đổi kho giao cho những món chưa giao của một kho. Items rỗng = tất cả món còn lại của kho đó.
type Move struct {
	FulfillmentOrderID int64
	LocationID         int64 // kho mới
	Items              []Item
	// Transfer: kho mới thiếu bao nhiêu thì lập luôn phiếu chuyển kho bấy nhiêu từ kho cũ. Mặc định (false) thì từ chối.
	Transfer bool
}

// MoveItems đổi kho giao: kho cũ bán lại được số đang giữ, kho mới giữ thay.
func (s *Store) MoveItems(ctx context.Context, key string, orderID int64, m Move, actorID int64) error {
	return s.do(ctx, `SELECT move_items($1, nullif($2, '')::uuid, $3, $4, $5::jsonb, $6, nullif($7::bigint, 0))`,
		orderID, key, m.FulfillmentOrderID, m.LocationID, list(m.Items), m.Transfer, actorID)
}

// RemoveItems bỏ món chưa giao khỏi đơn, trả về refund.id. restock = false khi hàng hỏng hoặc mất.
func (s *Store) RemoveItems(ctx context.Context, key string, orderID int64, items []Item, restock bool, reason string, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT remove_items($1, nullif($2, '')::uuid, $3::jsonb, $4, nullif($5, ''), nullif($6::bigint, 0))`,
		orderID, key, list(items), restock, reason, actorID)
}

// Cancel huỷ đơn chưa giao món nào. Đã thu tiền thì gọi RefundPayment để trả. Gọi lần hai không làm gì thêm.
func (s *Store) Cancel(ctx context.Context, orderID int64, reason string, restock bool, actorID int64) error {
	return businessError(pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		return s.cancel(ctx, tx, orderID, reason, restock, actorID)
	}))
}

// CancelUnpaid cancels an order that wasn't paid in time, and puts its products back in stock. It runs in tx, because
// the order has to be looked at under a lock first.
func (s *Store) CancelUnpaid(ctx context.Context, tx pgx.Tx, orderID int64) error {
	return businessError(s.cancel(ctx, tx, orderID, "unpaid", true, 0))
}

func (s *Store) cancel(ctx context.Context, tx pgx.Tx, orderID int64, reason string, restock bool, actorID int64) error {
	if _, err := tx.Exec(ctx, `SELECT cancel_order($1, coalesce(nullif($2, ''), 'other'), $3, nullif($4::bigint, 0))`, orderID, reason, restock, actorID); err != nil {
		return err
	}
	return s.tell(ctx, tx, orderID)
}

type ReturnItem struct {
	FulfillmentID          int64  `json:"fulfillment_id"`
	FulfillmentOrderLineID int64  `json:"fulfillment_order_line_id"`
	Quantity               int64  `json:"quantity"`
	Reason                 string `json:"reason"` // too_small, changed_mind, not_as_described, wrong_item...
	Note                   string `json:"note,omitempty"`
	RestockingFee          int64  `json:"restocking_fee,omitempty"`
}

// NewReturn là một phiếu trả sắp tạo.
type NewReturn struct {
	OrderID     int64
	Items       []ReturnItem
	Exchange    []ExchangeItem // khách lấy món khác thay vì tiền
	ShippingFee int64
	Requested   bool // khách mới xin: phải được duyệt (AnswerReturn) rồi mới nhận hàng được
	Online      bool // khách tự gửi trên website, nên xem được kết quả ở đó
}

// ExchangeItem là một món khách lấy khi đổi hàng. Cùng sản phẩm với món trả lại thì giữ giá khách đã trả
// (cộng trừ chênh lệch giá hôm nay giữa hai loại), còn lại theo giá hôm nay.
type ExchangeItem struct {
	VariantID int64 `json:"variant_id"`
	Quantity  int64 `json:"quantity"`
	Discount  int64 `json:"discount"` // nhân viên giảm thêm, cho cả dòng
}

// CreateReturn tạo phiếu trả, trả về order_return.id. Chưa đổi tiền; hàng đổi được giữ ngay, trừ khi khách mới xin.
func (s *Store) CreateReturn(ctx context.Context, key string, r NewReturn, actorID int64) (id int64, err error) {
	err = pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, createReturn, r.args(key, actorID)...).Scan(&id); err != nil || !r.Online {
			return err
		}
		_, err := tx.Exec(ctx, `UPDATE order_return SET online = true WHERE id = $1`, id)
		return err
	})
	return id, businessError(err)
}

const createReturn = `SELECT create_return($1, nullif($2, '')::uuid, $3::jsonb, $4, nullif($5::bigint, 0), $6, $7::jsonb)`

func (r NewReturn) args(key string, actorID int64) []any {
	return []any{r.OrderID, key, list(r.Items), r.ShippingFee, actorID, r.Requested, list(r.Exchange)}
}

// ChangeExchange thay toàn bộ hàng đổi của phiếu chưa xong. Rỗng = khách chỉ lấy lại tiền.
func (s *Store) ChangeExchange(ctx context.Context, returnID int64, items []ExchangeItem, actorID int64) error {
	return s.do(ctx, `SELECT change_exchange($1, $2::jsonb, nullif($3::bigint, 0))`, returnID, list(items), actorID)
}

// SendExchange đưa hàng đổi vào đơn để giao, khi hàng trả chưa về. Về đủ thì ProcessReturn tự làm việc này.
func (s *Store) SendExchange(ctx context.Context, returnID, actorID int64) error {
	return s.do(ctx, `SELECT send_exchange($1, nullif($2::bigint, 0))`, returnID, actorID)
}

// ApproveReturn duyệt phiếu trả mà khách xin: khách gửi hàng về được, và hàng đổi được giữ.
// shippingFee thay phí gửi trả mà khách chịu; nil = giữ nguyên.
func (s *Store) ApproveReturn(ctx context.Context, returnID int64, shippingFee *int64, actorID int64) error {
	return businessError(pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		// Khóa đơn trước, như mọi thao tác khác.
		_, err := tx.Exec(ctx, `SELECT lock_order(order_id) FROM order_return WHERE id = $1`, returnID)
		if err == nil && shippingFee != nil {
			_, err = tx.Exec(ctx, `UPDATE order_return SET shipping_fee = $2 WHERE id = $1 AND status = 'requested'`, returnID, *shippingFee)
		}
		if err == nil {
			err = s.answer(ctx, tx, returnID, true, "", actorID)
		}
		return err
	}))
}

// DeclineReturn từ chối phiếu trả mà khách xin.
func (s *Store) DeclineReturn(ctx context.Context, returnID int64, reason string, actorID int64) error {
	return businessError(pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		return s.answer(ctx, tx, returnID, false, reason, actorID)
	}))
}

func (s *Store) answer(ctx context.Context, tx pgx.Tx, returnID int64, approve bool, reason string, actorID int64) error {
	var orderID int64
	if err := tx.QueryRow(ctx, `SELECT answer_return($1, $2, nullif($3, ''), nullif($4::bigint, 0)), (SELECT order_id FROM order_return WHERE id = $1)`,
		returnID, approve, reason, actorID).Scan(nil, &orderID); err != nil {
		return err
	}
	return s.tell(ctx, tx, orderID)
}

// AddItem thêm món vào đơn đã đặt, theo giá hiện tại và không giảm giá. Trả về order_line.id.
func (s *Store) AddItem(ctx context.Context, key string, orderID, variantID, quantity, actorID int64) (int64, error) {
	return s.call(ctx, `SELECT add_order_item($1, nullif($2, '')::uuid, $3, $4::integer, (SELECT tax_rate(product_id) FROM product_variant WHERE id = $3), nullif($5::bigint, 0))`,
		orderID, key, variantID, quantity, actorID)
}

type ReceivedItem struct {
	ReturnLineID int64 `json:"return_line_id"`
	Quantity     int64 `json:"quantity"`
	Restock      bool  `json:"restock"`
}

// Receipt là một lần nhận hàng khách gửi về.
type Receipt struct {
	ReturnID   int64
	LocationID int64
	Items      []ReceivedItem // rỗng = nhận hết và nhập vào LocationID
	// SendExchange đưa hàng đổi vào đơn ngay cả khi hàng trả chưa về đủ.
	SendExchange bool
	// Refund là tiền trả cho khách luôn trong lần này, phải đúng bằng số shop nợ khách sau khi nhận. 0 = chưa trả.
	Refund int64
}

// ProcessReturn ghi nhận hàng khách gửi về, trả về refund.id.
func (s *Store) ProcessReturn(ctx context.Context, key string, r Receipt, actorID int64) (id int64, err error) {
	err = pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, receiveReturn, r.args(key, actorID)...).Scan(&id); err != nil || r.Refund == 0 {
			return err
		}
		var orderID int64
		if err := tx.QueryRow(ctx, `SELECT order_id FROM refund WHERE id = $1`, id).Scan(&orderID); err != nil {
			return err
		}
		if err := s.payBack(ctx, tx, orderID, false); err != nil {
			return err
		}
		return s.tell(ctx, tx, orderID)
	})
	return id, businessError(err)
}

const receiveReturn = `SELECT receive_return($1, nullif($2, '')::uuid, nullif($3::bigint, 0), $4::jsonb, nullif($5::bigint, 0), $6, $7)`

func (r Receipt) args(key string, actorID int64) []any {
	return []any{r.ReturnID, key, r.LocationID, list(r.Items), actorID, r.SendExchange, r.Refund}
}

// Settlement là tiền nong của một lần nhận hàng trả.
type Settlement struct {
	Returned  int64 // hàng khách trả đáng giá bao nhiêu
	Fees      int64 // phí trừ lại
	Exchanged int64 // hàng đổi đáng giá bao nhiêu
	Expected  int64 // phần còn chờ về, đã trừ vào nợ của khách
	Balance   int64 // sau cùng: > 0 shop nợ khách, < 0 khách còn phải trả
}

// PreviewReturn cho biết tiền nong nếu tạo phiếu này và nhận về đủ hàng.
func (s *Store) PreviewReturn(ctx context.Context, r NewReturn) (Settlement, error) {
	return s.rehearse(ctx, func(tx pgx.Tx) (refund int64, err error) {
		var id int64
		r.Requested = false
		if err := tx.QueryRow(ctx, createReturn, r.args(uuid.New().String(), 0)...).Scan(&id); err != nil {
			return 0, err
		}
		// Kho nào thì tiền cũng như nhau.
		err = tx.QueryRow(ctx, `SELECT receive_return($1, gen_random_uuid(), (SELECT min(id) FROM location), NULL)`, id).Scan(&refund)
		return refund, err
	})
}

// PreviewReceipt cho biết tiền nong nếu nhận hàng như thế này.
func (s *Store) PreviewReceipt(ctx context.Context, r Receipt) (Settlement, error) {
	return s.rehearse(ctx, func(tx pgx.Tx) (refund int64, err error) {
		r.Refund = 0
		err = tx.QueryRow(ctx, receiveReturn, r.args(uuid.New().String(), 0)...).Scan(&refund)
		return refund, err
	})
}

// rehearse làm thật rồi bỏ đi, nên số tiền báo trước không bao giờ khác số tiền sau đó. run trả về refund.id.
func (s *Store) rehearse(ctx context.Context, run func(tx pgx.Tx) (int64, error)) (Settlement, error) {
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return Settlement{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	refund, err := run(tx)
	if err != nil {
		return Settlement{}, businessError(err)
	}
	rows, _ := tx.Query(ctx, `
		SELECT x.returned::bigint, least(x.fees, x.returned)::bigint AS fees, x.exchanged::bigint, b.expected::bigint, b.balance::bigint
		FROM refund f JOIN order_return t ON t.id = f.return_id JOIN order_balance b ON b.order_id = f.order_id
		CROSS JOIN LATERAL (SELECT NOT EXISTS (SELECT 1 FROM refund WHERE return_id = t.id AND id < f.id) AS first) n
		CROSS JOIN LATERAL (
		  SELECT (SELECT sum(amount) FROM refund_line WHERE refund_id = f.id) AS returned,
		         (SELECT coalesce(sum(l.restocking_fee), 0) FROM return_line l WHERE l.return_id = t.id
		            AND (SELECT min(refund_id) FROM refund_line WHERE return_line_id = l.id) = f.id) + CASE WHEN n.first THEN t.shipping_fee ELSE 0 END AS fees,
		         -- Hàng đổi vào đơn trong lần này, hoặc trước khi có món nào về.
		         (SELECT coalesce(sum(e.unit_price * e.quantity - e.kept_discount - e.extra_discount + CASE WHEN o.tax_included THEN 0 ELSE e.tax END), 0)
		            FROM exchange_line e JOIN orders o ON o.id = t.order_id
		            WHERE e.return_id = t.id AND e.order_line_id IS NOT NULL AND (n.first OR t.exchange_sent_at = now())) AS exchanged) x
		WHERE f.id = $1`, refund)
	return pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[Settlement])
}

// CloseReturn đóng phiếu khi khách không gửi (hết) hàng về.
func (s *Store) CloseReturn(ctx context.Context, returnID, actorID int64) error {
	return s.do(ctx, `SELECT close_return($1, nullif($2::bigint, 0))`, returnID, actorID)
}

type Refund struct {
	OrderID int64
	Amount  int64 // 0 = đúng số shop đang nợ
	// KeepOwing: trả ít hơn số nợ thì vẫn nợ phần còn lại. Mặc định (false) coi như xong, như Shopify.
	KeepOwing bool
	// Outside: tiền thu qua cổng nhưng nhân viên đã trả bằng cách khác, như tiền mặt, nên cổng không trả nữa.
	Outside bool
	Reason  string
}

// RefundPayment trả tiền cho khách: qua cổng thanh toán nếu tiền đã thu qua đó, còn lại chỉ ghi nhận. Trả về refund.id.
func (s *Store) RefundPayment(ctx context.Context, key string, p Refund, actorID int64) (id int64, err error) {
	err = pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `SELECT refund_payment($1, nullif($2, '')::uuid, nullif($3::bigint, 0), $4, nullif($5, ''), nullif($6::bigint, 0))`,
			p.OrderID, key, p.Amount, !p.KeepOwing, p.Reason, actorID).Scan(&id); err != nil {
			return err
		}
		if err := s.payBack(ctx, tx, p.OrderID, p.Outside); err != nil {
			return err
		}
		return s.tell(ctx, tx, p.OrderID)
	})
	return id, businessError(err)
}

// RecordGatewayPayment ghi kết quả cổng thanh toán báo về, trả về payment_transaction.id.
// Chỉ gọi SAU KHI đã kiểm tra chữ ký của cổng. reference là mã giao dịch bên cổng; cổng gọi lại nhiều lần vẫn chỉ ghi một lần.
func (s *Store) RecordGatewayPayment(ctx context.Context, orderID int64, gateway, reference string, amount int64, success bool) (id int64, err error) {
	err = pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `SELECT record_gateway_payment($1, $2, nullif($3, ''), $4, $5)`, orderID, gateway, reference, amount, success).Scan(&id); err != nil {
			return err
		}
		return s.tell(ctx, tx, orderID)
	})
	return id, businessError(err)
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
// Nhận tx vì trước đó phải xem phiếu còn như lúc người gửi mở nó không.
func (s *Store) ChangeTransfer(ctx context.Context, tx pgx.Tx, id int64, t Transfer, actorID int64) error {
	_, err := tx.Exec(ctx, `SELECT change_transfer($1, nullif($2::bigint, 0), $3, $4, nullif($5, '')::date, $6::jsonb, nullif($7::bigint, 0), nullif($8::bigint, 0), $9)`,
		id, t.FromLocationID, t.ToLocationID, t.Reference, t.ExpectedOn, list(t.Items), actorID, t.SupplierID, t.Draft)
	return businessError(err)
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
