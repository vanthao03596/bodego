-- +goose Up
-- Hàm đặt hàng: biến một giỏ thành đơn, trong đúng một transaction.
-- Chạy sau ecommerce_schema.sql.
--
-- Ứng dụng tính giá, giảm giá, thuế rồi gửi báo giá (quote) mà khách đang thấy.
-- Hàm kiểm tra lại với dữ liệu thật. Lệch là báo lỗi, không tự ý đổi giá.
-- Lấy đơn giá bằng variant_price(), phí ship bằng shipping_options(); cả hai nằm cuối ecommerce_schema.sql.
--
-- Ví dụ chạy được ngay với giỏ đang mở trong demo_data.sql:
--
--   SELECT place_order('c0000000-0000-4000-8000-000000000001', '{
--     "subtotal": 450000, "discount_total": 45000, "shipping_total": 0, "tax_total": 40500, "total": 445500,
--     "discounts": [ {"discount_id": 2, "code": null, "allocation": "across"} ],
--     "shipping": {"price": 0, "allocations": [0]},
--     "lines": [ {"cart_line_id": 2, "quantity": 2, "unit_price": 150000, "allocations": [30000], "tax_rate_bps": 1000, "tax": 27000},
--                {"cart_line_id": 3, "quantity": 1, "unit_price": 150000, "allocations": [15000], "tax_rate_bps": 1000, "tax": 13500} ]
--   }');
--
-- "allocations" là số tiền giảm, xếp theo đúng thứ tự của "discounts". Giảm phí ship thì ghi trong "shipping".
-- Giỏ không có món nào cần giao thì để "shipping": null và "shipping_total": 0.
-- Gọi lại với giỏ đã đặt thì trả về đúng đơn cũ, nên bấm hai lần không sinh hai đơn.
-- Lỗi có thể gặp: CART_NOT_FOUND, CART_EXPIRED, CONTACT_REQUIRED, ADDRESS_REQUIRED, SHIPPING_REQUIRED, CART_CHANGED,
--   ITEM_UNAVAILABLE, PRICE_CHANGED, SHIPPING_CHANGED, QUOTE_INVALID, DISCOUNT_UNAVAILABLE, OUT_OF_STOCK.
-- Với khuyến mãi, hàm kiểm tra thời hạn, giới hạn lượt và nhóm khách. Điều kiện giỏ hàng, số tiền giảm
-- và quy tắc cộng dồn thuộc bộ tính giá của ứng dụng, nên quote phải do server tạo, không nhận từ trình duyệt.
-- Đơn được tạo với giao dịch "pending". Thu được tiền (COD, chuyển khoản) thì gọi mark_as_paid.
-- Thanh toán qua cổng cần thêm bước chờ xác nhận từ cổng.

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION place_order(p_cart_id uuid, p_quote jsonb) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
  c             cart;
  d             discount;
  r             record;
  v_order_id    bigint;
  v_line_id     bigint;
  v_fo_id       bigint;
  v_customer_id bigint;
  v_location_id bigint;
  v_contact     text;
  v_detail      jsonb;
  v_subtotal    bigint;
  v_discount    bigint;
  v_tax         bigint;
  v_needs_ship  boolean;
  v_ship_price  bigint := 0;
  v_ship_name   text;
  v_ship_off    bigint;
  v_ship_id     bigint;
BEGIN
  -- 1. Khoá giỏ. Lần bấm thứ hai phải đợi ở đây, rồi thấy giỏ đã hoàn tất.
  SELECT * INTO c FROM cart WHERE id = p_cart_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'CART_NOT_FOUND'; END IF;
  IF c.status = 'completed' THEN
    RETURN (SELECT id FROM orders WHERE cart_id = c.id);
  END IF;
  IF c.status <> 'active' THEN RAISE EXCEPTION 'CART_EXPIRED'; END IF;
  PERFORM 1 FROM cart_line WHERE cart_id = c.id ORDER BY id FOR UPDATE;

  v_contact := coalesce(lower(c.email), c.phone);
  IF v_contact IS NULL THEN RAISE EXCEPTION 'CONTACT_REQUIRED'; END IF;

  -- 2. Báo giá phải khớp giỏ: đủ dòng, đúng số lượng (giỏ có thể đã sửa ở tab khác)
  IF NOT EXISTS (SELECT 1 FROM cart_line WHERE cart_id = c.id) OR EXISTS (
    SELECT 1
    FROM (SELECT id, quantity FROM cart_line WHERE cart_id = c.id) l
    FULL JOIN jsonb_to_recordset(p_quote->'lines') AS q(cart_line_id bigint, quantity int) ON q.cart_line_id = l.id
    WHERE l.quantity IS DISTINCT FROM q.quantity
  ) THEN RAISE EXCEPTION 'CART_CHANGED'; END IF;

  IF EXISTS (SELECT 1 FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN product p ON p.id = v.product_id
             WHERE l.cart_id = c.id AND p.status <> 'active') THEN RAISE EXCEPTION 'ITEM_UNAVAILABLE'; END IF;
  SELECT bool_or(i.requires_shipping) INTO v_needs_ship
  FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
  WHERE l.cart_id = c.id;
  IF v_needs_ship AND c.shipping_address IS NULL THEN RAISE EXCEPTION 'ADDRESS_REQUIRED'; END IF;
  IF v_needs_ship AND c.shipping_method_id IS NULL THEN RAISE EXCEPTION 'SHIPPING_REQUIRED'; END IF;

  -- 3. Giá khách đang thấy phải là giá hiện tại. Bậc số lượng tính trên tổng số cùng variant trong giỏ.
  --    Bảng giá theo nhóm chỉ áp cho khách đã đăng nhập (cart.customer_id), không suy từ email gõ vào.
  SELECT jsonb_agg(jsonb_build_object('cart_line_id', l.id, 'old', q.unit_price, 'new', l.price)) INTO v_detail
  FROM (SELECT id, variant_price(variant_id, sum(quantity) OVER (PARTITION BY variant_id), c.currency, c.channel_id, c.customer_id) AS price
        FROM cart_line WHERE cart_id = c.id) l
  JOIN jsonb_to_recordset(p_quote->'lines') AS q(cart_line_id bigint, unit_price bigint) ON q.cart_line_id = l.id
  WHERE l.price IS DISTINCT FROM q.unit_price;
  IF v_detail IS NOT NULL THEN RAISE EXCEPTION 'PRICE_CHANGED' USING DETAIL = v_detail::text; END IF;

  -- 4. Cộng lại từ từng dòng, không tin số tổng gửi lên
  SELECT sum(q.unit_price * q.quantity), coalesce(sum(a.amount), 0), sum(q.tax)
    INTO v_subtotal, v_discount, v_tax
  FROM jsonb_to_recordset(p_quote->'lines') AS q(quantity int, unit_price bigint, tax bigint, allocations jsonb)
  CROSS JOIN LATERAL (SELECT sum(x::bigint) AS amount FROM jsonb_array_elements_text(q.allocations) x) a;

  IF v_needs_ship THEN                         -- phí ship tính lại theo tiền hàng sau giảm giá
    SELECT o.price, o.name INTO v_ship_price, v_ship_name
    FROM shipping_options(c.id, v_subtotal - v_discount) o WHERE o.method_id = c.shipping_method_id;
    IF v_ship_price IS DISTINCT FROM (p_quote->'shipping'->>'price')::bigint THEN
      RAISE EXCEPTION 'SHIPPING_CHANGED' USING DETAIL = jsonb_build_object('old', p_quote->'shipping'->'price', 'new', v_ship_price)::text;
    END IF;
  END IF;
  SELECT coalesce(sum(x::bigint), 0) INTO v_ship_off
  FROM jsonb_array_elements_text(CASE WHEN v_needs_ship THEN p_quote->'shipping'->'allocations' END) x;

  IF (v_subtotal, v_discount + v_ship_off, v_ship_price, v_tax, v_subtotal - v_discount - v_ship_off + v_ship_price + v_tax)
     IS DISTINCT FROM ((p_quote->>'subtotal')::bigint, (p_quote->>'discount_total')::bigint, (p_quote->>'shipping_total')::bigint,
                       (p_quote->>'tax_total')::bigint, (p_quote->>'total')::bigint)
     OR EXISTS (
       SELECT 1
       FROM (SELECT unit_price * quantity AS gross, coalesce(tax, -1) AS tax, allocations
             FROM jsonb_to_recordset(p_quote->'lines') AS q(quantity int, unit_price bigint, tax bigint, allocations jsonb)
             UNION ALL
             SELECT v_ship_price, 0, p_quote->'shipping'->'allocations' WHERE v_needs_ship) q
       WHERE q.tax < 0
          OR jsonb_array_length(q.allocations) IS DISTINCT FROM jsonb_array_length(p_quote->'discounts')
          OR (SELECT coalesce(sum(x::bigint), 0) > q.gross OR coalesce(min(x::bigint), 0) < 0
              FROM jsonb_array_elements_text(q.allocations) x))
  THEN RAISE EXCEPTION 'QUOTE_INVALID'; END IF;

  -- 5. Khách hàng: tìm theo email (hoặc SĐT), chưa có thì tạo khách vãng lai
  v_customer_id := c.customer_id;
  IF v_customer_id IS NULL AND c.email IS NOT NULL THEN
    INSERT INTO customer (email, first_name, last_name)
    VALUES (lower(c.email), c.shipping_address->>'first_name', c.shipping_address->>'last_name')
    ON CONFLICT (lower(email)) DO UPDATE SET email = customer.email
    RETURNING id INTO v_customer_id;
  ELSIF v_customer_id IS NULL THEN
    INSERT INTO customer (phone, first_name, last_name)
    VALUES (c.phone, c.shipping_address->>'first_name', c.shipping_address->>'last_name')
    ON CONFLICT (phone) DO UPDATE SET phone = customer.phone
    RETURNING id INTO v_customer_id;
  END IF;
  IF c.shipping_address IS NOT NULL THEN
    INSERT INTO customer_address (customer_id, is_default, address)
    SELECT v_customer_id, true, c.shipping_address
    WHERE NOT EXISTS (SELECT 1 FROM customer_address WHERE customer_id = v_customer_id)
    ON CONFLICT DO NOTHING;
  END IF;

  -- Mã dành cho nhóm khách: xét TRƯỚC khi tạo đơn, kẻo chính đơn này bị tính là "đã từng mua"
  SELECT jsonb_agg(jsonb_build_object('discount_id', x.discount_id)) INTO v_detail
  FROM (SELECT g.discount_id
        FROM jsonb_to_recordset(p_quote->'discounts') AS q(discount_id bigint)
        JOIN discount_customer_group g ON g.discount_id = q.discount_id
        GROUP BY g.discount_id HAVING NOT bool_or(customer_in_group(v_customer_id, g.group_id))) x;
  IF v_detail IS NOT NULL THEN RAISE EXCEPTION 'DISCOUNT_UNAVAILABLE' USING DETAIL = v_detail::text; END IF;

  -- 6. Đơn và các bản chụp
  INSERT INTO orders (number, customer_id, cart_id, channel_id, email, phone, currency, subtotal, discount_total,
                      shipping_total, tax_total, shipping_address, billing_address)
  VALUES ('#' || nextval('order_number_seq'), v_customer_id, c.id, c.channel_id, c.email, c.phone, c.currency, v_subtotal,
          v_discount + v_ship_off, v_ship_price, v_tax, c.shipping_address, coalesce(c.billing_address, c.shipping_address))
  RETURNING id INTO v_order_id;
  IF v_needs_ship THEN
    INSERT INTO order_shipping_line (order_id, shipping_method_id, title, price)
    VALUES (v_order_id, c.shipping_method_id, v_ship_name, v_ship_price) RETURNING id INTO v_ship_id;
  END IF;

  -- 7. Khuyến mãi: khoá dòng discount chỉ khi có giới hạn lượt, để chương trình đại trà không thành nút cổ chai
  FOR r IN SELECT q.discount_id, q.code, q.allocation, (ord - 1)::smallint AS idx
           FROM ROWS FROM (jsonb_to_recordset(p_quote->'discounts') AS (discount_id bigint, code text, allocation text))
                WITH ORDINALITY AS q(discount_id, code, allocation, ord)
           ORDER BY q.discount_id
  LOOP
    UPDATE discount SET used_count = used_count + 1
     WHERE id = r.discount_id AND (usage_limit IS NOT NULL OR once_per_customer);
    SELECT * INTO d FROM discount WHERE id = r.discount_id;
    IF NOT FOUND OR now() < d.starts_at OR now() >= d.ends_at
       OR d.used_count > d.usage_limit
       OR (d.once_per_customer AND EXISTS (SELECT 1 FROM discount_redemption
                                           WHERE discount_id = d.id AND customer_key = v_contact))
    THEN RAISE EXCEPTION 'DISCOUNT_UNAVAILABLE' USING DETAIL = jsonb_build_object('discount_id', r.discount_id)::text; END IF;
    INSERT INTO discount_application (order_id, index, discount_id, code, title, value_type, value, allocation, target)
    VALUES (v_order_id, r.idx, d.id, r.code, d.title, d.value_type, d.value, r.allocation,
            CASE d.class WHEN 'shipping' THEN 'shipping_line' ELSE 'line_item' END);
    INSERT INTO discount_redemption (discount_id, order_id, customer_key) VALUES (d.id, v_order_id, v_contact);
  END LOOP;

  -- Mã giảm tiền hàng không được trừ vào phí ship, và ngược lại
  IF EXISTS (SELECT 1 FROM discount_application a WHERE a.order_id = v_order_id AND CASE a.target
               WHEN 'line_item' THEN (p_quote->'shipping'->'allocations'->>a.index::int)::bigint > 0
               ELSE EXISTS (SELECT 1 FROM jsonb_array_elements(p_quote->'lines') x WHERE (x->'allocations'->>a.index::int)::bigint > 0) END)
  THEN RAISE EXCEPTION 'QUOTE_INVALID'; END IF;
  INSERT INTO discount_allocation (order_id, shipping_line_id, index, amount)
  SELECT v_order_id, v_ship_id, a.index, (p_quote->'shipping'->'allocations'->>a.index::int)::bigint
  FROM discount_application a WHERE a.order_id = v_order_id AND a.target = 'shipping_line' AND v_ship_id IS NOT NULL;

  FOR r IN SELECT l.variant_id, l.quantity, l.properties, v.product_id, v.title AS variant_title, q.unit_price,
                  p.title, i.id AS inventory_item_id, i.sku, i.requires_shipping, q.allocations, q.tax_rate_bps, q.tax,
                  EXISTS (SELECT 1 FROM product_option o WHERE o.product_id = p.id) AS has_options
           FROM cart_line l
           JOIN product_variant v ON v.id = l.variant_id
           JOIN product p ON p.id = v.product_id
           JOIN inventory_item i ON i.id = v.inventory_item_id
           JOIN jsonb_to_recordset(p_quote->'lines') AS q(cart_line_id bigint, unit_price bigint, allocations jsonb, tax_rate_bps int, tax bigint)
             ON q.cart_line_id = l.id
           WHERE l.cart_id = c.id ORDER BY l.id
  LOOP
    INSERT INTO order_line (order_id, product_id, variant_id, inventory_item_id, title, variant_title, sku, unit_price, quantity, requires_shipping, properties)
    VALUES (v_order_id, r.product_id, r.variant_id, r.inventory_item_id, r.title, CASE WHEN r.has_options THEN r.variant_title END, r.sku,
            r.unit_price, r.quantity, r.requires_shipping, r.properties)
    RETURNING id INTO v_line_id;
    INSERT INTO discount_allocation (order_id, order_line_id, index, amount)
    SELECT v_order_id, v_line_id, a.index, (r.allocations->>a.index::int)::bigint
    FROM discount_application a WHERE a.order_id = v_order_id AND a.target = 'line_item';
    IF r.tax > 0 THEN
      INSERT INTO tax_line (order_line_id, title, rate_bps, amount) VALUES (v_line_id, 'VAT', r.tax_rate_bps, r.tax);
    END IF;
  END LOOP;

  -- 8. Chọn kho đầu tiên đủ hàng cho cả đơn. Khoá theo cùng một thứ tự nên hai đơn không chờ chéo nhau.
  FOR r IN SELECT id FROM location ORDER BY priority, id LOOP
    PERFORM 1 FROM stock_level s
     WHERE s.location_id = r.id AND s.inventory_item_id IN (
       SELECT v.inventory_item_id FROM order_line ol JOIN product_variant v ON v.id = ol.variant_id WHERE ol.order_id = v_order_id)
     ORDER BY s.inventory_item_id FOR UPDATE;
    IF NOT EXISTS (
      SELECT 1
      FROM (SELECT v.inventory_item_id, bool_or(v.oversell) AS oversell, sum(ol.quantity) AS qty
            FROM order_line ol JOIN product_variant v ON v.id = ol.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
            WHERE ol.order_id = v_order_id AND i.tracked GROUP BY v.inventory_item_id) n
      LEFT JOIN stock_level s ON s.location_id = r.id AND s.inventory_item_id = n.inventory_item_id
      WHERE s.location_id IS NULL OR (NOT n.oversell AND s.available < n.qty)
    ) THEN v_location_id := r.id; EXIT; END IF;
  END LOOP;
  IF v_location_id IS NULL THEN RAISE EXCEPTION 'OUT_OF_STOCK'; END IF;

  WITH n AS (
    SELECT v.inventory_item_id, sum(ol.quantity)::int AS qty
    FROM order_line ol JOIN product_variant v ON v.id = ol.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
    WHERE ol.order_id = v_order_id AND i.tracked GROUP BY v.inventory_item_id
  ), s AS (
    UPDATE stock_level l SET available = l.available - n.qty, committed = l.committed + n.qty
    FROM n WHERE l.location_id = v_location_id AND l.inventory_item_id = n.inventory_item_id
    RETURNING l.inventory_item_id, l.available, l.committed, n.qty
  )
  INSERT INTO stock_movement (idempotency_key, location_id, inventory_item_id, state, delta, quantity_after, reason, reference_type, reference_id)
  SELECT c.id, v_location_id, s.inventory_item_id, m.state, m.delta, m.quantity_after, 'order_created', 'order', v_order_id
  FROM s, LATERAL (VALUES ('available', -s.qty, s.available), ('committed', s.qty, s.committed)) AS m(state, delta, quantity_after);

  -- 9. Việc cần giao: hàng cần vận chuyển và hàng không cần được tách riêng
  FOR r IN SELECT DISTINCT requires_shipping FROM order_line WHERE order_id = v_order_id ORDER BY 1 DESC LOOP
    INSERT INTO fulfillment_order (order_id, location_id, delivery_method)
    VALUES (v_order_id, v_location_id, CASE WHEN r.requires_shipping THEN 'shipping' ELSE 'none' END)
    RETURNING id INTO v_fo_id;
    INSERT INTO fulfillment_order_line (fulfillment_order_id, order_line_id, quantity, remaining_quantity)
    SELECT v_fo_id, id, quantity, quantity FROM order_line WHERE order_id = v_order_id AND requires_shipping = r.requires_shipping;
  END LOOP;

  -- 10. Thanh toán, sự kiện, đóng giỏ
  INSERT INTO payment_transaction (order_id, kind, status, gateway, amount, idempotency_key)
  SELECT id, 'sale', 'pending', coalesce(c.payment_method, 'manual'), total, c.id FROM orders WHERE id = v_order_id AND total > 0;
  PERFORM refresh_order_status(v_order_id);
  INSERT INTO order_event (order_id, type, payload) VALUES (v_order_id, 'order_placed', jsonb_build_object('cart_id', c.id));
  UPDATE cart SET status = 'completed', customer_id = v_customer_id, updated_at = now() WHERE id = c.id;
  RETURN v_order_id;
END $$;
-- +goose StatementEnd

-- Hàm ghi nhận tiền thu ngoài hệ thống: COD, chuyển khoản, tiền mặt. Tương đương nút "Mark as paid" của Shopify.
-- Chạy sau ecommerce_schema.sql.
--
-- Giao dịch cũ không bị sửa. Mỗi lần thu là một giao dịch "success" mới, trỏ về giao dịch "pending" lúc đặt hàng.
--
-- Ví dụ với đơn #1006 trong demo_data.sql (còn nợ 165.000đ), thu làm hai lần:
--
--   SELECT mark_as_paid(3, 'a0000000-0000-4000-8000-000000000001', 65000);                     -- đơn thành partially_paid
--   SELECT mark_as_paid(3, 'a0000000-0000-4000-8000-000000000002', p_gateway => 'bank_deposit'); -- thu nốt, đơn thành paid
--
-- p_idempotency_key: trang admin tạo một uuid khi MỞ hộp thoại thu tiền và gửi kèm khi bấm.
--   Gọi lại với cùng khoá thì trả về đúng giao dịch cũ, nên bấm hai lần không ghi hai lần tiền.
-- p_amount:  NULL = toàn bộ số còn nợ.
-- p_gateway: NULL = theo cách khách đã chọn lúc đặt hàng.
--
-- Lỗi có thể gặp: ORDER_NOT_FOUND, ORDER_CANCELLED, NOTHING_DUE (không còn nợ), AMOUNT_INVALID,
--   AMOUNT_EXCEEDS_BALANCE (DETAIL cho biết còn nợ bao nhiêu), IDEMPOTENCY_CONFLICT (khoá đã dùng cho lần thu khác).
-- Số còn nợ lấy từ view order_balance, nên món đã huỷ hoặc đã trả được trừ sẵn.

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION mark_as_paid(
  p_order_id        bigint,
  p_idempotency_key uuid,
  p_amount          bigint DEFAULT NULL,
  p_gateway         text   DEFAULT NULL,
  p_actor_id        bigint DEFAULT NULL
) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
  o        orders;
  t        payment_transaction;
  v_parent payment_transaction;
  v_due    bigint;
  v_amount bigint;
BEGIN
  IF p_idempotency_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;

  -- 1. Khoá đơn. Hai người cùng bấm thu thì người sau đợi ở đây, rồi thấy số nợ mới.
  o := lock_order(p_order_id);

  SELECT * INTO t FROM payment_transaction WHERE idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF t.order_id = o.id AND t.kind = 'sale' AND t.status = 'success' AND t.amount = coalesce(p_amount, t.amount) THEN
      RETURN t.id;
    END IF;
    RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
  END IF;
  IF o.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'ORDER_CANCELLED'; END IF;

  -- 2. Còn nợ bao nhiêu
  SELECT -balance INTO v_due FROM order_balance WHERE order_id = o.id;
  IF v_due <= 0 THEN RAISE EXCEPTION 'NOTHING_DUE'; END IF;
  v_amount := coalesce(p_amount, v_due);
  IF v_amount <= 0 THEN RAISE EXCEPTION 'AMOUNT_INVALID'; END IF;
  IF v_amount > v_due THEN
    RAISE EXCEPTION 'AMOUNT_EXCEEDS_BALANCE' USING DETAIL = jsonb_build_object('due', v_due)::text;
  END IF;

  -- 3. Ghi giao dịch, trạng thái, sự kiện
  SELECT * INTO v_parent FROM payment_transaction
   WHERE order_id = o.id AND kind = 'sale' AND status = 'pending' ORDER BY id LIMIT 1;
  INSERT INTO payment_transaction (order_id, parent_id, kind, status, gateway, amount, idempotency_key)
  VALUES (o.id, v_parent.id, 'sale', 'success', coalesce(p_gateway, v_parent.gateway, 'manual'), v_amount, p_idempotency_key)
  RETURNING * INTO t;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload)
  VALUES (o.id, 'order_sale_success', p_actor_id,
          jsonb_build_object('transaction_id', t.id, 'amount', t.amount, 'gateway', t.gateway, 'manual', true, 'due', v_due - v_amount));
  RETURN t.id;
END $$;
-- +goose StatementEnd

-- Các thao tác sau khi đã có đơn: giao hàng, bỏ món, huỷ đơn, trả hàng, trả tiền cho khách,
-- nhận kết quả từ cổng thanh toán, chỉnh tồn kho. Chạy sau ecommerce_schema.sql.
--
-- Quy ước chung
--   * p_key là uuid do trang gọi tạo khi MỞ hộp thoại. Gọi lại với cùng khoá thì trả về kết quả cũ, không làm hai lần.
--     Mỗi thao tác một khoá: nhận hàng trả rồi trả tiền là hai thao tác, dùng hai khoá.
--   * Mỗi hàm là một transaction trọn vẹn: báo lỗi thì không có gì thay đổi.
--   * Không hàm nào kiểm tra quyền; API phải làm việc đó.
--
-- Ví dụ với dữ liệu trong demo_data.sql, đúng những gì đã làm trên store Shopify demo:
--
--   SELECT cancel_order(3, 'customer');                                          -- #1006 chưa thu tiền: voided, kho nhận lại 1 áo
--   SELECT cancel_order(2, 'customer');                                          -- #1005 đã thu 297.000đ: shop nợ khách 297.000đ
--   SELECT refund_payment(2, 'b0000000-0000-4000-8000-000000000001');            -- trả hết: refunded
--   SELECT fulfill_order(1, 'b0000000-0000-4000-8000-000000000002');             -- giao nốt áo của #1004
--   SELECT * FROM order_balance;
--
-- Lỗi có thể gặp: ORDER_NOT_FOUND, ORDER_CANCELLED, ORDER_ALREADY_FULFILLED, FULFILLMENT_ORDER_NOT_FOUND, NOTHING_LEFT,
--   QUANTITY_INVALID, RETURN_NOT_FOUND, RETURN_NOT_OPEN, LOCATION_REQUIRED, NOTHING_TO_REFUND, AMOUNT_INVALID, AMOUNT_EXCEEDS_PAID,
--   ITEM_NOT_TRACKED, STOCK_BELOW_ZERO, IDEMPOTENCY_KEY_REQUIRED, IDEMPOTENCY_CONFLICT.

-- Các món chưa giao mà lời gọi nhắm tới. p_lines = NULL: tất cả.
-- p_lines: [{"fulfillment_order_line_id": 1, "quantity": 1}]
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION open_lines(p_order_id bigint, p_fulfillment_order_id bigint, p_lines jsonb)
RETURNS TABLE (line_id bigint, order_line_id bigint, location_id bigint, quantity integer)
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
BEGIN
  IF EXISTS (
    SELECT 1
    FROM (SELECT x.id, sum(x.quantity) AS quantity, bool_and(coalesce(x.quantity, 0) > 0) AS valid
          FROM (SELECT fulfillment_order_line_id AS id, quantity
                FROM jsonb_to_recordset(p_lines) AS j(fulfillment_order_line_id bigint, quantity integer)) x GROUP BY x.id) w
    LEFT JOIN (SELECT l.id, l.remaining_quantity FROM fulfillment_order_line l JOIN fulfillment_order f ON f.id = l.fulfillment_order_id
               WHERE f.order_id = p_order_id AND f.id = coalesce(p_fulfillment_order_id, f.id)) l ON l.id = w.id
    WHERE l.id IS NULL OR NOT w.valid OR w.quantity > l.remaining_quantity
  ) THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;

  RETURN QUERY
  SELECT l.id, l.order_line_id, f.location_id, coalesce(w.quantity, l.remaining_quantity)::integer
  FROM fulfillment_order_line l
  JOIN fulfillment_order f ON f.id = l.fulfillment_order_id
  LEFT JOIN (SELECT fulfillment_order_line_id AS id, sum(quantity) AS quantity
             FROM jsonb_to_recordset(p_lines) AS j(fulfillment_order_line_id bigint, quantity integer) GROUP BY 1) w ON w.id = l.id
  WHERE f.order_id = p_order_id AND f.id = coalesce(p_fulfillment_order_id, f.id)
    AND l.remaining_quantity > 0 AND (p_lines IS NULL OR w.id IS NOT NULL)
  ORDER BY l.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'NOTHING_LEFT'; END IF;
END $$;
-- +goose StatementEnd

-- 1. GIAO HÀNG. Một lần gọi = một kiện. Trừ committed, nên on_hand giảm theo. Trả về fulfillment.id
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION fulfill_order(
  p_fulfillment_order_id bigint, p_key uuid, p_lines jsonb DEFAULT NULL,
  p_carrier text DEFAULT NULL, p_tracking_number text DEFAULT NULL, p_actor_id bigint DEFAULT NULL
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  o  orders;
  fo fulfillment_order;
  f  fulfillment;
  r  record;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  SELECT * INTO fo FROM fulfillment_order WHERE id = p_fulfillment_order_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'FULFILLMENT_ORDER_NOT_FOUND'; END IF;
  o := lock_order(fo.order_id);
  SELECT * INTO f FROM fulfillment WHERE idempotency_key = p_key;
  IF FOUND THEN
    IF f.order_id <> o.id THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN f.id;
  END IF;
  IF o.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'ORDER_CANCELLED'; END IF;

  INSERT INTO fulfillment (order_id, name, carrier, tracking_number, idempotency_key)
  VALUES (o.id, o.number || '-F' || (SELECT count(*) + 1 FROM fulfillment WHERE order_id = o.id), p_carrier, p_tracking_number, p_key)
  RETURNING * INTO f;
  FOR r IN SELECT * FROM open_lines(o.id, fo.id, p_lines) LOOP
    INSERT INTO fulfillment_line (fulfillment_id, fulfillment_order_line_id, quantity) VALUES (f.id, r.line_id, r.quantity);
    UPDATE fulfillment_order_line SET remaining_quantity = remaining_quantity - r.quantity WHERE id = r.line_id;
  END LOOP;
  UPDATE fulfillment_order SET status = CASE WHEN EXISTS (SELECT 1 FROM fulfillment_order_line WHERE fulfillment_order_id = fo.id AND remaining_quantity > 0)
                                             THEN 'in_progress' ELSE 'closed' END WHERE id = fo.id;

  FOR r IN SELECT ol.inventory_item_id AS item, sum(fl.quantity)::integer AS quantity
           FROM fulfillment_line fl JOIN fulfillment_order_line l ON l.id = fl.fulfillment_order_line_id JOIN order_line ol ON ol.id = l.order_line_id
           WHERE fl.fulfillment_id = f.id AND ol.inventory_item_id IS NOT NULL GROUP BY 1 ORDER BY 1 LOOP
    PERFORM move_stock(p_key, fo.location_id, r.item, 0, -r.quantity, 'order_fulfilled', 'order', o.id, p_actor_id);
  END LOOP;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload)
  VALUES (o.id, 'order_fulfillment_success', p_actor_id, jsonb_build_object('fulfillment', f.name, 'tracking_number', p_tracking_number));
  RETURN f.id;
END $$;
-- +goose StatementEnd

-- 2. BỎ MÓN CHƯA GIAO, ví dụ khách bớt đồ hoặc kho thiếu hàng. Giá trị đơn giảm ngay; tiền đã thu (nếu có) thành shop nợ khách.
--    Phí ship giữ nguyên. p_restock = false: hàng hỏng hoặc mất, không nhập lại. Trả về refund.id
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION remove_items(
  p_order_id bigint, p_key uuid, p_lines jsonb DEFAULT NULL, p_restock boolean DEFAULT true, p_reason text DEFAULT NULL, p_actor_id bigint DEFAULT NULL
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  o orders;
  f refund;
  r record;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  o := lock_order(p_order_id);
  SELECT * INTO f FROM refund WHERE idempotency_key = p_key;
  IF FOUND THEN
    IF f.order_id <> o.id OR f.kind <> 'removal' THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN f.id;
  END IF;
  IF o.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'ORDER_CANCELLED'; END IF;

  INSERT INTO refund (order_id, kind, reason, idempotency_key) VALUES (o.id, 'removal', p_reason, p_key) RETURNING * INTO f;
  FOR r IN SELECT x.location_id, ol.inventory_item_id AS item, sum(x.quantity)::integer AS quantity
           FROM open_lines(o.id, NULL, p_lines) x JOIN order_line ol ON ol.id = x.order_line_id JOIN location loc ON loc.id = x.location_id
           WHERE ol.inventory_item_id IS NOT NULL
           GROUP BY loc.priority, x.location_id, ol.inventory_item_id ORDER BY loc.priority, x.location_id, ol.inventory_item_id LOOP
    PERFORM move_stock(p_key, r.location_id, r.item, CASE WHEN p_restock THEN r.quantity ELSE 0 END, -r.quantity, 'order_cancelled', 'order', o.id, p_actor_id);
  END LOOP;
  FOR r IN SELECT * FROM open_lines(o.id, NULL, p_lines) LOOP
    PERFORM add_refund_line(f.id, r.order_line_id, NULL, r.quantity, CASE WHEN p_restock THEN 'cancel' ELSE 'no_restock' END, CASE WHEN p_restock THEN r.location_id END);
    UPDATE fulfillment_order_line SET remaining_quantity = remaining_quantity - r.quantity WHERE id = r.line_id;
  END LOOP;
  PERFORM floor_order_total(f.id);
  UPDATE fulfillment_order fo SET status = 'closed'
   WHERE fo.order_id = o.id AND NOT EXISTS (SELECT 1 FROM fulfillment_order_line WHERE fulfillment_order_id = fo.id AND remaining_quantity > 0);

  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload)
  VALUES (o.id, 'order_items_removed', p_actor_id, jsonb_build_object('refund_id', f.id, 'restock', p_restock, 'reason', p_reason));
  RETURN f.id;
END $$;
-- +goose StatementEnd

-- 3. HUỶ ĐƠN chưa giao món nào. Đơn về 0đ kể cả phí ship. Đã thu tiền thì phần đó thành shop nợ khách, trả bằng refund_payment.
--    Lượt dùng mã giảm giá không được trả lại, như Shopify. Gọi lần hai không làm gì thêm.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION cancel_order(p_order_id bigint, p_reason text DEFAULT 'customer', p_restock boolean DEFAULT true, p_actor_id bigint DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  o        orders;
  v_refund bigint;
  v_key    uuid := gen_random_uuid();
BEGIN
  o := lock_order(p_order_id);
  IF o.cancelled_at IS NOT NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM fulfillment WHERE order_id = o.id) THEN RAISE EXCEPTION 'ORDER_ALREADY_FULFILLED'; END IF;

  IF EXISTS (SELECT 1 FROM fulfillment_order_line l JOIN fulfillment_order fo ON fo.id = l.fulfillment_order_id WHERE fo.order_id = o.id AND l.remaining_quantity > 0) THEN
    v_refund := remove_items(o.id, v_key, NULL, p_restock, p_reason, p_actor_id);
  ELSE
    INSERT INTO refund (order_id, kind, reason, idempotency_key) VALUES (o.id, 'removal', p_reason, v_key) RETURNING id INTO v_refund;
  END IF;
  UPDATE refund SET adjustment = adjustment + (SELECT current_total FROM order_balance WHERE order_id = o.id) WHERE id = v_refund;  -- phần còn lại là phí ship

  -- Tiền đang chờ thu: ghi giao dịch void 0đ trỏ về nó
  INSERT INTO payment_transaction (order_id, parent_id, refund_id, kind, status, gateway, amount, idempotency_key)
  SELECT o.id, t.id, v_refund, 'void', 'success', t.gateway, 0, gen_random_uuid()
  FROM payment_transaction t JOIN order_balance b ON b.order_id = t.order_id
  WHERE t.order_id = o.id AND t.kind = 'sale' AND t.status = 'pending' AND b.paid < b.original_total;

  UPDATE orders SET cancelled_at = now(), cancel_reason = p_reason WHERE id = o.id;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_cancelled', p_actor_id, jsonb_build_object('reason', p_reason, 'restock', p_restock));
END $$;
-- +goose StatementEnd

-- 4. TẠO PHIẾU TRẢ. Chưa đổi tiền, chưa đổi kho. Trả về order_return.id
-- p_lines: [{"fulfillment_id": 1, "fulfillment_order_line_id": 1, "quantity": 1, "reason": "too_small", "note": null, "restocking_fee": 0}]
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION create_return(p_order_id bigint, p_key uuid, p_lines jsonb, p_shipping_fee bigint DEFAULT 0, p_actor_id bigint DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  o orders;
  t order_return;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  o := lock_order(p_order_id);
  SELECT * INTO t FROM order_return WHERE idempotency_key = p_key;
  IF FOUND THEN
    IF t.order_id <> o.id THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN t.id;
  END IF;
  IF jsonb_array_length(coalesce(p_lines, '[]')) = 0 OR EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_lines) AS x(fulfillment_id bigint, fulfillment_order_line_id bigint, quantity integer, reason text)
    LEFT JOIN returnable_line r ON r.order_id = o.id AND r.fulfillment_id = x.fulfillment_id AND r.fulfillment_order_line_id = x.fulfillment_order_line_id
    WHERE r.returnable IS NULL OR coalesce(x.quantity, 0) <= 0 OR x.quantity > r.returnable OR x.reason IS NULL
  ) THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;                       -- cùng một dòng ghi hai lần thì UNIQUE của return_line chặn

  INSERT INTO order_return (order_id, name, shipping_fee, idempotency_key)
  VALUES (o.id, o.number || '-R' || (SELECT count(*) + 1 FROM order_return WHERE order_id = o.id), p_shipping_fee, p_key) RETURNING * INTO t;
  INSERT INTO return_line (return_id, fulfillment_id, fulfillment_order_line_id, quantity, reason, note, restocking_fee)
  SELECT t.id, x.fulfillment_id, x.fulfillment_order_line_id, x.quantity, x.reason, x.note, coalesce(x.restocking_fee, 0)
  FROM jsonb_to_recordset(p_lines) AS x(fulfillment_id bigint, fulfillment_order_line_id bigint, quantity integer, reason text, note text, restocking_fee bigint);
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_return_created', p_actor_id, jsonb_build_object('return', t.name));
  RETURN t.id;
END $$;
-- +goose StatementEnd

-- 5. NHẬN HÀNG TRẢ. Giá trị đơn giảm, hàng vào kho; chưa trả tiền. Nhận nhiều đợt được, đủ hết thì phiếu tự đóng. Trả về refund.id
-- p_lines: [{"return_line_id": 1, "quantity": 1, "restock": true, "location_id": 1}]; NULL = nhận hết, nhập vào p_location_id.
--   Hai món cùng dòng, một món hỏng: ghi hai phần tử, một phần tử "restock": false.
-- Phí nhập lại kho và phí gửi trả bị trừ một lần, không quá tiền hàng của đợt nhận.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION process_return(p_return_id bigint, p_key uuid, p_location_id bigint DEFAULT NULL, p_lines jsonb DEFAULT NULL, p_actor_id bigint DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  o       orders;
  t       order_return;
  f       refund;
  r       record;
  v_lines jsonb;
  v_fee   bigint;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  SELECT * INTO t FROM order_return WHERE id = p_return_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_FOUND'; END IF;
  o := lock_order(t.order_id);
  SELECT * INTO t FROM order_return WHERE id = p_return_id;                -- đọc lại sau khi khoá
  SELECT * INTO f FROM refund WHERE idempotency_key = p_key;
  IF FOUND THEN
    IF f.return_id IS DISTINCT FROM t.id THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN f.id;
  END IF;
  IF t.status <> 'open' THEN RAISE EXCEPTION 'RETURN_NOT_OPEN'; END IF;

  v_lines := coalesce(p_lines, (
    SELECT jsonb_agg(jsonb_build_object('return_line_id', l.id, 'quantity', l.quantity - x.done))
    FROM return_line l CROSS JOIN LATERAL (SELECT coalesce(sum(quantity), 0) AS done FROM refund_line WHERE return_line_id = l.id) x
    WHERE l.return_id = t.id AND l.quantity > x.done));
  IF jsonb_array_length(coalesce(v_lines, '[]')) = 0 OR EXISTS (
    SELECT 1
    FROM (SELECT return_line_id AS id, sum(quantity) AS quantity, bool_and(coalesce(quantity, 0) > 0) AS valid
          FROM jsonb_to_recordset(v_lines) AS j(return_line_id bigint, quantity integer) GROUP BY 1) w
    LEFT JOIN return_line l ON l.id = w.id AND l.return_id = t.id
    WHERE l.id IS NULL OR NOT w.valid OR w.quantity > l.quantity - (SELECT coalesce(sum(quantity), 0) FROM refund_line WHERE return_line_id = l.id)
  ) THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(v_lines) AS j(restock boolean, location_id bigint)
             WHERE coalesce(j.restock, true) AND coalesce(j.location_id, p_location_id) IS NULL) THEN RAISE EXCEPTION 'LOCATION_REQUIRED'; END IF;

  -- Phí: dòng nào nhận lần đầu thì trừ phí của dòng đó; phí gửi trả trừ ở đợt đầu tiên
  SELECT coalesce(sum(l.restocking_fee), 0) + CASE WHEN EXISTS (SELECT 1 FROM refund WHERE return_id = t.id) THEN 0 ELSE t.shipping_fee END INTO v_fee
  FROM return_line l
  WHERE l.return_id = t.id AND NOT EXISTS (SELECT 1 FROM refund_line WHERE return_line_id = l.id)
    AND l.id IN (SELECT return_line_id FROM jsonb_to_recordset(v_lines) AS j(return_line_id bigint));

  INSERT INTO refund (order_id, kind, return_id, idempotency_key) VALUES (o.id, 'return', t.id, p_key) RETURNING * INTO f;
  FOR r IN SELECT l.id, fol.order_line_id, j.quantity, coalesce(j.restock, true) AS restock, coalesce(j.location_id, p_location_id) AS location_id
           FROM jsonb_to_recordset(v_lines) AS j(return_line_id bigint, quantity integer, restock boolean, location_id bigint)
           JOIN return_line l ON l.id = j.return_line_id JOIN fulfillment_order_line fol ON fol.id = l.fulfillment_order_line_id LOOP
    PERFORM add_refund_line(f.id, r.order_line_id, r.id, r.quantity, CASE WHEN r.restock THEN 'return' ELSE 'no_restock' END, CASE WHEN r.restock THEN r.location_id END);
  END LOOP;
  UPDATE refund SET adjustment = -least(v_fee, (SELECT sum(subtotal - discount + tax) FROM refund_line WHERE refund_id = f.id)) WHERE id = f.id;
  PERFORM floor_order_total(f.id);

  FOR r IN SELECT x.location_id, ol.inventory_item_id AS item, sum(x.quantity)::integer AS quantity
           FROM refund_line x JOIN order_line ol ON ol.id = x.order_line_id JOIN location loc ON loc.id = x.location_id
           WHERE x.refund_id = f.id AND ol.inventory_item_id IS NOT NULL
           GROUP BY loc.priority, x.location_id, ol.inventory_item_id ORDER BY loc.priority, x.location_id, ol.inventory_item_id LOOP
    PERFORM move_stock(p_key, r.location_id, r.item, r.quantity, 0, 'restock', 'order_return', t.id, p_actor_id);
  END LOOP;
  UPDATE order_return SET status = 'closed', closed_at = now()
   WHERE id = t.id AND NOT EXISTS (SELECT 1 FROM return_line l WHERE l.return_id = t.id
                                     AND l.quantity > (SELECT coalesce(sum(quantity), 0) FROM refund_line WHERE return_line_id = l.id));
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_return_processed', p_actor_id, jsonb_build_object('return', t.name, 'refund_id', f.id));
  RETURN f.id;
END $$;
-- +goose StatementEnd

-- 6. ĐÓNG PHIẾU TRẢ khi khách không gửi (hết) hàng về. Chưa nhận món nào thì phiếu thành cancelled. Món chưa nhận lại được phép trả lần khác.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION close_return(p_return_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  o orders;
  t order_return;
BEGIN
  SELECT * INTO t FROM order_return WHERE id = p_return_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_FOUND'; END IF;
  o := lock_order(t.order_id);
  UPDATE order_return SET status = CASE WHEN EXISTS (SELECT 1 FROM refund WHERE return_id = p_return_id) THEN 'closed' ELSE 'cancelled' END, closed_at = now()
   WHERE id = p_return_id AND status IN ('open','requested');
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_return_closed', p_actor_id, jsonb_build_object('return', t.name));
END $$;
-- +goose StatementEnd

-- 7. TRẢ TIỀN CHO KHÁCH, ghi nhận tiền đã đưa ngoài hệ thống (tiền mặt, chuyển khoản). Trả về refund.id
-- p_amount: NULL = đúng số shop đang nợ. Trả nhiều hơn số nợ được (đền bù), nhưng không quá số đã thu.
-- p_settle: trả ít hơn số nợ thì coi như xong (true, như Shopify) hay vẫn nợ phần còn lại (false, để trả làm nhiều lần).
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION refund_payment(
  p_order_id bigint, p_key uuid, p_amount bigint DEFAULT NULL, p_settle boolean DEFAULT true, p_reason text DEFAULT NULL, p_actor_id bigint DEFAULT NULL
) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  o        orders;
  b        order_balance;
  f        refund;
  r        record;
  v_owed   bigint;
  v_amount bigint;
  v_left   bigint;
  v_n      integer := 0;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  o := lock_order(p_order_id);
  SELECT * INTO f FROM refund WHERE idempotency_key = p_key;
  IF FOUND THEN
    IF f.order_id <> o.id OR f.kind <> 'payment' OR (p_amount IS NOT NULL AND p_amount <> (SELECT sum(amount) FROM payment_transaction WHERE refund_id = f.id))
    THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN f.id;
  END IF;

  SELECT * INTO b FROM order_balance WHERE order_id = o.id;
  v_owed := greatest(b.balance, 0);
  v_amount := coalesce(p_amount, v_owed);
  IF p_amount IS NULL AND v_owed = 0 THEN RAISE EXCEPTION 'NOTHING_TO_REFUND'; END IF;
  IF v_amount <= 0 THEN RAISE EXCEPTION 'AMOUNT_INVALID'; END IF;
  IF v_amount > b.paid - b.refunded THEN
    RAISE EXCEPTION 'AMOUNT_EXCEEDS_PAID' USING DETAIL = jsonb_build_object('refundable', b.paid - b.refunded)::text;
  END IF;

  INSERT INTO refund (order_id, kind, adjustment, reason, idempotency_key)
  VALUES (o.id, 'payment', CASE WHEN v_amount > v_owed OR p_settle THEN v_amount - v_owed ELSE 0 END, p_reason, p_key) RETURNING * INTO f;

  -- Trả ngược về các lần đã thu, lần mới nhất trước; mỗi giao dịch hoàn trỏ về đúng lần thu của nó
  v_left := v_amount;
  FOR r IN SELECT t.id, t.gateway, t.amount - coalesce((SELECT sum(amount) FROM payment_transaction x WHERE x.parent_id = t.id AND x.kind = 'refund' AND x.status = 'success'), 0) AS available
           FROM payment_transaction t WHERE t.order_id = o.id AND t.kind IN ('sale','capture') AND t.status = 'success' ORDER BY t.id DESC LOOP
    CONTINUE WHEN r.available <= 0;
    INSERT INTO payment_transaction (order_id, parent_id, refund_id, kind, status, gateway, amount, idempotency_key)
    VALUES (o.id, r.id, f.id, 'refund', 'success', r.gateway, least(r.available, v_left), CASE WHEN v_n = 0 THEN p_key ELSE gen_random_uuid() END);
    v_n := v_n + 1;
    v_left := v_left - least(r.available, v_left);
    EXIT WHEN v_left = 0;
  END LOOP;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload)
  VALUES (o.id, 'order_refund_success', p_actor_id, jsonb_build_object('refund_id', f.id, 'amount', v_amount, 'owed_before', v_owed, 'reason', p_reason));
  RETURN f.id;
END $$;
-- +goose StatementEnd

-- 8. KẾT QUẢ TỪ CỔNG THANH TOÁN (VNPay, MoMo, ZaloPay...). Gọi trong webhook, SAU KHI đã kiểm tra chữ ký của cổng. Trả về payment_transaction.id
-- Cổng thường gọi lại nhiều lần: cùng cổng, cùng mã giao dịch thì chỉ ghi một lần.
-- Tiền đã vào thì luôn được ghi, kể cả khi đơn đã huỷ hay khách trả dư; khi đó order_balance.balance > 0, tức shop phải trả lại.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION record_gateway_payment(p_order_id bigint, p_gateway text, p_reference text, p_amount bigint, p_success boolean DEFAULT true)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  o        orders;
  t        payment_transaction;
  v_status text := CASE WHEN p_success THEN 'success' ELSE 'failure' END;
BEGIN
  IF p_reference IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  IF coalesce(p_amount, 0) <= 0 THEN RAISE EXCEPTION 'AMOUNT_INVALID'; END IF;
  o := lock_order(p_order_id);
  SELECT * INTO t FROM payment_transaction WHERE gateway = p_gateway AND gateway_reference = p_reference AND kind = 'sale' AND status = v_status;
  IF FOUND THEN
    IF t.order_id <> o.id OR t.amount <> p_amount THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN t.id;
  END IF;
  INSERT INTO payment_transaction (order_id, parent_id, kind, status, gateway, gateway_reference, amount, idempotency_key)
  VALUES (o.id, (SELECT min(id) FROM payment_transaction WHERE order_id = o.id AND kind = 'sale' AND status = 'pending'),
          'sale', v_status, p_gateway, p_reference, p_amount, gen_random_uuid()) RETURNING * INTO t;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, payload)
  VALUES (o.id, 'order_sale_' || v_status, jsonb_build_object('transaction_id', t.id, 'amount', t.amount, 'gateway', t.gateway, 'reference', p_reference));
  RETURN t.id;
END $$;
-- +goose StatementEnd

-- 9. CHỈNH TỒN KHO BẰNG TAY: nhập thêm (p_delta > 0) hoặc hao hụt (p_delta < 0). Trả về available mới.
--    available được phép âm khi kiểm kê ra ít hơn số đã bán, nhưng on_hand thì không.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION adjust_stock(p_location_id bigint, p_inventory_item_id bigint, p_key uuid, p_delta integer,
                                        p_reason text DEFAULT 'manual_adjustment', p_actor_id bigint DEFAULT NULL) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE s stock_level;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  IF coalesce(p_delta, 0) = 0 THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;
  IF NOT EXISTS (SELECT 1 FROM inventory_item WHERE id = p_inventory_item_id AND tracked) THEN RAISE EXCEPTION 'ITEM_NOT_TRACKED'; END IF;
  INSERT INTO stock_level (location_id, inventory_item_id) VALUES (p_location_id, p_inventory_item_id) ON CONFLICT DO NOTHING;
  SELECT * INTO s FROM stock_level WHERE location_id = p_location_id AND inventory_item_id = p_inventory_item_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM stock_movement WHERE idempotency_key = p_key) THEN
    IF NOT EXISTS (SELECT 1 FROM stock_movement WHERE idempotency_key = p_key AND location_id = p_location_id AND inventory_item_id = p_inventory_item_id
                     AND state = 'available' AND delta = p_delta) THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN s.available;
  END IF;
  IF s.on_hand + p_delta < 0 THEN RAISE EXCEPTION 'STOCK_BELOW_ZERO' USING DETAIL = jsonb_build_object('on_hand', s.on_hand)::text; END IF;
  PERFORM move_stock(p_key, p_location_id, p_inventory_item_id, p_delta, 0, p_reason, NULL, NULL, p_actor_id);
  RETURN s.available + p_delta;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION place_order, mark_as_paid, adjust_stock, record_gateway_payment, refund_payment, close_return,
  process_return, create_return, cancel_order, remove_items, fulfill_order, open_lines;
