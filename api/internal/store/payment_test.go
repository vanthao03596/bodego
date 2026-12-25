package store

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"testing"
)

const pendingOrder = 3 // đơn #1006 trong demo_data.sql, chờ COD 165.000đ

func key(n int) string { return fmt.Sprintf("a0000000-0000-4000-8000-%012d", n) }

func code(err error) string {
	var oe *OrderError
	if errors.As(err, &oe) {
		return oe.Code
	}
	if err != nil {
		return err.Error()
	}
	return ""
}

func (s *Store) state(t *testing.T, order int64) string {
	t.Helper()
	return get[string](t, s, `SELECT o.financial_status || ' ' || b.paid || ' ' || b.balance FROM orders o JOIN order_balance b ON b.order_id = o.id WHERE o.id = $1`, order)
}

func TestMarkAsPaid(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	pay := func(n int, amount int64) (int64, error) {
		return s.MarkAsPaid(ctx, ManualPayment{OrderID: pendingOrder, Key: key(n), Amount: amount, ActorID: 7})
	}

	first, err := pay(1, 65000)
	if err != nil || s.state(t, pendingOrder) != "partially_paid 65000 -100000" {
		t.Fatalf("thu một phần: %v, %s", err, s.state(t, pendingOrder))
	}
	if again, err := pay(1, 65000); err != nil || again != first {
		t.Errorf("bấm lại: %d %v, muốn %d", again, err, first)
	}
	if _, err := pay(1, 70000); code(err) != "IDEMPOTENCY_CONFLICT" {
		t.Errorf("cùng khoá, khác số tiền: %v", err)
	}
	if _, err := pay(2, 100001); code(err) != "AMOUNT_EXCEEDS_BALANCE" {
		t.Errorf("thu quá số nợ: %v", err)
	}
	if _, err := pay(2, -5); code(err) != "AMOUNT_INVALID" {
		t.Errorf("số âm: %v", err)
	}
	last, err := s.MarkAsPaid(ctx, ManualPayment{OrderID: pendingOrder, Key: key(3), Gateway: "bank_deposit"})
	if err != nil || s.state(t, pendingOrder) != "paid 165000 0" {
		t.Fatalf("thu nốt: %v, %s", err, s.state(t, pendingOrder))
	}
	if _, err := pay(4, 0); code(err) != "NOTHING_DUE" {
		t.Errorf("thu khi hết nợ: %v", err)
	}

	// Giao dịch lúc đặt hàng còn nguyên, hai lần thu cùng trỏ về nó
	if got := get[string](t, s, `SELECT string_agg(concat_ws(':', id, parent_id, status, gateway, amount), ' ' ORDER BY id) FROM payment_transaction WHERE order_id = $1`, pendingOrder); got !=
		fmt.Sprintf("4:pending:cod:165000 %d:4:success:cod:65000 %d:4:success:bank_deposit:100000", first, last) {
		t.Errorf("giao dịch: %s", got)
	}
	if got := get[string](t, s, `SELECT string_agg(coalesce(actor_id::text, '-') || ':' || (payload->>'due'), ' ' ORDER BY id) FROM order_event WHERE order_id = $1 AND type = 'order_sale_success'`, pendingOrder); got != "7:100000 -:0" {
		t.Errorf("sự kiện: %s", got)
	}
}

func TestMarkAsPaidRefusals(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `UPDATE orders SET cancelled_at = now() WHERE id = $1`, pendingOrder)
	for _, c := range []struct {
		name string
		p    ManualPayment
		want string
	}{
		{"đơn không tồn tại", ManualPayment{OrderID: 999, Key: key(1)}, "ORDER_NOT_FOUND"},
		{"đơn đã huỷ", ManualPayment{OrderID: pendingOrder, Key: key(1)}, "ORDER_CANCELLED"},
		{"đơn đã thu đủ", ManualPayment{OrderID: 2, Key: key(1)}, "NOTHING_DUE"},
		{"thiếu khoá", ManualPayment{OrderID: 2}, "IDEMPOTENCY_KEY_REQUIRED"},
		{"khoá của đơn khác", ManualPayment{OrderID: 1, Key: "a0000000-0000-4000-8000-000000001005"}, "IDEMPOTENCY_CONFLICT"},
	} {
		t.Run(c.name, func(t *testing.T) {
			if _, err := s.MarkAsPaid(ctx, c.p); code(err) != c.want {
				t.Errorf("nhận %v, muốn %s", err, c.want)
			}
		})
	}
	if n := get[int](t, s, `SELECT count(*) FROM payment_transaction`); n != 5 {
		t.Errorf("bị từ chối mà vẫn ghi giao dịch: %d", n)
	}
}

func TestMarkAsPaidConcurrently(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	run := func(n int, p func(i int) ManualPayment) map[string]int {
		var mu sync.Mutex
		var wg sync.WaitGroup
		got := map[string]int{}
		for i := range n {
			wg.Go(func() {
				_, err := s.MarkAsPaid(ctx, p(i))
				mu.Lock()
				got[code(err)]++
				mu.Unlock()
			})
		}
		wg.Wait()
		return got
	}
	// Một người bấm 8 lần: cùng khoá, thành công cả nhưng chỉ ghi một lần
	if got := run(8, func(int) ManualPayment { return ManualPayment{OrderID: pendingOrder, Key: key(1), Amount: 5000} }); got[""] != 8 || s.state(t, pendingOrder) != "partially_paid 5000 -160000" {
		t.Fatalf("cùng khoá: %v, %s", got, s.state(t, pendingOrder))
	}
	// 10 người cùng thu 40.000đ khi còn nợ 160.000đ: đúng 4 lần được ghi
	got := run(10, func(i int) ManualPayment {
		return ManualPayment{OrderID: pendingOrder, Key: key(100 + i), Amount: 40000}
	})
	if got[""] != 4 || got["NOTHING_DUE"] != 6 || s.state(t, pendingOrder) != "paid 165000 0" {
		t.Fatalf("khác khoá: %v, %s", got, s.state(t, pendingOrder))
	}
}

// Khách bỏ bớt món trước khi trả COD thì chỉ thu phần còn lại.
func TestDueFollowsCancelledItems(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	order, _, err := s.Checkout(ctx, openCart, 445500)
	if err != nil {
		t.Fatal(err)
	}
	first := get[int64](t, s, `SELECT min(id) FROM fulfillment_order_line WHERE order_line_id IN (SELECT id FROM order_line WHERE order_id = $1)`, order)
	if _, err := s.RemoveItems(ctx, key(9), order, []Item{{first, 1}}, true, "", 0); err != nil {
		t.Fatal(err)
	}
	if _, err := s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: key(1)}); err != nil || s.state(t, order) != "paid 297000 0" {
		t.Errorf("%v, %s", err, s.state(t, order))
	}
}

func TestFreeOrderNeedsNoPayment(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `INSERT INTO discount (id, title, method, kind, class, value_type, value, gets_all, starts_at) OVERRIDING SYSTEM VALUE
		VALUES (20, 'TANG100', 'code', 'amount_off_order', 'order', 'percentage', 10000, true, now() - interval '1 day')`)
	s.exec(t, `INSERT INTO discount_code (discount_id, code) VALUES (20, 'TANG100')`)
	order, r, err := s.Checkout(ctx, s.cart(t, "a@example.com", 1, []string{"TANG100"}, [2]int64{1, 1}), 0)
	if err != nil || r.Quote.Total != 0 || s.state(t, order) != "paid 0 0" {
		t.Fatalf("%v, %s", err, s.state(t, order))
	}
}
