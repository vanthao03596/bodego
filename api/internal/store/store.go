// Package store đọc giỏ hàng từ Postgres, nhờ gói pricing tính giá, rồi đặt hàng bằng hàm place_order.
package store

import (
	"context"
	"encoding/json"
	"errors"
	"sort"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/pricing"
)

type Store struct {
	DB *pgxpool.Pool
	// Tell báo cho khách việc vừa làm với đơn. Được gọi trong chính giao dịch của việc đó: việc không thành thì
	// không báo gì. nil = không báo ai.
	Tell func(ctx context.Context, tx pgx.Tx, orderID int64) error
	// PayBack trả tiền qua cổng thanh toán cho những khoản hoàn vừa ghi trong giao dịch này, nếu tiền đã thu qua đó.
	// Cổng không trả được thì cũng không ghi. outside = nhân viên đã trả bằng cách khác. nil = không có cổng nào.
	PayBack func(ctx context.Context, tx pgx.Tx, orderID int64, outside bool) error
}

var (
	ErrCartNotFound  = errors.New("không có giỏ hàng này")
	ErrCartExpired   = errors.New("giỏ hàng đã hết hạn")
	ErrCartCompleted = errors.New("giỏ hàng đã thành đơn")
	ErrCartEmpty     = errors.New("giỏ hàng trống")
	// ErrTotalChanged: tổng tiền khác số khách đang thấy. Hiện báo giá mới để khách xác nhận lại.
	ErrTotalChanged = errors.New("tổng tiền đã thay đổi")
)

// OrderError là lỗi nghiệp vụ mà place_order hay mark_as_paid trả về, ví dụ OUT_OF_STOCK, NOTHING_DUE.
type OrderError struct{ Code, Detail string }

func (e *OrderError) Error() string { return e.Code + " " + e.Detail }

// MaxAutomatic là số chương trình tự động tối đa cùng chạy; nên chặn từ lúc người bán tạo chương trình.
const MaxAutomatic = 25

// Quote tính giá giỏ hàng theo dữ liệu hiện tại. Gọi mỗi khi giỏ, mã, địa chỉ hay cách giao thay đổi.
func (s *Store) Quote(ctx context.Context, cartID string) (*pricing.Result, error) {
	// Một ảnh chụp chung cho mọi câu đọc: giá, khuyến mãi và phí ship không lệch thời điểm nhau.
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	var in pricing.Input
	if err := tx.QueryRow(ctx, `SELECT sales_included FROM tax_setting`).Scan(&in.TaxIncluded); err != nil {
		return nil, err
	}
	c, err := loadCart(ctx, tx, cartID)
	if err != nil {
		return nil, err
	}
	in.ShippingMethodID, in.Manual = c.shippingMethodID, c.manual
	if in.Lines, err = loadLines(ctx, tx, cartID); err != nil {
		return nil, err
	}
	var repeated []pricing.CodeStatus
	if in.Discounts, repeated, err = loadDiscounts(ctx, tx, cartID, c); err != nil {
		return nil, err
	}
	var subtotal int64
	var delivered bool
	for _, l := range in.Lines {
		subtotal += l.UnitPrice * l.Quantity
		delivered = delivered || l.RequiresShipping
	}
	var steps []shippingStep
	if delivered {
		if steps, err = loadShipping(ctx, tx, cartID, subtotal); err != nil {
			return nil, err
		}
	}
	res, err := pricing.Calculate(in, func(merchandise int64) []pricing.ShippingOption { return shippingAt(steps, merchandise) })
	if err != nil {
		return nil, err
	}
	res.Codes = append(res.Codes, repeated...)
	return res, nil
}

// Checkout đặt hàng. seenTotal là tổng tiền khách đang thấy trên màn hình; đây là con số duy nhất
// nhận từ trình duyệt, và chỉ dùng để so sánh. Giỏ đã đặt rồi thì trả về đúng đơn cũ.
func (s *Store) Checkout(ctx context.Context, cartID string, seenTotal int64) (orderID int64, res *pricing.Result, err error) {
	return s.CheckoutDraft(ctx, cartID, seenTotal, 0)
}

// CheckoutDraft giống Checkout, cho đơn nháp mà nhân viên staffID đặt hộ khách. Đơn ghi lại người đặt đầu tiên.
func (s *Store) CheckoutDraft(ctx context.Context, cartID string, seenTotal, staffID int64) (orderID int64, res *pricing.Result, err error) {
	res, err = s.Quote(ctx, cartID)
	switch {
	case errors.Is(err, ErrCartCompleted):
		orderID, err = s.place(ctx, cartID, pricing.Quote{}, staffID)
		return orderID, nil, err
	case err != nil:
		return 0, nil, err
	case res.NeedsShipping:
		return 0, res, &OrderError{Code: "SHIPPING_REQUIRED"}
	case res.Quote.Total != seenTotal:
		return 0, res, ErrTotalChanged
	}
	// place_order chỉ xem có địa chỉ hay không, còn kiện hàng cần đủ các phần của địa chỉ ở nước đó mới tới nơi.
	var delivered bool
	var to address.Address
	if err := s.DB.QueryRow(ctx, `
		SELECT c.pickup_location_id IS NULL
		    AND EXISTS (SELECT 1 FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
		                WHERE l.cart_id = c.id AND i.requires_shipping),
		    coalesce(c.shipping_address, '{}')
		FROM cart c WHERE c.id = $1`, cartID).Scan(&delivered, &to); err != nil {
		return 0, res, err
	}
	if delivered && !to.Complete() {
		return 0, res, &OrderError{Code: "ADDRESS_REQUIRED"}
	}
	orderID, err = s.place(ctx, cartID, res.Quote, staffID)
	return orderID, res, err
}

// AwaitsPayment is the SQL condition for an order o that has to be paid before it's shipped and
// isn't yet. Cash orders are paid on delivery or at the counter, so they never match. Neither does one that staff shipped
// without the money, also after they cancelled that parcel.
const AwaitsPayment = `(o.cancelled_at IS NULL AND o.closed_at IS NULL AND o.financial_status = 'pending'
	AND EXISTS (SELECT 1 FROM payment_transaction t WHERE t.order_id = o.id AND t.kind = 'sale' AND t.status = 'pending'
	            AND t.gateway NOT IN ('cod', 'cash', 'manual', 'other'))
	AND NOT EXISTS (SELECT 1 FROM fulfillment f WHERE f.order_id = o.id))`

// InStock says whether everything in the cart can be sent: each product as a whole from one location, or all of them from
// the one where the order is collected. The same test as in allocate_order.
func (s *Store) InStock(ctx context.Context, cartID string) (ok bool, err error) {
	err = s.DB.QueryRow(ctx, `
		WITH n AS (
		  SELECT v.inventory_item_id, sum(l.quantity) AS qty
		  FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
		  WHERE l.cart_id = $1 AND i.tracked GROUP BY v.inventory_item_id HAVING NOT bool_or(v.oversell))
		SELECT EXISTS (SELECT 1 FROM location) AND NOT EXISTS (SELECT 1 FROM n WHERE NOT EXISTS (
		  SELECT 1 FROM stock_level s JOIN cart c ON c.id = $1
		  WHERE s.inventory_item_id = n.inventory_item_id AND s.available >= n.qty AND s.location_id = coalesce(c.pickup_location_id, s.location_id)))`,
		cartID).Scan(&ok)
	return ok, err
}

// OneLocation says whether one location can send everything in the cart. Otherwise several send a part of it each.
func (s *Store) OneLocation(ctx context.Context, cartID string) (ok bool, err error) {
	err = s.DB.QueryRow(ctx, `
		WITH n AS (
		  SELECT v.inventory_item_id, sum(l.quantity) AS qty
		  FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
		  WHERE l.cart_id = $1 AND i.tracked GROUP BY v.inventory_item_id HAVING NOT bool_or(v.oversell))
		SELECT EXISTS (SELECT 1 FROM cart c JOIN location p ON p.id = coalesce(c.pickup_location_id, p.id)
		  WHERE c.id = $1 AND NOT EXISTS (
		    SELECT 1 FROM n LEFT JOIN stock_level s ON s.location_id = p.id AND s.inventory_item_id = n.inventory_item_id
		    WHERE coalesce(s.available, 0) < n.qty))`, cartID).Scan(&ok)
	return ok, err
}

func (s *Store) place(ctx context.Context, cartID string, q pricing.Quote, staffID int64) (id int64, err error) {
	err = pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		if err := tx.QueryRow(ctx, `SELECT place_order($1, $2)`, cartID, q).Scan(&id); err != nil {
			return err
		}
		if err := s.tell(ctx, tx, id); err != nil || staffID == 0 {
			return err
		}
		// Chỉ đơn nháp: giỏ khách tự đặt không tính cho nhân viên nào.
		_, err := tx.Exec(ctx, `
			WITH made AS (
			  UPDATE orders o SET staff_id = u.id, staff_name = u.name FROM users u, cart c
			   WHERE o.id = $1 AND o.staff_id IS NULL AND u.id = $2 AND c.id = o.cart_id AND c.draft
			  RETURNING o.id, o.staff_id)
			INSERT INTO order_event (order_id, type, actor_id) SELECT id, 'order_created_in_admin', staff_id FROM made`, id, staffID)
		return err
	})
	return id, businessError(err)
}

func (s *Store) tell(ctx context.Context, tx pgx.Tx, orderID int64) error {
	if s.Tell == nil {
		return nil
	}
	return s.Tell(ctx, tx, orderID)
}

func (s *Store) payBack(ctx context.Context, tx pgx.Tx, orderID int64, outside bool) error {
	if s.PayBack == nil {
		return nil
	}
	return s.PayBack(ctx, tx, orderID, outside)
}

// businessError đổi lỗi RAISE EXCEPTION của các hàm SQL thành *OrderError.
func businessError(err error) error {
	var pe *pgconn.PgError
	if errors.As(err, &pe) && pe.Code == "P0001" {
		return &OrderError{Code: pe.Message, Detail: pe.Detail}
	}
	return err
}

type cart struct {
	shippingMethodID int64
	customerID       *int64
	manual           pricing.ManualDiscount
}

func loadCart(ctx context.Context, tx pgx.Tx, id string) (c cart, err error) {
	var status string
	var blocked bool
	// Tìm khách giống hệt cách place_order tìm. Khách bị chặn thì chỉ đơn nháp báo ngay cho nhân viên: giỏ trên website
	// vẫn phải mở được để sửa số điện thoại gõ nhầm, và place_order chặn khi đặt.
	err = tx.QueryRow(ctx, `
		SELECT c.status, coalesce(c.shipping_method_id, 0), k.id, c.draft AND coalesce(k.state = 'disabled', false),
		       coalesce(c.discount_type, ''), coalesce(c.discount_value, 0)
		FROM cart c LEFT JOIN customer k ON k.id = coalesce(c.customer_id, find_customer(c.email, c.phone))
		WHERE c.id = $1`, id).Scan(&status, &c.shippingMethodID, &c.customerID, &blocked, &c.manual.ValueType, &c.manual.Value)
	var pe *pgconn.PgError
	switch {
	case errors.Is(err, pgx.ErrNoRows), errors.As(err, &pe) && pe.Code == "22P02": // không phải uuid
		return c, ErrCartNotFound
	case err != nil:
		return c, err
	case status == "completed":
		return c, ErrCartCompleted
	case status != "active":
		return c, ErrCartExpired
	case blocked:
		return c, &OrderError{Code: "CUSTOMER_BLOCKED"}
	}
	return c, nil
}

func loadLines(ctx context.Context, tx pgx.Tx, cartID string) ([]pricing.Line, error) {
	// Bậc giá theo số lượng tính trên tổng số cùng variant trong giỏ, như place_order.
	rows, err := tx.Query(ctx, `
		SELECT l.id, l.variant_id, v.product_id, l.quantity,
		       variant_price(l.variant_id, sum(l.quantity) OVER (PARTITION BY l.variant_id), c.currency, c.channel_id, c.customer_id),
		       v.taxable, tax_rate(p.id), i.requires_shipping AND c.pickup_location_id IS NULL, p.status = 'active' AND on_channel(p.id, c.channel_id),
		       ARRAY(SELECT collection_id FROM collection_product WHERE product_id = p.id),
		       coalesce(l.discount_type, ''), coalesce(l.discount_value, 0)
		FROM cart_line l
		JOIN cart c ON c.id = l.cart_id
		JOIN product_variant v ON v.id = l.variant_id
		JOIN product p ON p.id = v.product_id
		JOIN inventory_item i ON i.id = v.inventory_item_id
		WHERE l.cart_id = $1 ORDER BY l.id`, cartID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var lines []pricing.Line
	var gone []int64
	for rows.Next() {
		var l pricing.Line
		var onSale bool
		if err := rows.Scan(&l.ID, &l.VariantID, &l.ProductID, &l.Quantity, &l.UnitPrice, &l.Taxable, &l.TaxRateBps, &l.RequiresShipping, &onSale, &l.CollectionIDs,
			&l.Manual.ValueType, &l.Manual.Value); err != nil {
			return nil, err
		}
		if !onSale {
			gone = append(gone, l.ID)
		}
		lines = append(lines, l)
	}
	switch {
	case rows.Err() != nil:
		return nil, rows.Err()
	case len(lines) == 0:
		return nil, ErrCartEmpty
	case len(gone) > 0:
		detail, _ := json.Marshal(map[string][]int64{"cart_line_ids": gone})
		return nil, &OrderError{Code: "ITEM_UNAVAILABLE", Detail: string(detail)}
	}
	return lines, nil
}

// loadDiscounts lấy các mã trong giỏ và mọi chương trình tự động đang chạy.
// repeated là các mã thuộc cùng một chương trình với mã đã có: chỉ tính một lần.
func loadDiscounts(ctx context.Context, tx pgx.Tx, cartID string, c cart) (ds []pricing.Discount, repeated []pricing.CodeStatus, err error) {
	rows, err := tx.Query(ctx, `
		WITH picked AS (
		  SELECT k.discount_id, k.code, k.id AS ord FROM cart_discount_code x JOIN discount_code k ON k.id = x.discount_code_id WHERE x.cart_id = $1
		  UNION ALL
		  (SELECT id, '', NULL FROM discount
		   WHERE method = 'automatic' AND starts_at <= now() AND (ends_at IS NULL OR ends_at > now()) ORDER BY id LIMIT $3)
		)
		SELECT d.id, k.code, d.kind, d.value_type, d.value, d.per_item, coalesce(d.max_discount, 0),
		       coalesce(d.min_subtotal, 0), coalesce(d.min_quantity, 0), d.max_shipping_price,
		       coalesce(d.buys_quantity, 0), coalesce(d.gets_quantity, 0), coalesce(d.uses_per_order, 0),
		       d.combines_product, d.combines_order, d.combines_shipping,
		       CASE WHEN now() < d.starts_at THEN 'NOT_STARTED'
		            WHEN now() >= d.ends_at THEN 'EXPIRED'
		            WHEN d.used_count >= d.usage_limit THEN 'USAGE_LIMIT'
		            WHEN g.restricted AND NOT g.member THEN 'NOT_FOR_CUSTOMER'
		            WHEN d.once_per_customer AND discount_used_by(d.id, $2, c.email, c.phone) THEN 'ALREADY_USED'
		            ELSE '' END,
		       d.buys_all, t.buys_products, t.buys_variants, t.buys_collections,
		       d.gets_all, t.gets_products, t.gets_variants, t.gets_collections
		FROM picked k
		JOIN discount d ON d.id = k.discount_id
		JOIN cart c ON c.id = $1
		CROSS JOIN LATERAL (
		  SELECT count(*) > 0 AS restricted, coalesce(bool_or(customer_in_group($2, group_id)), false) AS member
		  FROM discount_customer_group WHERE discount_id = d.id) g
		CROSS JOIN LATERAL (
		  SELECT coalesce(array_agg(product_id)    FILTER (WHERE role = 'buys' AND product_id    IS NOT NULL), '{}') AS buys_products,
		         coalesce(array_agg(variant_id)    FILTER (WHERE role = 'buys' AND variant_id    IS NOT NULL), '{}') AS buys_variants,
		         coalesce(array_agg(collection_id) FILTER (WHERE role = 'buys' AND collection_id IS NOT NULL), '{}') AS buys_collections,
		         coalesce(array_agg(product_id)    FILTER (WHERE role = 'gets' AND product_id    IS NOT NULL), '{}') AS gets_products,
		         coalesce(array_agg(variant_id)    FILTER (WHERE role = 'gets' AND variant_id    IS NOT NULL), '{}') AS gets_variants,
		         coalesce(array_agg(collection_id) FILTER (WHERE role = 'gets' AND collection_id IS NOT NULL), '{}') AS gets_collections
		  FROM discount_target WHERE discount_id = d.id) t
		ORDER BY k.ord NULLS LAST, d.id`, cartID, c.customerID, MaxAutomatic)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()
	seen := map[int64]bool{}
	for rows.Next() {
		var d pricing.Discount
		if err := rows.Scan(&d.ID, &d.Code, &d.Kind, &d.ValueType, &d.Value, &d.PerItem, &d.MaxDiscount,
			&d.MinSubtotal, &d.MinQuantity, &d.MaxShippingPrice,
			&d.BuysQuantity, &d.GetsQuantity, &d.UsesPerOrder,
			&d.CombinesProduct, &d.CombinesOrder, &d.CombinesShipping, &d.Blocked,
			&d.Buys.All, &d.Buys.ProductIDs, &d.Buys.VariantIDs, &d.Buys.CollectionIDs,
			&d.Gets.All, &d.Gets.ProductIDs, &d.Gets.VariantIDs, &d.Gets.CollectionIDs); err != nil {
			return nil, nil, err
		}
		if seen[d.ID] {
			repeated = append(repeated, pricing.CodeStatus{Code: d.Code, Reason: pricing.ReasonBetterChosen})
			continue
		}
		seen[d.ID] = true
		ds = append(ds, d)
	}
	return ds, repeated, rows.Err()
}

type shippingStep struct {
	from    int64
	options []pricing.ShippingOption
}

// loadShipping hỏi shipping_options() tại mọi mức tiền hàng có thể làm phí ship đổi (ngưỡng miễn phí, bậc theo
// tiền hàng), trong một câu truy vấn. Luật phí ship nhờ vậy chỉ nằm ở một chỗ là hàm SQL.
func loadShipping(ctx context.Context, tx pgx.Tx, cartID string, subtotal int64) ([]shippingStep, error) {
	rows, err := tx.Query(ctx, `
		WITH point AS (
		  SELECT 0::bigint AS m
		  UNION SELECT free_from FROM shipping_method WHERE active AND free_from BETWEEN 1 AND $2
		  UNION SELECT r.from_value FROM shipping_rate r JOIN shipping_method s ON s.id = r.method_id
		        WHERE s.active AND s.rate_basis = 'subtotal' AND r.from_value <= $2
		)
		SELECT p.m, coalesce(o.method_id, 0), coalesce(o.name, ''), coalesce(o.price, 0), o.min_days, o.max_days
		FROM point p LEFT JOIN LATERAL shipping_options($1, p.m) o ON true
		ORDER BY p.m, o.price, o.method_id`, cartID, subtotal)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var steps []shippingStep
	for rows.Next() {
		var from int64
		var o pricing.ShippingOption
		if err := rows.Scan(&from, &o.MethodID, &o.Name, &o.Price, &o.MinDays, &o.MaxDays); err != nil {
			return nil, err
		}
		if len(steps) == 0 || steps[len(steps)-1].from != from {
			steps = append(steps, shippingStep{from: from})
		}
		if o.MethodID != 0 {
			last := &steps[len(steps)-1]
			last.options = append(last.options, o)
		}
	}
	return steps, rows.Err()
}

func shippingAt(steps []shippingStep, merchandise int64) []pricing.ShippingOption {
	i := sort.Search(len(steps), func(i int) bool { return steps[i].from > merchandise })
	return steps[i-1].options // luôn có bậc 0
}
