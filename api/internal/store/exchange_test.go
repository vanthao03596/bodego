package store

import (
	"context"
	"testing"
	"uuid"
)

// sold là một đơn đã trả đủ tiền và đã giao hết.
type sold struct {
	order, parcel, line int64
}

func (s *Store) sell(t *testing.T, variant, quantity int64) sold {
	t.Helper()
	ctx, id := context.Background(), s.cart(t, "x@example.com", 1, nil, [2]int64{variant, quantity})
	total := s.quote(t, id).Quote.Total
	order := must[int64](t)(first(s.Checkout(ctx, id, total)))
	if total > 0 {
		must[int64](t)(s.MarkAsPaid(ctx, ManualPayment{OrderID: order, Key: uuid.New().String()}))
	}
	parcel := must[int64](t)(s.Fulfill(ctx, uuid.New().String(), Shipment{FulfillmentOrderID: s.fulfillmentOrderOf(t, order)}, 0))
	return sold{order, parcel, s.lineOf(t, order)}
}

func (o sold) back(quantity int64, exchange ...ExchangeItem) NewReturn {
	return NewReturn{OrderID: o.order, Items: []ReturnItem{{FulfillmentID: o.parcel, FulfillmentOrderLineID: o.line, Quantity: quantity, Reason: "too_small"}}, Exchange: exchange}
}

func (s *Store) money(t *testing.T, order int64) string {
	t.Helper()
	return s.row(t, `SELECT concat_ws(' ', current_total, expected, balance) FROM order_balance WHERE order_id = $1`, order)
}

// stockL là tồn của áo L ở kho 2: bán được / đã giữ.
func (s *Store) stockL(t *testing.T) string {
	t.Helper()
	return s.row(t, `SELECT concat_ws('/', available, committed) FROM stock_level WHERE location_id = 2 AND inventory_item_id = 2`)
}

// Đổi M lấy L cùng giá thì không ai nợ ai, dù đơn được giảm 10%, chia không chẵn và trả làm nhiều lần.
func TestExchangeForTheSamePrice(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	for _, included := range []bool{true, false} {
		s.taxIncluded(t, included)
		s.exec(t, `UPDATE product_variant SET price = 99999 WHERE product_id = 1`)
		s.exec(t, `UPDATE tax_setting SET rate_bps = 800`)
		must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 2, 2, 7, "", 0))
		must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 2, 1, 7, "", 0))
		o := s.sell(t, 1, 7)
		total := s.money(t, o.order)
		// Giá và thuế hôm nay khác lúc mua: cả hai áo tăng như nhau nên khách không phải trả thêm.
		s.exec(t, `UPDATE product_variant SET price = price + 50000 WHERE product_id = 1`)
		s.exec(t, `UPDATE tax_setting SET rate_bps = 1000`)
		for i, n := range []int64{2, 1, 4} {
			back := o.back(n, ExchangeItem{VariantID: 2, Quantity: n})
			preview, err := s.PreviewReturn(ctx, back)
			if err != nil || preview.Returned != preview.Exchanged || preview.Returned == 0 || preview.Balance != 0 {
				t.Errorf("lần %d: xem trước %+v %v", i, preview, err)
			}
			ret := must[int64](t)(s.CreateReturn(ctx, uuid.New().String(), back, 0))
			if got := s.money(t, o.order); got != total {
				t.Errorf("lần %d: chờ hàng về mà tiền đã đổi: %s, lúc đầu %s", i, got, total)
			}
			must[int64](t)(s.ProcessReturn(ctx, uuid.New().String(), Receipt{ReturnID: ret, LocationID: 1}, 0))
			if got := s.money(t, o.order); got != total {
				t.Errorf("lần %d: %s, lúc đầu %s", i, got, total)
			}
		}
		if got := s.statuses(t, o.order) + " " + s.stockL(t); got != "paid partially_fulfilled returned 0/7" {
			t.Errorf("sau cùng: %s", got)
		}
		must[int64](t)(s.Fulfill(ctx, uuid.New().String(), Shipment{FulfillmentOrderID: get[int64](t, s, `SELECT max(id) FROM fulfillment_order WHERE order_id = $1`, o.order)}, 0))
		s.checkBooks(t)
	}
}

func TestExchangePrices(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 2, 2, 10, "", 0))
	s.exec(t, `UPDATE product_variant SET price = 170000 WHERE id = 2`) // L đắt hơn M 20.000
	s.exec(t, `UPDATE product_variant SET price = 60000, oversell = true WHERE id = 3`)
	o := s.sell(t, 1, 2) // 2 áo M: 300.000 - 10% + 10% thuế = 297.000
	for _, c := range []struct {
		name     string
		back     NewReturn
		want     Settlement
		exchange string
	}{
		{"loại đắt hơn: chỉ thu phần chênh", o.back(1, ExchangeItem{2, 1, 0}), Settlement{148500, 0, 170500, 0, -22000}, "1x170000-15000 keeps"},
		{"nhiều hơn số trả lại: phần dư theo giá hôm nay", o.back(1, ExchangeItem{2, 3, 0}), Settlement{148500, 0, 170500 + 374000, 0, -396000}, "1x170000-15000 keeps, 2x170000-0"},
		{"hai món cùng giữ giá của hai áo trả lại", o.back(2, ExchangeItem{1, 1, 0}, ExchangeItem{2, 1, 0}), Settlement{297000, 0, 319000, 0, -22000}, "1x150000-15000 keeps, 1x170000-15000 keeps"},
		{"sản phẩm khác: giá hôm nay, trả lại tiền thừa", o.back(1, ExchangeItem{3, 2, 0}), Settlement{148500, 0, 132000, 0, 16500}, "2x60000-0"},
		{"nhân viên giảm thêm", o.back(1, ExchangeItem{3, 2, 20000}), Settlement{148500, 0, 110000, 0, 38500}, "2x60000-20000"},
		{"giảm thêm trên món giữ giá", o.back(1, ExchangeItem{2, 1, 20000}), Settlement{148500, 0, 148500, 0, 0}, "1x170000-35000 keeps"},
	} {
		got := must[Settlement](t)(s.PreviewReturn(ctx, c.back))
		if got != c.want {
			t.Errorf("%s: %+v, muốn %+v", c.name, got, c.want)
		}
		back := c.back
		back.Requested = true
		id := must[int64](t)(s.CreateReturn(ctx, uuid.New().String(), back, 0))
		if got := s.row(t, `SELECT string_agg(concat(quantity, 'x', unit_price, '-', kept_discount + extra_discount, CASE WHEN replaces_line_id IS NOT NULL THEN ' keeps' END), ', ' ORDER BY id)
			FROM exchange_line WHERE return_id = $1`, id); got != c.exchange {
			t.Errorf("%s: %s, muốn %s", c.name, got, c.exchange)
		}
		if err := s.DeclineReturn(ctx, id, "", 0); err != nil {
			t.Fatal(err)
		}
	}
	if n := get[int](t, s, `SELECT count(*) FROM order_return WHERE status <> 'declined' AND order_id = $1`, o.order); n != 0 {
		t.Errorf("xem trước mà để lại %d phiếu", n)
	}

	withFees := o.back(1, ExchangeItem{2, 1, 0})
	withFees.Items[0].RestockingFee, withFees.ShippingFee = 5000, 30000
	if got := must[Settlement](t)(s.PreviewReturn(ctx, withFees)); got != (Settlement{148500, 35000, 170500, 0, -57000}) {
		t.Errorf("có phí: %+v", got)
	}
	for _, c := range []struct {
		name string
		back NewReturn
		want string
	}{
		{"hết hàng", o.back(1, ExchangeItem{2, 11, 0}), "OUT_OF_STOCK"},
		{"giảm quá giá", o.back(1, ExchangeItem{3, 1, 60001}), "EXCHANGE_DISCOUNT_TOO_BIG"},
		{"không có món này", o.back(1, ExchangeItem{99, 1, 0}), "ITEM_UNAVAILABLE"},
		{"số lượng 0", o.back(1, ExchangeItem{2, 0, 0}), "QUANTITY_INVALID"},
	} {
		if _, err := s.CreateReturn(ctx, uuid.New().String(), c.back, 0); code(err) != c.want {
			t.Errorf("%s: %v, muốn %s", c.name, err, c.want)
		}
	}
	// Ngừng bán vẫn đổi được size, nhưng không lấy thêm.
	s.exec(t, `UPDATE product SET status = 'archived' WHERE id = 1`)
	must[Settlement](t)(s.PreviewReturn(ctx, o.back(1, ExchangeItem{2, 1, 0})))
	if _, err := s.PreviewReturn(ctx, o.back(1, ExchangeItem{2, 2, 0})); code(err) != "ITEM_UNAVAILABLE" {
		t.Errorf("lấy thêm món đã ngừng bán: %v", err)
	}
	s.checkBooks(t)
}

// Áo M được tặng, đổi lấy L đắt hơn 20.000: phần chênh vẫn chịu thuế như mọi món khác.
func TestExchangeOfAFreeItem(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 2, 2, 1, "", 0))
	s.exec(t, `UPDATE product_variant SET price = 170000 WHERE id = 2`)
	s.exec(t, `UPDATE discount SET value = 10000, min_subtotal = NULL WHERE id = 2`)
	o := s.sell(t, 1, 1)
	if got := must[Settlement](t)(s.PreviewReturn(ctx, o.back(1, ExchangeItem{2, 1, 0}))); got.Exchanged != 22_000 {
		t.Errorf("%+v", got)
	}
}

func TestExchangeHoldsStock(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 2, 2, 1, "", 0))
	o := s.sell(t, 1, 2)
	back := o.back(1, ExchangeItem{VariantID: 2, Quantity: 1})
	check := func(what, want string) {
		t.Helper()
		if got := s.stockL(t); got != want {
			t.Errorf("%s: %s, muốn %s", what, got, want)
		}
	}
	back.Requested = true
	asked := must[int64](t)(s.CreateReturn(ctx, uuid.New().String(), back, 0))
	check("khách mới xin", "1/0")
	if err := s.ApproveReturn(ctx, asked, nil, 0); err != nil {
		t.Fatal(err)
	}
	check("đã duyệt", "0/1")
	back.Requested = false
	if _, err := s.CreateReturn(ctx, uuid.New().String(), back, 0); code(err) != "OUT_OF_STOCK" {
		t.Errorf("áo cuối đã giữ cho phiếu khác: %v", err)
	}
	if err := s.ChangeExchange(ctx, asked, []ExchangeItem{{VariantID: 1, Quantity: 1}}, 0); err != nil {
		t.Fatal(err)
	}
	check("khách đổi ý lấy M", "1/0")
	if err := s.ChangeExchange(ctx, asked, []ExchangeItem{{VariantID: 2, Quantity: 2}}, 0); code(err) != "OUT_OF_STOCK" {
		t.Errorf("lấy hai áo L: %v", err)
	}
	if err := s.ChangeExchange(ctx, asked, []ExchangeItem{{VariantID: 2, Quantity: 1}}, 0); err != nil {
		t.Fatal(err)
	}
	check("lấy L lại", "0/1")
	if err := s.CloseReturn(ctx, asked, 0); err != nil {
		t.Fatal(err)
	}
	check("khách không gửi về", "1/0")
	if err := s.ChangeExchange(ctx, asked, nil, 0); code(err) != "RETURN_NOT_OPEN" {
		t.Errorf("sửa phiếu đã đóng: %v", err)
	}
	s.checkBooks(t)
}

// Gửi hàng đổi trước: khách không bị đòi tiền món mới, trừ khi cuối cùng không gửi món cũ về.
func TestExchangeSentFirst(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 2, 2, 5, "", 0))
	s.exec(t, `UPDATE product_variant SET price = 170000 WHERE id = 2`)
	check := func(what string, order int64, want string) {
		t.Helper()
		if got := s.money(t, order) + " " + s.statuses(t, order); got != want {
			t.Errorf("%s: %s, muốn %s", what, got, want)
		}
	}
	o := s.sell(t, 1, 2)
	ret := must[int64](t)(s.CreateReturn(ctx, uuid.New().String(), o.back(2, ExchangeItem{VariantID: 2, Quantity: 2}), 0))
	for range 2 { // bấm hai lần
		if err := s.SendExchange(ctx, ret, 0); err != nil {
			t.Fatal(err)
		}
	}
	// Hai áo cũ 297.000, hai áo mới 341.000: chỉ thu 44.000.
	check("gửi trước", o.order, "638000 297000 -44000 partially_paid partially_fulfilled in_progress")
	if err := s.ChangeExchange(ctx, ret, nil, 0); code(err) != "EXCHANGE_SENT" {
		t.Errorf("sửa hàng đổi đã gửi: %v", err)
	}
	must[int64](t)(s.MarkAsPaid(ctx, ManualPayment{OrderID: o.order, Key: uuid.New().String(), Amount: 44000}))
	line := get[int64](t, s, `SELECT id FROM return_line WHERE return_id = $1`, ret)
	one := Receipt{ReturnID: ret, LocationID: 1, Items: []ReceivedItem{{ReturnLineID: line, Quantity: 1, Restock: true}}}
	if got := must[Settlement](t)(s.PreviewReceipt(ctx, one)); got != (Settlement{148500, 0, 341000, 148500, 0}) {
		t.Errorf("xem trước khi một áo về: %+v", got)
	}
	must[int64](t)(s.ProcessReturn(ctx, uuid.New().String(), one, 0))
	check("một áo về", o.order, "489500 148500 0 paid partially_fulfilled in_progress")
	if err := s.CloseReturn(ctx, ret, 0); err != nil {
		t.Fatal(err)
	}
	check("áo kia không về nữa", o.order, "489500 0 -148500 partially_paid partially_fulfilled returned")
	s.checkBooks(t)

	// Hàng đổi rẻ hơn thì chưa nợ khách gì cho tới khi hàng cũ về.
	s.exec(t, `UPDATE product_variant SET price = 60000 WHERE id = 3`)
	o = s.sell(t, 1, 1)
	ret = must[int64](t)(s.CreateReturn(ctx, uuid.New().String(), o.back(1, ExchangeItem{VariantID: 3, Quantity: 1}), 0))
	if err := s.SendExchange(ctx, ret, 0); err != nil {
		t.Fatal(err)
	}
	check("món rẻ hơn", o.order, "231000 66000 0 paid partially_fulfilled in_progress")
	must[int64](t)(s.ProcessReturn(ctx, uuid.New().String(), Receipt{ReturnID: ret, LocationID: 1}, 0))
	check("hàng cũ về", o.order, "66000 0 99000 paid partially_fulfilled returned")
	s.checkBooks(t)
}

func TestReceiveExchangeAndRefundAtOnce(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `UPDATE product_variant SET price = 60000 WHERE id = 3`)
	o := s.sell(t, 1, 2)
	ret := must[int64](t)(s.CreateReturn(ctx, uuid.New().String(), o.back(2, ExchangeItem{VariantID: 3, Quantity: 1, Discount: 10000}), 0))
	line := get[int64](t, s, `SELECT id FROM return_line WHERE return_id = $1`, ret)
	receive := Receipt{ReturnID: ret, LocationID: 1, Items: []ReceivedItem{{ReturnLineID: line, Quantity: 1, Restock: true}}}
	must[int64](t)(s.ProcessReturn(ctx, uuid.New().String(), receive, 0))
	if got := s.row(t, `SELECT count(*)::text FROM exchange_line WHERE order_line_id IS NOT NULL`); got != "0" {
		t.Error("mới về một áo, hàng đổi phải chờ")
	}
	// 297.000 cho hai áo, 55.000 cho món mới: 50.000 + 10% thuế.
	receive.Refund = 242001
	if _, err := s.ProcessReturn(ctx, uuid.New().String(), receive, 0); code(err) != "REFUND_CHANGED" {
		t.Errorf("hoàn sai số: %v", err)
	}
	receive.Refund = 242000
	key := uuid.New().String()
	for range 2 { // bấm hai lần
		must[int64](t)(s.ProcessReturn(ctx, key, receive, 0))
	}
	if got := s.money(t, o.order) + " " + s.statuses(t, o.order); got != "55000 0 0 partially_refunded partially_fulfilled returned" {
		t.Errorf("nhận, đổi và hoàn tiền: %s", got)
	}
	if got := s.row(t, `SELECT string_agg(title || ' ' || (SELECT sum(amount) FROM discount_allocation a WHERE a.order_id = d.order_id AND a.index = d.index), ', ' ORDER BY index) FROM discount_application d WHERE order_id = $1`, o.order); got != "Auto 10% order 30000, Giảm khi đổi hàng 10000" {
		t.Errorf("khuyến mãi: %s", got)
	}
	s.checkBooks(t)

	s.exec(t, `UPDATE regional_setting SET language = 'en'`)
	o = s.sell(t, 1, 1)
	ret = must[int64](t)(s.CreateReturn(ctx, uuid.New().String(), o.back(1, ExchangeItem{VariantID: 3, Quantity: 1, Discount: 10000}), 0))
	if err := s.SendExchange(ctx, ret, 0); err != nil {
		t.Fatal(err)
	}
	if got := s.row(t, `SELECT title FROM discount_application WHERE order_id = $1 ORDER BY index DESC LIMIT 1`, o.order); got != "Exchange discount" {
		t.Errorf("khuyến mãi ở cửa hàng nói tiếng Anh: %s", got)
	}
}

// Đã đền bù cho đơn thì đổi hàng không làm khách mất khoản đó.
func TestExchangeAfterGoodwill(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 2, 2, 5, "", 0))
	o := s.sell(t, 1, 1)
	must[int64](t)(s.RefundPayment(ctx, uuid.New().String(), Refund{OrderID: o.order, Amount: 50000}, 0))
	ret := must[int64](t)(s.CreateReturn(ctx, uuid.New().String(), o.back(1, ExchangeItem{VariantID: 2, Quantity: 1}), 0))
	must[int64](t)(s.ProcessReturn(ctx, uuid.New().String(), Receipt{ReturnID: ret, LocationID: 1}, 0))
	if got := s.money(t, o.order); got != "115000 0 0" {
		t.Errorf("đổi áo sau khi được đền bù 50.000: %s", got)
	}
	s.checkBooks(t)
}
