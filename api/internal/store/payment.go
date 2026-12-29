package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

// ManualPayment là một lần thu tiền ngoài hệ thống: COD, chuyển khoản, tiền mặt.
type ManualPayment struct {
	OrderID int64
	Key     string // uuid tạo khi MỞ hộp thoại thu tiền; bấm lại với cùng khoá không ghi thêm tiền
	Amount  int64  // 0 = toàn bộ số còn nợ
	Gateway string // rỗng = theo cách khách đã chọn lúc đặt
	ActorID int64  // nhân viên bấm thu, 0 = không rõ
}

// MarkAsPaid ghi nhận tiền đã thu và trả về ID giao dịch. Chỉ gọi sau khi đã kiểm tra quyền của nhân viên.
// Lỗi nghiệp vụ là *OrderError; xem danh sách mã ở phía trên hàm mark_as_paid trong db/migrations/00003_shop_functions.sql.
func (s *Store) MarkAsPaid(ctx context.Context, p ManualPayment) (transactionID int64, err error) {
	return s.call(ctx, `SELECT mark_as_paid($1, nullif($2, '')::uuid, nullif($3::bigint, 0), nullif($4, ''), nullif($5::bigint, 0))`,
		p.OrderID, p.Key, p.Amount, p.Gateway, p.ActorID)
}

// MatchTransfer nhận một khoản ngân hàng báo về là tiền của đơn, trong giao dịch tx. Tiền đã về thật nên luôn được ghi, kể cả khi
// nhiều hơn số còn nợ hoặc đơn đã huỷ: phần dư là shop nợ khách. actorID là nhân viên đã chọn đơn, 0 = hệ thống tự nhận ra.
func (s *Store) MatchTransfer(ctx context.Context, tx pgx.Tx, transferID, orderID, actorID int64) error {
	if _, err := tx.Exec(ctx, `SELECT match_bank_transfer($1, $2, nullif($3::bigint, 0))`, transferID, orderID, actorID); err != nil {
		return businessError(err)
	}
	return s.tell(ctx, tx, orderID)
}
