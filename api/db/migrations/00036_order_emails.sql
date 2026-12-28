-- Customers can leave an email address on the website, to hear about their order. The emails themselves are
-- jobs: see internal/email.

-- +goose Up
-- Who an order is from when nobody chose a customer: whoever has the email address, or else the phone number.
-- Someone who always ordered with only their phone number stays the same customer when they add an address.
-- +goose StatementBegin
CREATE FUNCTION find_customer(p_email text, p_phone text) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT id FROM customer WHERE lower(email) = lower(p_email) OR phone = p_phone
  ORDER BY lower(email) IS NOT DISTINCT FROM lower(p_email) DESC LIMIT 1
$$;
-- +goose StatementEnd

-- As in 00021, except for step 5: it only looked for the phone number of someone without an email address.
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
  v_included    boolean := coalesce((p_quote->>'tax_included')::boolean, false);
  v_ship_tax    bigint := 0;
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
             WHERE l.cart_id = c.id AND NOT (p.status = 'active' AND on_channel(p.id, c.channel_id))) THEN RAISE EXCEPTION 'ITEM_UNAVAILABLE'; END IF;
  SELECT bool_or(i.requires_shipping) AND c.pickup_location_id IS NULL INTO v_needs_ship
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

  -- Thuế nằm trong giá thì phí ship cũng có phần thuế của nó, và tổng tiền không cộng thêm gì.
  IF v_needs_ship THEN v_ship_tax := coalesce((p_quote->'shipping'->>'tax')::bigint, 0); END IF;
  v_tax := v_tax + v_ship_tax;

  IF (v_subtotal, v_discount + v_ship_off, v_ship_price, v_tax,
      v_subtotal - v_discount - v_ship_off + v_ship_price + CASE WHEN v_included THEN 0 ELSE v_tax END)
     IS DISTINCT FROM ((p_quote->>'subtotal')::bigint, (p_quote->>'discount_total')::bigint, (p_quote->>'shipping_total')::bigint,
                       (p_quote->>'tax_total')::bigint, (p_quote->>'total')::bigint)
     OR EXISTS (
       SELECT 1
       FROM (SELECT unit_price * quantity AS gross, coalesce(tax, -1) AS tax, allocations
             FROM jsonb_to_recordset(p_quote->'lines') AS q(quantity int, unit_price bigint, tax bigint, allocations jsonb)
             UNION ALL
             SELECT v_ship_price, v_ship_tax, p_quote->'shipping'->'allocations' WHERE v_needs_ship) q
       WHERE q.tax < 0
          OR jsonb_array_length(q.allocations) IS DISTINCT FROM jsonb_array_length(p_quote->'discounts')
          OR (SELECT coalesce(sum(x::bigint), 0) > q.gross OR coalesce(min(x::bigint), 0) < 0
              FROM jsonb_array_elements_text(q.allocations) x)
          OR v_included AND q.tax > q.gross - (SELECT coalesce(sum(x::bigint), 0) FROM jsonb_array_elements_text(q.allocations) x))
  THEN RAISE EXCEPTION 'QUOTE_INVALID'; END IF;

  -- 5. Khách hàng: tìm theo email rồi SĐT, chưa có thì tạo khách vãng lai với cả hai.
  --    Khách đã có thì giữ nguyên email và SĐT cũ: đây chỉ là chữ ai đó gõ vào.
  v_customer_id := coalesce(c.customer_id, find_customer(c.email, c.phone));
  IF v_customer_id IS NULL THEN
    INSERT INTO customer (email, phone, first_name, last_name)
    VALUES (lower(c.email), c.phone, c.shipping_address->>'first_name', c.shipping_address->>'last_name')
    ON CONFLICT DO NOTHING RETURNING id INTO v_customer_id;
  END IF;
  v_customer_id := coalesce(v_customer_id, find_customer(c.email, c.phone));  -- một đơn cùng lúc vừa tạo khách này
  IF (SELECT state FROM customer WHERE id = v_customer_id) = 'disabled' THEN RAISE EXCEPTION 'CUSTOMER_BLOCKED'; END IF;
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
                      shipping_total, tax_total, shipping_address, billing_address, note, guest, tax_included)
  VALUES ('#' || nextval('order_number_seq'), v_customer_id, c.id, c.channel_id, c.email, c.phone, c.currency, v_subtotal,
          v_discount + v_ship_off, v_ship_price, v_tax, c.shipping_address, coalesce(c.billing_address, c.shipping_address), c.note, c.customer_id IS NULL, v_included)
  RETURNING id INTO v_order_id;
  IF v_needs_ship THEN
    INSERT INTO order_shipping_line (order_id, shipping_method_id, title, price, tax)
    VALUES (v_order_id, c.shipping_method_id, v_ship_name, v_ship_price, v_ship_tax) RETURNING id INTO v_ship_id;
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
       OR (d.once_per_customer AND discount_used_by(d.id, v_customer_id, c.email, c.phone))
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
  --    Vòng hai (chỉ khi vòng một không có kho nào): món bán cả khi hết hàng mà kho chưa từng nhập thì coi như tồn 0.
  FOR r IN SELECT l.id, x.stocked FROM location l CROSS JOIN (VALUES (true), (false)) AS x(stocked)
           WHERE c.pickup_location_id IS NULL OR l.id = c.pickup_location_id ORDER BY x.stocked DESC, l.priority, l.id LOOP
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
      WHERE (r.stocked AND s.location_id IS NULL) OR (NOT n.oversell AND coalesce(s.available, 0) < n.qty)
    ) THEN v_location_id := r.id; EXIT; END IF;
  END LOOP;
  IF v_location_id IS NULL THEN RAISE EXCEPTION 'OUT_OF_STOCK'; END IF;
  INSERT INTO stock_level (location_id, inventory_item_id)
  SELECT DISTINCT v_location_id, v.inventory_item_id
  FROM order_line ol JOIN product_variant v ON v.id = ol.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
  WHERE ol.order_id = v_order_id AND i.tracked ORDER BY 2 ON CONFLICT DO NOTHING;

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
    VALUES (v_order_id, v_location_id, CASE WHEN NOT r.requires_shipping THEN 'none' WHEN c.pickup_location_id IS NULL THEN 'shipping' ELSE 'pickup' END)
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

-- +goose Down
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
  v_included    boolean := coalesce((p_quote->>'tax_included')::boolean, false);
  v_ship_tax    bigint := 0;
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
             WHERE l.cart_id = c.id AND NOT (p.status = 'active' AND on_channel(p.id, c.channel_id))) THEN RAISE EXCEPTION 'ITEM_UNAVAILABLE'; END IF;
  SELECT bool_or(i.requires_shipping) AND c.pickup_location_id IS NULL INTO v_needs_ship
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

  -- Thuế nằm trong giá thì phí ship cũng có phần thuế của nó, và tổng tiền không cộng thêm gì.
  IF v_needs_ship THEN v_ship_tax := coalesce((p_quote->'shipping'->>'tax')::bigint, 0); END IF;
  v_tax := v_tax + v_ship_tax;

  IF (v_subtotal, v_discount + v_ship_off, v_ship_price, v_tax,
      v_subtotal - v_discount - v_ship_off + v_ship_price + CASE WHEN v_included THEN 0 ELSE v_tax END)
     IS DISTINCT FROM ((p_quote->>'subtotal')::bigint, (p_quote->>'discount_total')::bigint, (p_quote->>'shipping_total')::bigint,
                       (p_quote->>'tax_total')::bigint, (p_quote->>'total')::bigint)
     OR EXISTS (
       SELECT 1
       FROM (SELECT unit_price * quantity AS gross, coalesce(tax, -1) AS tax, allocations
             FROM jsonb_to_recordset(p_quote->'lines') AS q(quantity int, unit_price bigint, tax bigint, allocations jsonb)
             UNION ALL
             SELECT v_ship_price, v_ship_tax, p_quote->'shipping'->'allocations' WHERE v_needs_ship) q
       WHERE q.tax < 0
          OR jsonb_array_length(q.allocations) IS DISTINCT FROM jsonb_array_length(p_quote->'discounts')
          OR (SELECT coalesce(sum(x::bigint), 0) > q.gross OR coalesce(min(x::bigint), 0) < 0
              FROM jsonb_array_elements_text(q.allocations) x)
          OR v_included AND q.tax > q.gross - (SELECT coalesce(sum(x::bigint), 0) FROM jsonb_array_elements_text(q.allocations) x))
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
  IF (SELECT state FROM customer WHERE id = v_customer_id) = 'disabled' THEN RAISE EXCEPTION 'CUSTOMER_BLOCKED'; END IF;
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
                      shipping_total, tax_total, shipping_address, billing_address, note, guest, tax_included)
  VALUES ('#' || nextval('order_number_seq'), v_customer_id, c.id, c.channel_id, c.email, c.phone, c.currency, v_subtotal,
          v_discount + v_ship_off, v_ship_price, v_tax, c.shipping_address, coalesce(c.billing_address, c.shipping_address), c.note, c.customer_id IS NULL, v_included)
  RETURNING id INTO v_order_id;
  IF v_needs_ship THEN
    INSERT INTO order_shipping_line (order_id, shipping_method_id, title, price, tax)
    VALUES (v_order_id, c.shipping_method_id, v_ship_name, v_ship_price, v_ship_tax) RETURNING id INTO v_ship_id;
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
       OR (d.once_per_customer AND discount_used_by(d.id, v_customer_id, c.email, c.phone))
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
  --    Vòng hai (chỉ khi vòng một không có kho nào): món bán cả khi hết hàng mà kho chưa từng nhập thì coi như tồn 0.
  FOR r IN SELECT l.id, x.stocked FROM location l CROSS JOIN (VALUES (true), (false)) AS x(stocked)
           WHERE c.pickup_location_id IS NULL OR l.id = c.pickup_location_id ORDER BY x.stocked DESC, l.priority, l.id LOOP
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
      WHERE (r.stocked AND s.location_id IS NULL) OR (NOT n.oversell AND coalesce(s.available, 0) < n.qty)
    ) THEN v_location_id := r.id; EXIT; END IF;
  END LOOP;
  IF v_location_id IS NULL THEN RAISE EXCEPTION 'OUT_OF_STOCK'; END IF;
  INSERT INTO stock_level (location_id, inventory_item_id)
  SELECT DISTINCT v_location_id, v.inventory_item_id
  FROM order_line ol JOIN product_variant v ON v.id = ol.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
  WHERE ol.order_id = v_order_id AND i.tracked ORDER BY 2 ON CONFLICT DO NOTHING;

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
    VALUES (v_order_id, v_location_id, CASE WHEN NOT r.requires_shipping THEN 'none' WHEN c.pickup_location_id IS NULL THEN 'shipping' ELSE 'pickup' END)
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
DROP FUNCTION find_customer;
