package store

import (
	"context"
	"fmt"
	"math/rand/v2"
	"os"
	"slices"
	"strconv"
	"sync"
	"testing"
	"uuid"

	"github.com/jackc/pgx/v5"
)

// must dừng test nếu có lỗi.
func must[T any](t *testing.T) func(T, error) T {
	return func(v T, err error) T {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		return v
	}
}

func (s *Store) row(t *testing.T, sql string, args ...any) string {
	t.Helper()
	return get[string](t, s, sql, args...)
}

func (s *Store) statuses(t *testing.T, order int64) string {
	t.Helper()
	return s.row(t, `SELECT concat_ws(' ', financial_status, fulfillment_status, return_status, CASE WHEN cancelled_at IS NOT NULL THEN 'cancelled' END, CASE WHEN closed_at IS NOT NULL THEN 'closed' END) FROM orders WHERE id = $1`, order)
}

func (s *Store) stock(t *testing.T, location int64) string {
	t.Helper()
	return s.row(t, `SELECT concat_ws('/', available, committed, on_hand) FROM stock_level WHERE location_id = $1 AND inventory_item_id = 1`, location)
}

func (s *Store) lineOf(t *testing.T, order int64) int64 {
	t.Helper()
	return get[int64](t, s, `SELECT min(l.id) FROM fulfillment_order_line l JOIN fulfillment_order f ON f.id = l.fulfillment_order_id WHERE f.order_id = $1`, order)
}

func (s *Store) fulfillmentOrderOf(t *testing.T, order int64) int64 {
	t.Helper()
	return get[int64](t, s, `SELECT min(id) FROM fulfillment_order WHERE order_id = $1`, order)
}

// checkBooks là những điều phải luôn đúng, sau bất kỳ chuỗi thao tác nào.
func (s *Store) checkBooks(t *testing.T) {
	t.Helper()
	for name, sql := range map[string]string{
		"sổ kho cộng ra đúng số dư": `SELECT count(*) FROM stock_level l CROSS JOIN LATERAL (
				SELECT coalesce(sum(delta) FILTER (WHERE state = 'available'), 0) a, coalesce(sum(delta) FILTER (WHERE state = 'committed'), 0) c
				FROM stock_movement m WHERE m.location_id = l.location_id AND m.inventory_item_id = l.inventory_item_id) m
			WHERE l.available <> m.a OR l.committed <> m.c`,
		"committed = số còn phải giao + hàng đổi đang giữ": `SELECT count(*) FROM stock_level s
			LEFT JOIN (SELECT location_id, inventory_item_id, sum(n) AS n FROM (
			             SELECT f.location_id, o.inventory_item_id, l.remaining_quantity AS n FROM fulfillment_order_line l
			             JOIN fulfillment_order f ON f.id = l.fulfillment_order_id JOIN order_line o ON o.id = l.order_line_id
			             UNION ALL SELECT location_id, inventory_item_id, quantity FROM exchange_line WHERE order_line_id IS NULL) y GROUP BY 1, 2) x
			  ON x.location_id = s.location_id AND x.inventory_item_id = s.inventory_item_id
			WHERE s.committed <> coalesce(x.n, 0)`,
		"chỉ phiếu đang mở mới giữ hàng đổi": `SELECT count(*) FROM exchange_line e JOIN order_return t ON t.id = e.return_id
			WHERE (e.location_id IS NOT NULL) <> (t.status = 'open' OR t.exchange_sent_at IS NOT NULL) OR (e.order_line_id IS NOT NULL) <> (t.exchange_sent_at IS NOT NULL)`,
		"tổng đơn = cộng các dòng": `SELECT count(*) FROM orders o WHERE
			o.subtotal <> (SELECT coalesce(sum(unit_price * quantity), 0) FROM order_line WHERE order_id = o.id)
			OR o.discount_total <> (SELECT coalesce(sum(amount), 0) FROM discount_allocation WHERE order_id = o.id)`,
		"mỗi dòng đơn: đã giao + đã bỏ + còn lại = đã đặt": `SELECT count(*) FROM order_line o
			CROSS JOIN LATERAL (SELECT sum(l.quantity) AS quantity, sum(l.remaining_quantity) AS remaining,
			                           sum((SELECT coalesce(sum(quantity), 0) FROM fulfillment_line WHERE fulfillment_order_line_id = l.id)) AS shipped
			                    FROM fulfillment_order_line l WHERE l.order_line_id = o.id) l
			WHERE o.quantity <> l.quantity OR o.quantity <> l.remaining + l.shipped
			  + (SELECT coalesce(sum(quantity), 0) FROM refund_line WHERE order_line_id = o.id AND return_line_id IS NULL)`,
		"kho nào cũng có món để giao": `SELECT count(*) FROM fulfillment_order f LEFT JOIN fulfillment_order_line l ON l.fulfillment_order_id = f.id
			WHERE l.id IS NULL OR (f.status = 'closed' AND l.remaining_quantity > 0)`,
		"chỉ kiện đã hủy giao mới không có món nào": `SELECT count(*) FROM fulfillment f
			WHERE (f.delivery_status = 'cancelled') <> NOT EXISTS (SELECT 1 FROM fulfillment_line WHERE fulfillment_id = f.id)`,
		"không trả lại quá số đã giao":        `SELECT count(*) FROM returnable_line WHERE returnable < 0`,
		"không nhận về quá số ghi trên phiếu": `SELECT count(*) FROM return_line r WHERE r.quantity < (SELECT coalesce(sum(quantity), 0) FROM refund_line WHERE return_line_id = r.id)`,
		"không hoàn quá số đã thu":            `SELECT count(*) FROM order_balance WHERE refunded > paid OR current_total < 0`,
		"không hoàn quá từng lần thu": `SELECT count(*) FROM payment_transaction p WHERE kind = 'sale' AND amount <
			(SELECT coalesce(sum(amount), 0) FROM payment_transaction WHERE parent_id = p.id AND kind = 'refund')`,
		"trả đủ cả dòng thì hết tiền dòng đó": `SELECT count(*) FROM order_line o JOIN LATERAL (
				SELECT sum(quantity) q, sum(discount) d, sum(tax) t FROM refund_line WHERE order_line_id = o.id) r ON r.q = o.quantity
			WHERE r.d <> (SELECT coalesce(sum(amount), 0) FROM discount_allocation WHERE order_line_id = o.id)
			   OR r.t <> (SELECT coalesce(sum(amount), 0) FROM tax_line WHERE order_line_id = o.id)`,
		"doanh thu không thuế + thuế = tiền hàng khách phải trả": `SELECT count(*) FROM orders o
			CROSS JOIN LATERAL (SELECT sum(goods - discounts - returns) AS net FROM order_line_sales WHERE order_id = o.id) s
			CROSS JOIN LATERAL (SELECT coalesce(sum(t.amount), 0) - (SELECT coalesce(sum(r.tax), 0) FROM refund_line r JOIN order_line l ON l.id = r.order_line_id WHERE l.order_id = o.id) AS tax
			                    FROM tax_line t JOIN order_line l ON l.id = t.order_line_id WHERE l.order_id = o.id) t
			WHERE s.net + t.tax <> (SELECT sum(l.unit_price * l.quantity) FROM order_line l WHERE l.order_id = o.id)
			  - (SELECT coalesce(sum(a.amount), 0) FROM discount_allocation a WHERE a.order_id = o.id AND a.order_line_id IS NOT NULL)
			  - (SELECT coalesce(sum(r.subtotal - r.discount), 0) FROM refund_line r JOIN order_line l ON l.id = r.order_line_id WHERE l.order_id = o.id)
			  + CASE WHEN o.tax_included THEN 0 ELSE t.tax END`,
		"các phần của một dòng cộng lại đúng bằng dòng đó": `SELECT count(*) FROM order_line l JOIN orders o ON o.id = l.order_id
			WHERE (SELECT coalesce(sum(worth), 0) FROM parcel_lines(o.id) p WHERE p.order_line_id = l.id) <>
			  l.unit_price * l.quantity - (SELECT coalesce(sum(amount), 0) FROM discount_allocation WHERE order_line_id = l.id)
			  + CASE WHEN o.tax_included THEN 0 ELSE (SELECT coalesce(sum(amount), 0) FROM tax_line WHERE order_line_id = l.id) END
			  - (SELECT coalesce(sum(amount), 0) FROM refund_line WHERE order_line_id = l.id)`,
		"các kiện cộng lại không thu quá số khách còn nợ": `SELECT count(*) FROM order_balance b
			WHERE (SELECT sum(due) FROM order_parcels(b.order_id)) > greatest(0, -b.balance)`,
		"còn kiện chưa gửi, hoặc không có vận đơn, thì các kiện thu đủ số khách còn nợ, trừ kiện khách từ chối": `SELECT count(*) FROM order_balance b
			WHERE EXISTS (SELECT 1 FROM parcel_lines(b.order_id) l JOIN fulfillment_order f ON f.id = l.fulfillment_order_id WHERE l.quantity > 0 AND f.delivery_method <> 'none')
			AND (EXISTS (SELECT 1 FROM order_parcels(b.order_id) WHERE status = 'waiting')
			  OR NOT EXISTS (SELECT 1 FROM waybill w JOIN fulfillment f ON f.id = w.fulfillment_id WHERE f.order_id = b.order_id))
			AND NOT EXISTS (SELECT 1 FROM order_parcels(b.order_id) WHERE status = 'refused')
			AND (SELECT sum(due) FROM order_parcels(b.order_id)) <> greatest(0, -b.balance)`,
		"không kiện nào thu số âm": `SELECT count(*) FROM orders o JOIN LATERAL order_parcels(o.id) p ON p.due < 0`,
		"đơn huỷ: khách không còn nợ, không còn gì phải giao": `SELECT count(*) FROM orders o JOIN order_balance b ON b.order_id = o.id WHERE o.cancelled_at IS NOT NULL
			AND (b.balance < 0 OR EXISTS (SELECT 1 FROM fulfillment_order_line l JOIN fulfillment_order f ON f.id = l.fulfillment_order_id WHERE f.order_id = o.id AND l.remaining_quantity > 0))`,
	} {
		if n := get[int](t, s, sql); n != 0 {
			t.Errorf("%s: sai %d dòng", name, n)
		}
	}
}

// Làm lại đúng những gì đã làm trên store Shopify demo, rồi so kết quả.
func TestSameAsShopifyOperations(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	txs := func(order int64) string {
		return s.row(t, `SELECT string_agg(concat_ws(':', kind, status, amount, (SELECT kind || '-' || status FROM payment_transaction p WHERE p.id = t.parent_id)), ' ' ORDER BY id) FROM payment_transaction t WHERE order_id = $1`, order)
	}
	check := func(what, got, want string) {
		t.Helper()
		if got != want {
			t.Errorf("%s: %s, Shopify: %s", what, got, want)
		}
	}

	if err := s.Cancel(ctx, 3, "customer", true, 7); err != nil { // #1006, chưa thu
		t.Fatal(err)
	}
	check("#1006", s.statuses(t, 3), "voided not_required no_return cancelled closed")
	check("#1006 giao dịch", txs(3), "sale:pending:165000 void:success:0:sale-pending")
	check("kho sau khi huỷ #1006", s.stock(t, 2), "4/3/7")

	if err := s.Cancel(ctx, 2, "customer", true, 7); err != nil { // #1005, đã thu
		t.Fatal(err)
	}
	check("#1005 huỷ, chưa trả tiền", s.statuses(t, 2), "paid not_required no_return cancelled")
	check("kho sau khi huỷ #1005", s.stock(t, 2), "6/1/7")
	check("shop nợ khách", s.row(t, `SELECT balance::text FROM order_balance WHERE order_id = 2`), "297000")
	must[int64](t)(s.RefundPayment(ctx, key(1), Refund{OrderID: 2}, 7))
	check("#1005 đã trả tiền", s.statuses(t, 2), "refunded not_required no_return cancelled closed")
	check("#1005 giao dịch", txs(2), "sale:pending:297000 sale:success:297000:sale-pending refund:success:297000:sale-success")
	check("kho không cộng hai lần", s.stock(t, 2), "6/1/7")
	// Khác Shopify: ở đó mã của đơn đã huỷ coi như đã dùng.
	check("lượt dùng mã được trả lại", s.row(t, `SELECT count(*)::text FROM discount_redemption WHERE order_id IN (2, 3)`), "0")

	// Trả thiếu 100.000đ khi nợ 148.500đ: dựng lại trên một đơn 2 áo mới, giao 1, trả 1
	order := must[int64](t)(first(s.Checkout(ctx, s.cart(t, "x@example.com", 1, nil, [2]int64{1, 2}), 297000)))
	must[int64](t)(s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: key(2)}))
	line, fo := s.lineOf(t, order), s.fulfillmentOrderOf(t, order)
	ship := must[int64](t)(s.Fulfill(ctx, key(3), Shipment{FulfillmentOrderID: fo, Items: []Item{{line, 1}}}, 7))
	check("giao 1/2", s.statuses(t, order), "paid partially_fulfilled no_return")
	ret := must[int64](t)(s.CreateReturn(ctx, key(4), NewReturn{OrderID: order, Items: []ReturnItem{{FulfillmentID: ship, FulfillmentOrderLineID: line, Quantity: 1, Reason: "too_small"}}}, 7))
	check("có phiếu trả", s.statuses(t, order), "paid partially_fulfilled in_progress")
	before := s.stock(t, 1)
	must[int64](t)(s.ProcessReturn(ctx, key(5), Receipt{ReturnID: ret, LocationID: 1}, 7))
	check("nhận hàng trả", s.statuses(t, order), "paid partially_fulfilled returned")
	check("TPHCM trước và sau", before+" "+s.stock(t, 1), "11/0/11 12/0/12")
	check("nợ", s.row(t, `SELECT concat_ws(' ', current_total, balance) FROM order_balance WHERE order_id = $1`, order), "148500 148500")
	must[int64](t)(s.RefundPayment(ctx, key(6), Refund{OrderID: order, Amount: 100000}, 7))
	check("trả thiếu là xong", s.statuses(t, order)+" "+s.row(t, `SELECT balance::text FROM order_balance WHERE order_id = $1`, order), "partially_refunded partially_fulfilled returned 0")
	check("chênh lệch", s.row(t, `SELECT adjustment::text FROM refund WHERE order_id = $1 AND kind = 'payment'`, order), "-48500")
	s.checkBooks(t)
}

func first[A, B any](a A, _ B, err error) (A, error) { return a, err }

func TestShippingFeeOnCancel(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	order := must[int64](t)(first(s.Checkout(ctx, s.cart(t, "x@example.com", 2, nil, [2]int64{1, 1}), 195000)))
	must[int64](t)(s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: key(1)}))
	if err := s.Cancel(ctx, order, "customer", true, 0); err != nil {
		t.Fatal(err)
	}
	if got := s.row(t, `SELECT concat_ws(' ', b.current_total, b.balance, r.adjustment) FROM order_balance b JOIN refund r USING (order_id) WHERE order_id = $1`, order); got != "0 195000 30000" {
		t.Errorf("huỷ đơn phải trả cả phí ship: %s", got)
	}
	s.checkBooks(t)
}

func TestReturnInParts(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	order := must[int64](t)(first(s.Checkout(ctx, s.cart(t, "x@example.com", 1, nil, [2]int64{1, 3}), 445500)))
	must[int64](t)(s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: key(1)}))
	line := s.lineOf(t, order)
	ship := must[int64](t)(s.Fulfill(ctx, key(2), Shipment{FulfillmentOrderID: s.fulfillmentOrderOf(t, order)}, 0))
	item := func(n int64) []ReturnItem {
		return []ReturnItem{{FulfillmentID: ship, FulfillmentOrderLineID: line, Quantity: n, Reason: "changed_mind", RestockingFee: 10000}}
	}
	if _, err := s.CreateReturn(ctx, key(3), NewReturn{OrderID: order, Items: item(4)}, 0); code(err) != "QUANTITY_INVALID" {
		t.Errorf("trả quá số đã giao: %v", err)
	}
	ret := must[int64](t)(s.CreateReturn(ctx, key(3), NewReturn{OrderID: order, Items: item(3), ShippingFee: 20000}, 0))
	if _, err := s.CreateReturn(ctx, key(4), NewReturn{OrderID: order, Items: item(1)}, 0); code(err) != "QUANTITY_INVALID" {
		t.Errorf("món đã nằm trong phiếu khác: %v", err)
	}
	rl := get[int64](t, s, `SELECT id FROM return_line WHERE return_id = $1`, ret)
	if _, err := s.ProcessReturn(ctx, key(5), Receipt{ReturnID: ret}, 0); code(err) != "LOCATION_REQUIRED" {
		t.Errorf("thiếu kho: %v", err)
	}
	// Nhận 2 món: một món còn tốt, một món hỏng. Trừ phí 10.000 + 20.000 một lần.
	parts := []ReceivedItem{{ReturnLineID: rl, Quantity: 1, Restock: true}, {ReturnLineID: rl, Quantity: 1}}
	must[int64](t)(s.ProcessReturn(ctx, key(5), Receipt{ReturnID: ret, LocationID: 1, Items: parts}, 0))
	must[int64](t)(s.ProcessReturn(ctx, key(5), Receipt{ReturnID: ret, LocationID: 1, Items: parts}, 0)) // bấm lại
	if got := s.row(t, `SELECT concat_ws(' ', current_total, balance) FROM order_balance WHERE order_id = $1`, order); got != "178500 267000" {
		t.Errorf("sau đợt 1: %s", got)
	}
	if got := s.stock(t, 1); got != "12/0/12" {
		t.Errorf("kho nhận 1 món tốt: %s", got)
	}
	if _, err := s.RefundPayment(ctx, key(5), Refund{OrderID: order}, 0); code(err) != "IDEMPOTENCY_CONFLICT" {
		t.Errorf("dùng lại khoá của thao tác khác phải báo lỗi, không được lặng lẽ bỏ qua: %v", err)
	}
	// Khách giữ lại món cuối: đóng phiếu, món đó lại được phép trả sau này
	if err := s.CloseReturn(ctx, ret, 0); err != nil {
		t.Fatal(err)
	}
	if got := s.statuses(t, order) + " " + s.row(t, `SELECT returnable::text FROM returnable_line WHERE order_id = $1`, order); got != "paid fulfilled returned 1" {
		t.Errorf("đóng phiếu: %s", got)
	}
	if _, err := s.ProcessReturn(ctx, key(6), Receipt{ReturnID: ret, LocationID: 1}, 0); code(err) != "RETURN_NOT_OPEN" {
		t.Errorf("nhận vào phiếu đã đóng: %v", err)
	}
	second := must[int64](t)(s.CreateReturn(ctx, key(7), NewReturn{OrderID: order, Items: item(1)}, 0))
	if err := s.CloseReturn(ctx, second, 0); err != nil {
		t.Fatal(err)
	}
	if got := s.row(t, `SELECT string_agg(name || ':' || status, ' ' ORDER BY id) FROM order_return WHERE order_id = $1`, order); got != "#1007-R1:closed #1007-R2:cancelled" {
		t.Errorf("phiếu: %s", got)
	}
	s.checkBooks(t)
}

func TestRefundPayment(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	order := must[int64](t)(first(s.Checkout(ctx, s.cart(t, "x@example.com", 1, nil, [2]int64{1, 2}), 297000)))
	refund := func(n int, p Refund) error {
		p.OrderID = order
		_, err := s.RefundPayment(ctx, key(n), p, 0)
		return err
	}
	if err := refund(1, Refund{Amount: 1000}); code(err) != "AMOUNT_EXCEEDS_PAID" {
		t.Errorf("chưa thu đồng nào: %v", err)
	}
	must[int64](t)(s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: key(2), Amount: 200000}))
	must[int64](t)(s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: key(3), Gateway: "bank_deposit"}))
	if err := refund(4, Refund{}); code(err) != "NOTHING_TO_REFUND" {
		t.Errorf("không nợ gì: %v", err)
	}
	// Đền bù khi không nợ: giá trị đơn giảm theo, số nợ vẫn 0
	if err := refund(4, Refund{Amount: 20000, Reason: "giao trễ"}); err != nil {
		t.Fatal(err)
	}
	if got := s.state(t, order); got != "partially_refunded 297000 0" {
		t.Errorf("đền bù: %s", got)
	}
	if err := s.Cancel(ctx, order, "customer", true, 0); err != nil {
		t.Fatal(err)
	}
	if err := refund(5, Refund{Amount: 100000, KeepOwing: true}); err != nil {
		t.Fatal(err)
	}
	if got := s.state(t, order); got != "partially_refunded 297000 177000" {
		t.Errorf("trả trước một phần, vẫn nợ: %s", got)
	}
	if err := refund(6, Refund{Amount: 177001}); code(err) != "AMOUNT_EXCEEDS_PAID" {
		t.Errorf("trả quá số đã thu: %v", err)
	}
	if err := refund(7, Refund{}); err != nil {
		t.Fatal(err)
	}
	if got := s.statuses(t, order); got != "refunded not_required no_return cancelled closed" {
		t.Errorf("trả hết: %s", got)
	}
	// 297.000đ thu làm hai lần, hoàn làm ba lần: mỗi giao dịch hoàn trỏ về đúng lần thu
	if got := s.row(t, `SELECT string_agg(x, ' ' ORDER BY x) FROM (SELECT p.gateway || ':' || sum(r.amount) AS x FROM payment_transaction r JOIN payment_transaction p ON p.id = r.parent_id WHERE r.order_id = $1 AND r.kind = 'refund' GROUP BY p.id) q`, order); got != "bank_deposit:97000 cod:200000" {
		t.Errorf("hoàn theo lần thu: %s", got)
	}
	s.checkBooks(t)
}

// Đền bù 50.000đ trước, sau đó khách trả lại hết hàng: chỉ còn phải trả phần chưa trả.
func TestGoodwillThenFullReturn(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	order := must[int64](t)(first(s.Checkout(ctx, s.cart(t, "x@example.com", 1, nil, [2]int64{1, 2}), 297000)))
	must[int64](t)(s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: key(1)}))
	must[int64](t)(s.RefundPayment(ctx, key(2), Refund{OrderID: order, Amount: 50000}, 0))
	ship := must[int64](t)(s.Fulfill(ctx, key(3), Shipment{FulfillmentOrderID: s.fulfillmentOrderOf(t, order)}, 0))
	ret := must[int64](t)(s.CreateReturn(ctx, key(4), NewReturn{OrderID: order, Items: []ReturnItem{{FulfillmentID: ship, FulfillmentOrderLineID: s.lineOf(t, order), Quantity: 2, Reason: "x"}}}, 0))
	must[int64](t)(s.ProcessReturn(ctx, key(5), Receipt{ReturnID: ret, LocationID: 1}, 0))
	if got := s.row(t, `SELECT concat_ws(' ', current_total, balance) FROM order_balance WHERE order_id = $1`, order); got != "0 247000" {
		t.Errorf("giá trị đơn và số nợ: %s", got)
	}
	must[int64](t)(s.RefundPayment(ctx, key(6), Refund{OrderID: order}, 0))
	if got := s.statuses(t, order); got != "refunded fulfilled returned" {
		t.Errorf("trả hết: %s", got)
	}
	s.checkBooks(t)
}

func TestGatewayPayment(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	pay := func(ref string, amount int64, ok bool) (int64, error) {
		return s.RecordGatewayPayment(ctx, pendingOrder, "vnpay", ref, amount, ok)
	}
	must[int64](t)(pay("T1", 165000, false))
	if got := s.statuses(t, pendingOrder); got != "pending unfulfilled no_return" {
		t.Errorf("thanh toán hỏng: %s", got)
	}
	a := must[int64](t)(pay("T2", 165000, true))
	b := must[int64](t)(pay("T2", 165000, true))
	if a != b || s.state(t, pendingOrder) != "paid 165000 0" {
		t.Errorf("cổng gọi lại: %d %d %s", a, b, s.state(t, pendingOrder))
	}
	if _, err := pay("T2", 1, true); code(err) != "IDEMPOTENCY_CONFLICT" {
		t.Errorf("cùng mã, khác số tiền: %v", err)
	}
	if _, err := s.RecordGatewayPayment(ctx, 2, "vnpay", "T2", 165000, true); code(err) != "IDEMPOTENCY_CONFLICT" {
		t.Errorf("cùng mã, khác đơn: %v", err)
	}
	// Khách trả tiền sau khi đơn đã huỷ: tiền vẫn được ghi và hiện là shop nợ khách
	order := must[int64](t)(first(s.Checkout(ctx, s.cart(t, "x@example.com", 1, nil, [2]int64{1, 1}), 165000)))
	if err := s.Cancel(ctx, order, "customer", true, 0); err != nil {
		t.Fatal(err)
	}
	must[int64](t)(s.RecordGatewayPayment(ctx, order, "vnpay", "T3", 165000, true))
	if got := s.state(t, order) + " " + s.statuses(t, order); got != "paid 165000 165000 paid not_required no_return cancelled" {
		t.Errorf("trả tiền cho đơn đã huỷ: %s", got)
	}
	s.checkBooks(t)
}

func TestOperationRefusals(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	call := func(_ int64, err error) error { return err }
	for _, c := range []struct {
		name string
		err  error
		want string
	}{
		{"huỷ đơn đã giao một phần", s.Cancel(ctx, 1, "", true, 0), "ORDER_ALREADY_FULFILLED"},
		{"huỷ đơn không có", s.Cancel(ctx, 99, "", true, 0), "ORDER_NOT_FOUND"},
		{"giao quá số còn lại", call(s.Fulfill(ctx, key(1), Shipment{FulfillmentOrderID: 1, Items: []Item{{1, 2}}}, 0)), "QUANTITY_INVALID"},
		{"giao món của đơn khác", call(s.Fulfill(ctx, key(1), Shipment{FulfillmentOrderID: 1, Items: []Item{{3, 1}}}, 0)), "QUANTITY_INVALID"},
		{"giao số âm", call(s.Fulfill(ctx, key(1), Shipment{FulfillmentOrderID: 1, Items: []Item{{1, -1}}}, 0)), "QUANTITY_INVALID"},
		{"ghi một dòng hai lần để vượt số", call(s.Fulfill(ctx, key(1), Shipment{FulfillmentOrderID: 1, Items: []Item{{1, 1}, {1, 1}}}, 0)), "QUANTITY_INVALID"},
		{"việc giao không có", call(s.Fulfill(ctx, key(1), Shipment{FulfillmentOrderID: 99}, 0)), "FULFILLMENT_ORDER_NOT_FOUND"},
		{"thiếu khoá", call(s.Fulfill(ctx, "", Shipment{FulfillmentOrderID: 1}, 0)), "IDEMPOTENCY_KEY_REQUIRED"},
		{"trả món đã trả rồi", call(s.CreateReturn(ctx, key(1), NewReturn{OrderID: 1, Items: []ReturnItem{{FulfillmentID: 1, FulfillmentOrderLineID: 1, Quantity: 1, Reason: "x"}}}, 0)), "QUANTITY_INVALID"},
		{"phiếu trả rỗng", call(s.CreateReturn(ctx, key(1), NewReturn{OrderID: 1}, 0)), "QUANTITY_INVALID"},
		{"phiếu trả không có", call(s.ProcessReturn(ctx, key(1), Receipt{ReturnID: 99, LocationID: 1}, 0)), "RETURN_NOT_FOUND"},
		{"tồn kho âm", call(s.AdjustStock(ctx, key(1), 1, 1, -12, "", 0)), "STOCK_BELOW_ZERO"},
	} {
		if code(c.err) != c.want {
			t.Errorf("%s: %v, muốn %s", c.name, c.err, c.want)
		}
	}
	s.checkBooks(t)

	if got := must[int64](t)(s.AdjustStock(ctx, key(2), 1, 1, 5, "", 0)); got != 16 {
		t.Errorf("nhập 5: %d", got)
	}
	if got := must[int64](t)(s.AdjustStock(ctx, key(2), 1, 1, 5, "", 0)); got != 16 {
		t.Errorf("bấm lại: %d", got)
	}
	if err := s.Cancel(ctx, 3, "customer", true, 0); err != nil {
		t.Fatal(err)
	}
	if err := s.Cancel(ctx, 3, "customer", true, 0); err != nil {
		t.Errorf("huỷ lần hai: %v", err)
	}
	if _, err := s.Fulfill(ctx, key(3), Shipment{FulfillmentOrderID: 4}, 0); code(err) != "ORDER_CANCELLED" {
		t.Errorf("giao đơn đã huỷ: %v", err)
	}
	s.checkBooks(t)
}

// Bấm 8 lần cùng lúc với cùng khoá: cả 8 đều nhận cùng một kết quả, sổ sách chỉ đổi một lần.
func TestDoubleClicks(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	order := must[int64](t)(first(s.Checkout(ctx, s.cart(t, "x@example.com", 1, nil, [2]int64{1, 3}), 445500)))
	must[int64](t)(s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: key(1)}))
	line, fo := s.lineOf(t, order), s.fulfillmentOrderOf(t, order)
	same := func(name string, f func() (int64, error)) int64 {
		ids := make([]int64, 8)
		var wg sync.WaitGroup
		for i := range ids {
			wg.Go(func() {
				id, err := f()
				if err != nil {
					t.Errorf("%s: %v", name, err)
				}
				ids[i] = id
			})
		}
		wg.Wait()
		if slices.Min(ids) != slices.Max(ids) {
			t.Errorf("%s: %v", name, ids)
		}
		return ids[0]
	}
	ship := same("giao", func() (int64, error) {
		return s.Fulfill(ctx, key(2), Shipment{FulfillmentOrderID: fo, Items: []Item{{line, 1}}}, 0)
	})
	same("bỏ món", func() (int64, error) { return s.RemoveItems(ctx, key(3), order, []Item{{line, 1}}, true, "", 0) })
	ret := same("tạo phiếu trả", func() (int64, error) {
		return s.CreateReturn(ctx, key(4), NewReturn{OrderID: order, Items: []ReturnItem{{FulfillmentID: ship, FulfillmentOrderLineID: line, Quantity: 1, Reason: "x"}}}, 0)
	})
	same("nhận hàng", func() (int64, error) { return s.ProcessReturn(ctx, key(5), Receipt{ReturnID: ret, LocationID: 1}, 0) })
	same("trả tiền", func() (int64, error) { return s.RefundPayment(ctx, key(6), Refund{OrderID: order}, 0) })
	if got := s.row(t, `SELECT concat_ws(' ', current_total, refunded, balance) FROM order_balance WHERE order_id = $1`, order); got != "148500 297000 0" {
		t.Errorf("tiền: %s", got)
	}
	if got := s.statuses(t, order); got != "partially_refunded partially_fulfilled returned" {
		t.Errorf("trạng thái: %s", got)
	}
	s.checkBooks(t)
}

// Xoá variant rồi vẫn giao, huỷ, trả hàng được và kho vẫn đúng.
func TestDeletedVariant(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `DELETE FROM product_variant WHERE id = 1`)
	if err := s.Cancel(ctx, 3, "customer", true, 0); err != nil {
		t.Fatal(err)
	}
	must[int64](t)(s.Fulfill(ctx, key(1), Shipment{FulfillmentOrderID: 1}, 0))
	if got := s.stock(t, 2); got != "4/2/6" {
		t.Errorf("kho: %s", got)
	}
	s.checkBooks(t)
}

// Nhiều nhân viên cùng thao tác ngẫu nhiên trên cùng những đơn đó. Lỗi nghiệp vụ là bình thường;
// lỗi khác (deadlock, vi phạm ràng buộc) hoặc sổ sách lệch là hỏng.
func TestRandomOperationsConcurrently(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `INSERT INTO stock_level (location_id, inventory_item_id) VALUES (1, 3)`)
	for _, l := range [][2]int64{{1, 1}, {1, 2}, {1, 3}, {2, 1}, {2, 2}, {2, 3}} {
		must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), l[0], l[1], 5000, "", 0))
	}
	seed := uint64(11)
	if v, err := strconv.ParseUint(os.Getenv("TEST_SEED"), 10, 64); err == nil {
		seed = v
	}
	r := rand.New(rand.NewPCG(seed, 12))
	var orders []int64
	for i := range 40 {
		var lines [][2]int64
		for _, v := range r.Perm(3)[:1+r.IntN(3)] {
			lines = append(lines, [2]int64{int64(v + 1), int64(1 + r.IntN(7))})
		}
		s.taxIncluded(t, i%2 == 0) // đơn cũ và đơn mới có thể tính thuế khác nhau
		id := s.cart(t, fmt.Sprintf("n%d@example.com", i), int64(1+r.IntN(3)), nil, lines...)
		orders = append(orders, must[int64](t)(first(s.Checkout(ctx, id, s.quote(t, id).Quote.Total))))
	}

	var carts []string // khách đặt hàng xen vào giữa, giành cùng những dòng tồn kho đó
	for i := range 60 {
		carts = append(carts, s.cart(t, fmt.Sprintf("m%d@example.com", i), 1, nil, [2]int64{int64(1 + i%3), 2}, [2]int64{int64(1 + (i+1)%3), 1}))
	}

	var mu sync.Mutex
	done, refused := map[string]int{}, map[string]int{}
	var wg sync.WaitGroup
	for w := range 3 {
		wg.Go(func() {
			for i := w; i < len(carts); i += 3 {
				q, err := s.Quote(ctx, carts[i])
				if err == nil {
					_, _, err = s.Checkout(ctx, carts[i], q.Quote.Total)
				}
				if err != nil {
					t.Errorf("đặt hàng: %v", err)
				}
			}
		})
	}
	for w := range 8 {
		wg.Go(func() {
			r := rand.New(rand.NewPCG(uint64(w), seed))
			for range 330 {
				order := orders[r.IntN(len(orders))]
				name, err := s.randomOperation(ctx, r, order)
				mu.Lock()
				switch c := code(err); {
				case err == nil:
					done[name]++
				case c == err.Error():
					t.Errorf("%s đơn %d: %v", name, order, err)
				default:
					refused[c]++
				}
				mu.Unlock()
			}
		})
	}
	wg.Wait()
	t.Logf("thành công %v", done)
	t.Logf("bị từ chối %v", refused)
	for _, n := range []string{"giao", "bỏ món", "huỷ", "tạo phiếu trả", "nhận hàng trả", "đóng phiếu", "thu tiền", "trả tiền", "đổi kho giao", "đưa hàng đổi vào đơn", "đổi món khác", "trả lời yêu cầu", "báo kiện đến nơi", "lập vận đơn", "hủy giao"} {
		if done[n] < 5 {
			t.Errorf("%q mới chạy được %d lần, chưa đủ để kết luận", n, done[n])
		}
	}
	s.checkBooks(t)
	if n := get[int](t, s, `WITH before AS (SELECT id, financial_status f, fulfillment_status u, return_status r FROM orders), x AS (SELECT refresh_order_status(id) FROM orders)
		SELECT count(*) FROM before b JOIN orders o USING (id) WHERE (SELECT count(*) FROM x) > 0 AND (o.financial_status, o.fulfillment_status, o.return_status) IS DISTINCT FROM (b.f, b.u, b.r)`); n != 0 {
		t.Errorf("%d đơn có trạng thái cũ", n)
	}
}

func (s *Store) randomOperation(ctx context.Context, r *rand.Rand, order int64) (string, error) {
	ids := func(sql string, args ...any) []int64 {
		rows, _ := s.DB.Query(ctx, sql, args...)
		v, _ := pgx.CollectRows(rows, pgx.RowTo[int64])
		return v
	}
	pick := func(v []int64) int64 {
		if len(v) == 0 {
			return -1
		}
		return v[r.IntN(len(v))]
	}
	qty := func() int64 { return int64(1 + r.IntN(3)) }
	lines := func() []Item {
		if r.IntN(3) == 0 {
			return nil
		}
		return []Item{{pick(ids(`SELECT l.id FROM fulfillment_order_line l JOIN fulfillment_order f ON f.id = l.fulfillment_order_id WHERE f.order_id = $1`, order)), qty()}}
	}
	exchange := func() (items []ExchangeItem) {
		for _, v := range r.Perm(3)[:r.IntN(3)] {
			items = append(items, ExchangeItem{VariantID: int64(v + 1), Quantity: qty(), Discount: int64(r.IntN(2)) * 3})
		}
		return items
	}
	switch r.IntN(33) { // những việc với hàng đổi chọn phiếu của mọi đơn, vì mỗi đơn có ít phiếu
	case 24, 25, 26:
		return "đổi kho giao", s.MoveItems(ctx, uuid.New().String(), order, Move{
			FulfillmentOrderID: pick(ids(`SELECT id FROM fulfillment_order WHERE order_id = $1 AND delivery_method = 'shipping'`, order)),
			LocationID:         int64(1 + r.IntN(2)), Items: lines(), Transfer: r.IntN(2) == 0,
		}, 0)
	case 27, 28, 29:
		f := pick(ids(`SELECT id FROM fulfillment WHERE order_id = $1`, order))
		return "báo kiện đến nơi", s.SetDelivery(ctx, f, []string{"in_transit", "delivered", "delivered", "refused"}[r.IntN(4)], 0)
	case 31, 32:
		return "hủy giao", s.CancelFulfillment(ctx, pick(ids(`SELECT id FROM fulfillment WHERE order_id = $1`, order)), 0)
	case 30:
		_, err := s.DB.Exec(ctx, `INSERT INTO waybill (code, carrier, fulfillment_id, place_id, test, status, cod, fee)
			SELECT id::text, 'ghn', id, 1, false, 'ready_to_pick', $2, 0 FROM fulfillment f WHERE order_id = $1 AND delivery_status <> 'cancelled' ORDER BY f.id DESC LIMIT 1 ON CONFLICT DO NOTHING`, order, r.IntN(4)*150_000)
		return "lập vận đơn", err
	case 20:
		return "đưa hàng đổi vào đơn", s.SendExchange(ctx, pick(ids(`SELECT id FROM order_return WHERE status = 'open'`)), 0)
	case 21, 22:
		return "đổi món khác", s.ChangeExchange(ctx, pick(ids(`SELECT id FROM order_return WHERE status IN ('open', 'requested')`)), exchange(), 0)
	case 23:
		asked := pick(ids(`SELECT id FROM order_return WHERE status = 'requested'`))
		if r.IntN(3) == 0 {
			return "trả lời yêu cầu", s.DeclineReturn(ctx, asked, "", 0)
		}
		fee := int64(r.IntN(3)) * 10_000
		return "trả lời yêu cầu", s.ApproveReturn(ctx, asked, &fee, 0)
	case 0, 1, 2, 3:
		_, err := s.Fulfill(ctx, uuid.New().String(), Shipment{FulfillmentOrderID: pick(ids(`SELECT id FROM fulfillment_order WHERE order_id = $1`, order)), Items: lines()}, 0)
		return "giao", err
	case 4, 5:
		items := lines()
		if items == nil && r.IntN(4) > 0 { // bỏ sạch cả đơn thì hết trò, nên hiếm thôi
			items = []Item{{-1, 1}}
		}
		_, err := s.RemoveItems(ctx, uuid.New().String(), order, items, r.IntN(4) > 0, "", 0)
		return "bỏ món", err
	case 6:
		return "huỷ", s.Cancel(ctx, order, "customer", r.IntN(4) > 0, 0)
	case 7, 8, 9:
		f := pick(ids(`SELECT id FROM fulfillment WHERE order_id = $1`, order))
		l := pick(ids(`SELECT DISTINCT l.fulfillment_order_line_id FROM fulfillment_line l JOIN fulfillment f ON f.id = l.fulfillment_id WHERE f.order_id = $1`, order))
		_, err := s.CreateReturn(ctx, uuid.New().String(), NewReturn{
			OrderID: order, Items: []ReturnItem{{FulfillmentID: f, FulfillmentOrderLineID: l, Quantity: qty(), Reason: "x", RestockingFee: int64(r.IntN(3)) * 7000}},
			ShippingFee: int64(r.IntN(2)) * 9000, Exchange: exchange(), Requested: r.IntN(3) == 0,
		}, 0)
		return "tạo phiếu trả", err
	case 10, 11, 12:
		id := pick(ids(`SELECT id FROM order_return WHERE order_id = $1 AND status = 'open'`, order))
		var items []ReceivedItem
		if r.IntN(2) == 0 {
			items = []ReceivedItem{{ReturnLineID: pick(ids(`SELECT id FROM return_line WHERE return_id = $1`, id)), Quantity: 1, Restock: r.IntN(3) > 0}}
		}
		_, err := s.ProcessReturn(ctx, uuid.New().String(), Receipt{ReturnID: id, LocationID: int64(1 + r.IntN(2)), Items: items, SendExchange: r.IntN(3) == 0}, 0)
		return "nhận hàng trả", err
	case 13:
		return "đóng phiếu", s.CloseReturn(ctx, pick(ids(`SELECT id FROM order_return WHERE order_id = $1 AND status = 'open'`, order)), 0)
	case 14, 15, 16:
		_, err := s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: uuid.New().String(), Amount: max(0, int64(r.IntN(300000))-100000)})
		return "thu tiền", err
	default:
		_, err := s.RefundPayment(ctx, uuid.New().String(), Refund{OrderID: order, Amount: max(0, int64(r.IntN(200000))-100000), KeepOwing: r.IntN(2) == 0}, 0)
		return "trả tiền", err
	}
}
