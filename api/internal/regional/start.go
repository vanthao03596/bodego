package regional

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// noProducts is whether nothing depends on these names yet, as SQL: a color belongs to the products that have
// an option value with its name.
const noProducts = `NOT EXISTS (SELECT 1 FROM product)`

// started is what the migrations put into every new shop, in Vietnamese.
var started = []struct {
	table, column, where string
	words                []string
}{
	{"staff_role", "name", "true", []string{"Quản trị viên", "Biên tập viên", "Người xem", "Bán hàng", "Kho", "Kế toán"}},
	{"staff_role", "description", "true", []string{
		"Làm được mọi việc, và là người duy nhất quản lý nhân viên.",
		"Quản lý cả cửa hàng, trừ nhân viên.",
		"Chỉ xem, không sửa được gì.",
		"Nhận đơn, thu tiền, giao hàng và chăm sóc khách. Không hoàn tiền, không hủy đơn.",
		"Giao hàng, nhận hàng trả, kiểm kho và chuyển kho.",
		"Đối soát tiền: thu, hoàn tiền và xem doanh thu.",
	}},
	{"color", "name", noProducts, []string{
		"Đen", "Trắng", "Xám", "Ghi", "Bạc", "Kem", "Be", "Nâu", "Đỏ", "Đỏ đô", "Hồng", "Cam", "Vàng", "Xanh lá", "Xanh rêu", "Rêu",
		"Xanh dương", "Xanh da trời", "Xanh đậm", "Xanh navy", "Tím",
	}},
	{"spec", "name", noProducts, []string{
		"Chất liệu", "Kiểu dáng", "Kiểu cổ", "Kiểu tay", "Kiểu cạp", "Độ dài", "Thành phần", "Hướng dẫn sử dụng và bảo quản",
		"Cảnh báo", "Xuất xứ", "Đơn vị chịu trách nhiệm", "Năm sản xuất",
	}},
	{"spec_value", "name", noProducts, []string{
		"Kaki", "Len", "Lụa", "Nỉ", "Da",
		"Ôm", "Vừa", "Suông", "Rộng",
		"Cổ tròn", "Cổ tim", "Cổ bẻ", "Cổ sơ mi", "Cổ trụ", "Cổ lọ", "Có mũ",
		"Sát nách", "Ngắn tay", "Tay lỡ", "Dài tay",
		"Cạp thấp", "Cạp vừa", "Cạp cao", "Cạp chun",
		"Trên gối", "Ngang gối", "Qua gối", "Dài tới mắt cá",
		"Việt Nam", "Trung Quốc", "Hàn Quốc", "Thái Lan",
	}},
}

// startIn puts what a new shop starts with into its language, except for what the shop has changed.
func startIn(ctx context.Context, tx pgx.Tx, to text.Language) error {
	var from text.Language
	if err := tx.QueryRow(ctx, `SELECT language FROM regional_setting`).Scan(&from); err != nil || from == to {
		return err
	}
	for _, s := range started {
		var old, own []string
		for _, words := range s.words {
			old, own = append(old, from.Say(words)), append(own, to.Say(words))
		}
		if _, err := tx.Exec(ctx, fmt.Sprintf(`UPDATE %[1]s t SET %[2]s = w.own FROM unnest($1::text[], $2::text[]) w (old, own)
			WHERE t.%[2]s = w.old AND %[3]s AND NOT EXISTS (SELECT 1 FROM %[1]s o WHERE o.id <> t.id AND color_key(o.%[2]s) = color_key(w.own))`,
			s.table, s.column, s.where), old, own); err != nil {
			return err
		}
	}
	return nil
}
