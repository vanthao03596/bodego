package store

import "context"

// ManualPayment là một lần thu tiền ngoài hệ thống: COD, chuyển khoản, tiền mặt.
type ManualPayment struct {
	OrderID int64
	Key     string // uuid tạo khi MỞ hộp thoại thu tiền; bấm lại với cùng khoá không ghi thêm tiền
	Amount  int64  // 0 = toàn bộ số còn nợ
	Gateway string // rỗng = theo cách khách đã chọn lúc đặt
	ActorID int64  // nhân viên bấm thu, 0 = không rõ
}

// MarkAsPaid ghi nhận tiền đã thu và trả về ID giao dịch. Chỉ gọi sau khi đã kiểm tra quyền của nhân viên.
// Lỗi nghiệp vụ là *OrderError; xem danh sách mã ở đầu sql/mark_as_paid.sql.
func (s *Store) MarkAsPaid(ctx context.Context, p ManualPayment) (transactionID int64, err error) {
	if p.Amount < 0 { // số 0 nghĩa là "thu hết", nên số âm phải chặn ở đây cho rõ
		return 0, &OrderError{Code: "AMOUNT_INVALID"}
	}
	return s.call(ctx, `SELECT mark_as_paid($1, nullif($2, '')::uuid, nullif($3::bigint, 0), nullif($4, ''), nullif($5::bigint, 0))`,
		p.OrderID, p.Key, p.Amount, p.Gateway, p.ActorID)
}
