package store

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"reflect"
	"strings"
	"sync"
	"testing"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/postgres/pgtest"
	"github.com/vanthao03596/bodego/api/internal/pricing"
)

const openCart = "c0000000-0000-4000-8000-000000000001" // giỏ đang mở trong demo.sql: 3 áo M

func newStore(t *testing.T) *Store {
	t.Helper()
	t.Parallel()
	db := pgtest.New(t)
	demo, err := os.ReadFile("testdata/demo.sql")
	if err != nil {
		t.Fatal(err)
	}
	conn, err := db.Acquire(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()
	if _, err := conn.Conn().PgConn().Exec(t.Context(), string(demo)).ReadAll(); err != nil {
		t.Fatal(err)
	}
	s := &Store{DB: db}
	s.taxIncluded(t, false)
	return s
}

// taxIncluded chọn giá đã gồm thuế, hay thuế cộng thêm vào giá.
func (s *Store) taxIncluded(t *testing.T, included bool) {
	t.Helper()
	s.exec(t, `UPDATE tax_setting SET sales_included = $1`, included)
}

func (s *Store) exec(t *testing.T, sql string, args ...any) {
	t.Helper()
	if _, err := s.DB.Exec(context.Background(), sql, args...); err != nil {
		t.Fatal(err)
	}
}

func get[T any](t *testing.T, s *Store, sql string, args ...any) (v T) {
	t.Helper()
	if err := s.DB.QueryRow(context.Background(), sql, args...).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

// cart tạo giỏ mới. lines là các cặp (variant, số lượng).
func (s *Store) cart(t *testing.T, email string, method int64, codes []string, lines ...[2]int64) string {
	t.Helper()
	s.exec(t, `INSERT INTO product_publication (channel_id, product_id) SELECT c.id, p.id FROM channel c, product p ON CONFLICT DO NOTHING`)
	id := get[string](t, s, `INSERT INTO cart (channel_id, currency, email, shipping_address, shipping_method_id, payment_method)
		VALUES (1, 'VND', $1, '{"first_name": "A", "last_name": "B", "address1": "1 Lê Lợi", "city": "Ho Chi Minh", "country": "VN"}', nullif($2::bigint, 0), 'cod') RETURNING id::text`, email, method)
	for i, l := range lines {
		s.exec(t, `INSERT INTO cart_line (cart_id, variant_id, quantity, properties) VALUES ($1, $2, $3, jsonb_build_object('n', $4::int))`, id, l[0], l[1], i)
	}
	for _, c := range codes {
		s.exec(t, `INSERT INTO cart_discount_code SELECT $1, id FROM discount_code WHERE lower(code) = lower($2)`, id, c)
	}
	return id
}

func (s *Store) quote(t *testing.T, cart string) *pricing.Result {
	t.Helper()
	r, err := s.Quote(context.Background(), cart)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestDemoCart(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	if got := s.quote(t, openCart).Quote.Total; got != 445500 {
		t.Fatalf("tổng %d, muốn 445500", got)
	}
	if _, r, err := s.Checkout(ctx, openCart, 400000); !errors.Is(err, ErrTotalChanged) || r.Quote.Total != 445500 {
		t.Fatalf("khách thấy số cũ: phải trả báo giá mới, nhận %v", err)
	}

	// Tám lần bấm cùng lúc chỉ ra một đơn
	ids := make([]int64, 8)
	var wg sync.WaitGroup
	for i := range ids {
		wg.Go(func() {
			id, _, err := s.Checkout(ctx, openCart, 445500)
			if err != nil {
				t.Error(err)
			}
			ids[i] = id
		})
	}
	wg.Wait()
	for _, id := range ids {
		if id != ids[0] || id == 0 {
			t.Fatalf("ra nhiều đơn: %v", ids)
		}
	}
	if n := get[int](t, s, `SELECT count(*) FROM orders WHERE cart_id = $1`, openCart); n != 1 {
		t.Fatalf("%d đơn", n)
	}
	if _, err := s.Quote(ctx, openCart); !errors.Is(err, ErrCartCompleted) {
		t.Errorf("giỏ đã đặt: %v", err)
	}
}

// Dựng lại các checkout đã thử trên store Shopify demo.
func TestSameAsShopifyCheckout(t *testing.T) {
	s := newStore(t)
	s.exec(t, `INSERT INTO product (id, title, handle, status) OVERRIDING SYSTEM VALUE VALUES (3, 'Polo', 'polo', 'active')`)
	s.exec(t, `INSERT INTO inventory_item (id) OVERRIDING SYSTEM VALUE VALUES (4)`)
	s.exec(t, `INSERT INTO product_variant (id, product_id, inventory_item_id, price) OVERRIDING SYSTEM VALUE VALUES (4, 3, 4, 219000)`)
	s.exec(t, `SELECT rebuild_collection(1)`)
	const old = "schema.test@example.com" // khách đã có đơn
	for _, c := range []struct {
		name    string
		email   string
		codes   []string
		variant int64
		total   int64
		want    []pricing.CodeStatus
	}{
		{"FREESHIP", old, []string{"FREESHIP"}, 1, 165000, []pricing.CodeStatus{{Code: "FREESHIP", Applied: true}}},
		{"VIP15 đẩy FREESHIP ra", old, []string{"FREESHIP", "VIP15"}, 1, 178500, []pricing.CodeStatus{{Code: "VIP15", Applied: true}, {Code: "FREESHIP", Reason: pricing.ReasonBetterChosen}}},
		{"Polo: tự động 10% thắng", old, []string{"FREESHIP", "VIP15"}, 4, 246810, []pricing.CodeStatus{{Code: "VIP15", Reason: pricing.ReasonBetterChosen}, {Code: "FREESHIP", Reason: pricing.ReasonBetterChosen}}},
		{"khách mới không dùng được VIP15", "moi@example.com", []string{"VIP15"}, 1, 195000, []pricing.CodeStatus{{Code: "VIP15", Reason: pricing.ReasonNotForCustomer}}},
	} {
		t.Run(c.name, func(t *testing.T) {
			r := s.quote(t, s.cart(t, c.email, 2, c.codes, [2]int64{c.variant, 1}))
			if r.Quote.Total != c.total || !reflect.DeepEqual(r.Codes, c.want) {
				t.Errorf("tổng %d (muốn %d), mã %+v", r.Quote.Total, c.total, r.Codes)
			}
		})
	}
}

func TestCodeStatus(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `INSERT INTO discount (id, title, method, kind, class, value_type, value, gets_all, once_per_customer, usage_limit, starts_at, ends_at) OVERRIDING SYSTEM VALUE VALUES
		(11, 'MOT', 'code', 'amount_off_order', 'order', 'fixed', 5000, true, true,  NULL, now() - interval '1 day', NULL),
		(12, 'CU',  'code', 'amount_off_order', 'order', 'fixed', 5000, true, false, NULL, now() - interval '2 day', now() - interval '1 day'),
		(13, 'MAI', 'code', 'amount_off_order', 'order', 'fixed', 5000, true, false, NULL, now() + interval '1 day', NULL),
		(14, 'HET', 'code', 'amount_off_order', 'order', 'fixed', 5000, true, false, 1,    now() - interval '1 day', NULL)`)
	s.exec(t, `UPDATE discount SET used_count = 1 WHERE id = 14`)
	s.exec(t, `INSERT INTO discount_code (discount_id, code) VALUES (11, 'MOT'), (11, 'MOT-B'), (12, 'CU'), (13, 'MAI'), (14, 'HET')`)

	first := s.cart(t, "a@example.com", 1, []string{"mot", "MOT-B", "CU", "MAI", "HET"}, [2]int64{1, 1})
	r := s.quote(t, first)
	want := []pricing.CodeStatus{{Code: "MOT", Applied: true}, {Code: "CU", Reason: pricing.ReasonExpired}, {Code: "MAI", Reason: pricing.ReasonNotStarted},
		{Code: "HET", Reason: pricing.ReasonUsageLimit}, {Code: "MOT-B", Reason: pricing.ReasonBetterChosen}}
	if !reflect.DeepEqual(r.Codes, want) {
		t.Fatalf("mã %+v", r.Codes)
	}
	late := s.cart(t, "b@example.com", 1, []string{"MOT"}, [2]int64{1, 1})
	lateQuote := s.quote(t, late).Quote
	if _, _, err := s.Checkout(ctx, first, r.Quote.Total); err != nil {
		t.Fatal(err)
	}
	// Email khác nhưng cùng SĐT: đã báo giá trước đó thì place_order vẫn phải chặn.
	s.exec(t, `UPDATE orders SET phone = '+84900000001' WHERE cart_id = $1`, first)
	s.exec(t, `UPDATE cart SET phone = '+84900000001' WHERE id = $1`, late)
	if _, err := s.DB.Exec(ctx, `SELECT place_order($1, $2)`, late, lateQuote); err == nil || !strings.Contains(err.Error(), "DISCOUNT_UNAVAILABLE") {
		t.Errorf("cùng SĐT: %v", err)
	}
	second := s.cart(t, "A@Example.com", 1, []string{"MOT"}, [2]int64{1, 1})
	if c := s.quote(t, second).Codes[0]; c.Reason != pricing.ReasonAlreadyUsed {
		t.Errorf("dùng lần hai: %+v", c)
	}
}

func TestChangesBetweenQuoteAndOrder(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	for code, sql := range map[string]string{
		"PRICE_CHANGED":        `UPDATE product_variant SET price = price + 1000`,
		"SHIPPING_CHANGED":     `UPDATE shipping_rate SET price = price + 1000`,
		"CART_CHANGED":         `UPDATE cart_line SET quantity = quantity + 1`,
		"DISCOUNT_UNAVAILABLE": `UPDATE discount SET ends_at = now()`,
		"OUT_OF_STOCK":         `UPDATE stock_level SET available = 0`,
		"ITEM_UNAVAILABLE":     `UPDATE product SET status = 'archived'`,
	} {
		t.Run(code, func(t *testing.T) {
			tx, err := s.DB.Begin(ctx) // thử trong transaction rồi huỷ, để các ca không ảnh hưởng nhau
			if err != nil {
				t.Fatal(err)
			}
			defer func() { _ = tx.Rollback(ctx) }()
			q := s.quote(t, openCart).Quote
			if _, err := tx.Exec(ctx, sql); err != nil {
				t.Fatal(err)
			}
			if _, err = tx.Exec(ctx, `SELECT place_order($1, $2)`, openCart, q); err == nil || !strings.Contains(err.Error(), code) {
				t.Errorf("muốn %s, nhận %v", code, err)
			}
		})
	}
	// Khoản nhân viên bớt bị sửa ở tab khác: đơn không được ghi mức cũ với lý do mới.
	s.exec(t, `UPDATE cart_line SET discount_type = 'fixed', discount_value = 1000, discount_staff_id = 1 WHERE cart_id = $1`, openCart)
	q := s.quote(t, openCart).Quote
	s.exec(t, `UPDATE cart_line SET discount_value = 2000 WHERE cart_id = $1`, openCart)
	if _, err := s.DB.Exec(ctx, `SELECT place_order($1, $2)`, openCart, q); err == nil || !strings.Contains(err.Error(), "CART_CHANGED") {
		t.Errorf("khoản bớt đã đổi: %v", err)
	}
	s.exec(t, `UPDATE cart_line SET discount_type = NULL, discount_value = NULL, discount_staff_id = NULL`)

	s.exec(t, `UPDATE stock_level SET available = 0`)
	var oe *OrderError
	if _, _, err := s.Checkout(ctx, openCart, 445500); !errors.As(err, &oe) || oe.Code != "OUT_OF_STOCK" {
		t.Errorf("hết hàng: %v", err)
	}
	s.exec(t, `UPDATE product SET status = 'archived'`)
	if _, err := s.Quote(ctx, openCart); !errors.As(err, &oe) || oe.Code != "ITEM_UNAVAILABLE" {
		t.Errorf("ngừng bán: %v", err)
	}
}

func TestCartErrors(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `INSERT INTO cart (id, currency, status) VALUES ('c0000000-0000-4000-8000-0000000000ee', 'VND', 'expired')`)
	for id, want := range map[string]error{
		"khong-phai-uuid":                      ErrCartNotFound,
		"00000000-0000-4000-8000-000000000000": ErrCartNotFound,
		"c0000000-0000-4000-8000-0000000000ee": ErrCartExpired,
		s.cart(t, "x@example.com", 1, nil):     ErrCartEmpty,
	} {
		if _, err := s.Quote(ctx, id); !errors.Is(err, want) {
			t.Errorf("%s: %v, muốn %v", id, err, want)
		}
	}
	noMethod := s.cart(t, "x@example.com", 0, nil, [2]int64{1, 1})
	r := s.quote(t, noMethod)
	if !r.NeedsShipping || len(r.ShippingOptions) != 3 {
		t.Errorf("chưa chọn cách giao: %+v", r)
	}
	var oe *OrderError
	if _, _, err := s.Checkout(ctx, noMethod, r.Quote.Total); !errors.As(err, &oe) || oe.Code != "SHIPPING_REQUIRED" {
		t.Errorf("đặt khi chưa chọn cách giao: %v", err)
	}
	digital := s.cart(t, "x@example.com", 0, nil, [2]int64{3, 1})
	if _, _, err := s.Checkout(ctx, digital, s.quote(t, digital).Quote.Total); err != nil {
		t.Errorf("giỏ không cần giao: %v", err)
	}
}

func TestWholesalePriceNeedsLogin(t *testing.T) {
	s := newStore(t)
	s.exec(t, `UPDATE customer SET email = 'si@example.com' WHERE id = 1`) // khách trong nhóm sỉ
	id := s.cart(t, "si@example.com", 1, nil, [2]int64{1, 6}, [2]int64{1, 4})
	if p := s.quote(t, id).Quote.Lines[0].UnitPrice; p != 150000 {
		t.Errorf("chỉ gõ email: giá %d", p)
	}
	s.exec(t, `UPDATE cart SET customer_id = 1 WHERE id = $1`, id)
	if p := s.quote(t, id).Quote.Lines[0].UnitPrice; p != 100000 {
		t.Errorf("đăng nhập, tổng 10 áo ở hai dòng: giá %d", p)
	}
}

// Go và SQL tính độc lập. Mọi giỏ ngẫu nhiên phải được place_order chấp nhận, và đơn lưu ra phải khớp từng con số.
func TestRandomCartsAreAcceptedByPlaceOrder(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	r := rand.New(rand.NewPCG(7, 8))
	s.exec(t, `UPDATE stock_level SET available = 1000000`)
	s.exec(t, `INSERT INTO stock_level (location_id, inventory_item_id, available) VALUES (1, 3, 1000000)`)
	s.exec(t, `UPDATE inventory_item SET weight_g = 300 WHERE id = 1`)
	// thêm một cách giao tính theo tiền hàng: 25.000đ, từ 300.000đ còn 12.000đ, từ 900.000đ không nhận
	s.exec(t, `INSERT INTO shipping_method (id, zone_id, name, rate_basis) OVERRIDING SYSTEM VALUE VALUES (9, 1, 'Theo tien hang', 'subtotal')`)
	s.exec(t, `INSERT INTO shipping_rate VALUES (9, 0, 25000), (9, 300000, 12000), (9, 900000, NULL)`)

	codes := []string{"BUY2GET1", "VIP15", "FREESHIP"}
	kinds := [][2]string{{"amount_off_products", "product"}, {"amount_off_order", "order"}, {"buy_x_get_y", "product"}, {"free_shipping", "shipping"}}
	for i := range 24 {
		k, coin := kinds[i%4], func() bool { return r.IntN(2) == 0 }
		vt, v := "percentage", int64(1+r.IntN(10000))
		if coin() {
			vt, v = "fixed", int64(1+r.IntN(90000))
		}
		var most *int64
		if vt == "percentage" && k[1] != "shipping" && coin() {
			most = new(int64(1 + r.IntN(60000)))
		}
		method := "code"
		if i >= 18 {
			method = "automatic"
		}
		id := get[int64](t, s, `INSERT INTO discount (title, method, kind, class, value_type, value, per_item, min_subtotal, buys_quantity, gets_quantity, uses_per_order, buys_all, gets_all,
				combines_product, combines_order, combines_shipping, max_discount, starts_at)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, 1, $9, true, $10, $11, $12, $13, $14, now() - interval '1 day') RETURNING id`,
			fmt.Sprint("R", i), method, k[0], k[1], vt, v, coin(), r.IntN(3)*150000, 1+r.IntN(3), coin(), r.IntN(3) > 0, r.IntN(3) > 0, r.IntN(3) > 0, most)
		s.exec(t, `INSERT INTO discount_target (discount_id, role, variant_id) SELECT id, 'gets', $2 FROM discount WHERE id = $1 AND NOT gets_all`, id, 1+r.IntN(3))
		if method == "code" {
			codes = append(codes, fmt.Sprint("R", i))
			s.exec(t, `INSERT INTO discount_code (discount_id, code) VALUES ($1, $2)`, id, fmt.Sprint("R", i))
		}
	}

	s.exec(t, `INSERT INTO category (id, name) OVERRIDING SYSTEM VALUE VALUES (70, 'Sách')`)
	s.exec(t, `UPDATE product SET category_id = 70 WHERE id = 2`)
	s.exec(t, `INSERT INTO tax_category_rate VALUES (70, 700)`)

	placed, withDiscount, several, byHand := 0, 0, 0, 0
	for i := range 400 {
		var lines [][2]int64
		for range 1 + r.IntN(4) {
			lines = append(lines, [2]int64{int64([]int{1, 2, 3}[r.IntN(3)]), int64(1 + r.IntN(4))})
		}
		var use []string
		for _, k := range r.Perm(len(codes))[:r.IntN(6)] {
			use = append(use, codes[k])
		}
		s.taxIncluded(t, r.IntN(2) == 0)
		id := s.cart(t, fmt.Sprintf("k%d@example.com", r.IntN(60)), []int64{1, 2, 3, 9}[r.IntN(4)], use, lines...)
		if r.IntN(3) == 0 { // đơn nháp mà nhân viên bớt thêm
			s.exec(t, `UPDATE cart SET draft = true, discount_type = 'percentage', discount_value = $2, discount_staff_id = 1 WHERE id = $1`, id, 1+r.IntN(10000))
		}
		if r.IntN(3) == 0 {
			s.exec(t, `UPDATE cart_line SET discount_type = 'fixed', discount_value = $2, discount_staff_id = 1 WHERE cart_id = $1 AND (quantity % 2 = 0 OR variant_id = 1)`, id, 1+r.IntN(200000))
		}
		q := s.quote(t, id)
		if q.NeedsShipping { // cách 9 không nhận đơn từ 900.000đ
			continue
		}
		order, _, err := s.Checkout(ctx, id, q.Quote.Total)
		if err != nil {
			t.Fatalf("giỏ %d bị từ chối: %v\n%+v", i, err, q.Quote)
		}
		placed++
		if q.Quote.ManualTotal > 0 {
			byHand++
		}
		if n := len(q.Quote.Discounts); n > 0 {
			withDiscount++
			if n > 1 {
				several++
			}
		}
		if got := get[int64](t, s, `SELECT total FROM orders WHERE id = $1`, order); got != q.Quote.Total {
			t.Fatalf("giỏ %d: đơn %d, báo giá %d", i, got, q.Quote.Total)
		}
	}
	t.Logf("%d đơn, %d đơn có khuyến mãi, %d đơn dùng từ hai khuyến mãi, %d đơn nhân viên bớt", placed, withDiscount, several, byHand)
	if placed < 300 || several < 50 || byHand < 100 {
		t.Error("dữ liệu ngẫu nhiên chưa đủ đa dạng để kết luận")
	}
	if !get[bool](t, s, `SELECT bool_and(o.discount_total = coalesce(a.amount, 0) AND o.tax_total = coalesce(x.amount, 0) + coalesce(h.tax, 0) AND (o.tax_included OR coalesce(h.tax, 0) = 0))
		FROM orders o
		LEFT JOIN (SELECT order_id, sum(amount) AS amount FROM discount_allocation GROUP BY 1) a ON a.order_id = o.id
		LEFT JOIN (SELECT l.order_id, sum(t.amount) AS amount FROM tax_line t JOIN order_line l ON l.id = t.order_line_id GROUP BY 1) x ON x.order_id = o.id
		LEFT JOIN (SELECT order_id, sum(tax) AS tax FROM order_shipping_line GROUP BY 1) h ON h.order_id = o.id`) {
		t.Error("tổng của đơn không khớp các dòng")
	}
}

// Danh mục có thuế suất riêng, và shop gọi thuế là GST: mọi cách thêm hàng vào đơn đều phải theo.
func TestTaxOfCategory(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.taxIncluded(t, true)
	s.exec(t, `UPDATE tax_setting SET name = 'GST', rate_bps = 1900`)
	s.exec(t, `INSERT INTO category (id, name) OVERRIDING SYSTEM VALUE VALUES (70, 'Sách')`)
	s.exec(t, `UPDATE product SET category_id = 70 WHERE id = 2`)
	s.exec(t, `INSERT INTO tax_category_rate VALUES (70, 887.5)`)
	s.exec(t, `UPDATE product_variant SET price = 108875, oversell = true WHERE product_id = 2`)
	s.exec(t, `UPDATE product_variant SET price = 119000 WHERE product_id = 1`)
	book := get[int64](t, s, `SELECT min(id) FROM product_variant WHERE product_id = 2`)
	taxes := func(order int64, want string) {
		t.Helper()
		if got := s.row(t, `SELECT string_agg(concat_ws(' ', x.title, x.rate_bps::float, x.amount), ', ' ORDER BY l.id) FROM tax_line x JOIN order_line l ON l.id = x.order_line_id WHERE l.order_id = $1`, order); got != want {
			t.Errorf("thuế của đơn: %s, đúng ra %s", got, want)
		}
	}

	o := s.sell(t, 1, 1)
	taxes(o.order, "GST 1900 19000")
	must[int64](t)(s.AddItem(ctx, uuid.New().String(), o.order, book, 2, 0))
	taxes(o.order, "GST 1900 19000, GST 887.5 17750")
	ret := must[int64](t)(s.CreateReturn(ctx, uuid.New().String(), o.back(1, ExchangeItem{VariantID: book, Quantity: 1}), 0))
	must[int64](t)(s.ProcessReturn(ctx, uuid.New().String(), Receipt{ReturnID: ret, LocationID: 1}, 0))
	taxes(o.order, "GST 1900 19000, GST 887.5 17750, GST 887.5 8875")
	s.checkBooks(t)

	s.exec(t, `UPDATE tax_setting SET rate_bps = 0`)
	none := s.sell(t, book, 1)
	if got := s.row(t, `SELECT concat_ws(' ', tax_total, tax_rate(2)) FROM orders WHERE id = $1`, none.order); got != "0 0" {
		t.Errorf("shop không tính thuế: %s", got)
	}
}

func TestShippingStepsMatchSQL(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `INSERT INTO shipping_method (id, zone_id, name, rate_basis) OVERRIDING SYSTEM VALUE VALUES (9, 1, 'Theo tien hang', 'subtotal')`)
	s.exec(t, `INSERT INTO shipping_rate VALUES (9, 100000, 25000), (9, 300000, 12000), (9, 900000, NULL)`)
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	steps, err := loadShipping(ctx, tx, openCart, 1000000)
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range []int64{0, 1, 99999, 100000, 100001, 299999, 300000, 499999, 500000, 899999, 900000, 1000000} {
		var want int64
		if err := tx.QueryRow(ctx, `SELECT coalesce(sum(price * 10 + method_id), 0) FROM shipping_options($1, $2)`, openCart, m).Scan(&want); err != nil {
			t.Fatal(err)
		}
		var got int64
		for _, o := range shippingAt(steps, m) {
			got += o.Price*10 + o.MethodID
		}
		if got != want {
			t.Errorf("tiền hàng %d: Go %d, SQL %d", m, got, want)
		}
	}
}
