-- +goose Up
-- Prices can include VAT, as shops in Vietnam show them. The customer pays the price, and the order says how much of
-- it is VAT: tax_total is part of total then, and not added to it. Each order keeps how it was placed.
ALTER TABLE orders ADD COLUMN tax_included boolean NOT NULL DEFAULT false;
ALTER TABLE orders ALTER COLUMN total SET EXPRESSION AS
  (subtotal - discount_total + shipping_total + CASE WHEN tax_included THEN 0 ELSE tax_total END);
-- Only when it's included: tax on top has never been charged on delivery.
ALTER TABLE order_shipping_line ADD COLUMN tax bigint NOT NULL DEFAULT 0 CHECK (tax >= 0);
ALTER TABLE refund_line ADD COLUMN tax_included boolean NOT NULL DEFAULT false;
ALTER TABLE refund_line ADD COLUMN amount bigint GENERATED ALWAYS AS (subtotal - discount + CASE WHEN tax_included THEN 0 ELSE tax END) STORED;

CREATE OR REPLACE VIEW order_balance AS
SELECT o.id AS order_id, o.number, o.total AS original_total, o.total - r.reduced AS current_total, p.paid, p.refunded,
       p.paid - p.refunded - (o.total - r.reduced) AS balance
FROM orders o
CROSS JOIN LATERAL (
  SELECT coalesce((SELECT sum(l.amount) FROM refund_line l JOIN refund f ON f.id = l.refund_id WHERE f.order_id = o.id), 0)
       + coalesce((SELECT sum(f.adjustment) FROM refund f WHERE f.order_id = o.id), 0) AS reduced) r
CROSS JOIN LATERAL (
  SELECT coalesce(sum(t.amount) FILTER (WHERE t.kind IN ('sale', 'capture')), 0) AS paid,
         coalesce(sum(t.amount) FILTER (WHERE t.kind = 'refund'), 0) AS refunded
  FROM payment_transaction t WHERE t.order_id = o.id AND t.status = 'success') p;

-- What each line sold for without VAT. goods - discounts - returns is what the shop earned on it.
CREATE VIEW order_line_sales AS
SELECT l.id AS order_line_id, l.order_id, l.unit_price * l.quantity - x.goods AS goods, d.amount - (x.goods - x.tax) AS discounts,
       r.amount - CASE WHEN o.tax_included THEN r.tax ELSE 0 END AS returns, r.quantity AS returned, r.restocked
FROM order_line l JOIN orders o ON o.id = l.order_id
CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS amount FROM discount_allocation WHERE order_line_id = l.id) d
CROSS JOIN LATERAL (SELECT coalesce(sum(subtotal - discount), 0) AS amount, coalesce(sum(tax), 0) AS tax, coalesce(sum(quantity), 0) AS quantity,
                           coalesce(sum(quantity) FILTER (WHERE restock_type <> 'no_restock'), 0) AS restocked
                    FROM refund_line WHERE order_line_id = l.id) r
CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS tax, coalesce(max(rate_bps), 0) AS rate FROM tax_line WHERE order_line_id = l.id) t
-- The VAT in the price, and what is left of it after discounts.
CROSS JOIN LATERAL (SELECT CASE WHEN o.tax_included THEN round(l.unit_price * l.quantity * t.rate / (10000.0 + t.rate)) ELSE 0 END AS goods,
                           CASE WHEN o.tax_included THEN t.tax ELSE 0 END AS tax) x;

CREATE OR REPLACE VIEW order_profit AS
SELECT o.id AS order_id, p.goods::bigint AS goods, p.cost::bigint AS cost
FROM orders o
CROSS JOIN LATERAL (
  SELECT coalesce(sum(s.goods - s.discounts - s.returns), 0) AS goods,
         CASE WHEN bool_or(l.unit_cost IS NULL AND l.quantity > s.restocked) THEN NULL
              ELSE coalesce(sum(l.unit_cost * (l.quantity - s.restocked)), 0) END AS cost
  FROM order_line l JOIN order_line_sales s ON s.order_line_id = l.id
  WHERE l.order_id = o.id) p;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION add_refund_line(p_refund_id bigint, p_order_line_id bigint, p_return_line_id bigint, p_quantity integer,
                                p_restock_type text, p_location_id bigint) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO refund_line (refund_id, order_line_id, return_line_id, quantity, restock_type, location_id, subtotal, discount, tax, tax_included)
  SELECT p_refund_id, l.id, p_return_line_id, p_quantity, p_restock_type, p_location_id, l.unit_price * p_quantity,
         round(d.amount * (x.done + p_quantity) / l.quantity) - round(d.amount * x.done / l.quantity),
         round(t.amount * (x.done + p_quantity) / l.quantity) - round(t.amount * x.done / l.quantity), o.tax_included
  FROM order_line l JOIN orders o ON o.id = l.order_id
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::numeric AS amount FROM discount_allocation WHERE order_line_id = l.id) d
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::numeric AS amount FROM tax_line WHERE order_line_id = l.id) t
  CROSS JOIN LATERAL (SELECT coalesce(sum(quantity), 0) AS done FROM refund_line WHERE order_line_id = l.id) x
  WHERE l.id = p_order_line_id;
$$;
-- +goose StatementEnd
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
  UPDATE refund SET adjustment = -least(v_fee, (SELECT sum(amount) FROM refund_line WHERE refund_id = f.id)) WHERE id = f.id;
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
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION add_order_item(p_order_id bigint, p_key uuid, p_variant_id bigint, p_quantity integer, p_tax_rate_bps integer,
                               p_actor_id bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  o             orders;
  v             record;
  v_line_id     bigint;
  v_fo_id       bigint;
  v_location_id bigint;
  v_pickup_id   bigint;
  v_method      text;
  v_units       bigint;
  v_price       bigint;
  v_tax         bigint;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  o := lock_order(p_order_id);
  SELECT (payload->>'order_line_id')::bigint INTO v_line_id FROM order_event
   WHERE order_id = o.id AND type = 'order_item_added' AND payload->>'key' = p_key::text;
  IF FOUND THEN RETURN v_line_id; END IF;
  IF o.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'ORDER_CANCELLED'; END IF;
  IF coalesce(p_quantity, 0) <= 0 THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;

  SELECT x.id, x.product_id, x.title AS variant_title, x.taxable, x.oversell, p.title, i.id AS item, i.sku, i.tracked, i.requires_shipping,
         EXISTS (SELECT 1 FROM product_option WHERE product_id = p.id) AS has_options
    INTO v
  FROM product_variant x JOIN product p ON p.id = x.product_id JOIN inventory_item i ON i.id = x.inventory_item_id
  WHERE x.id = p_variant_id AND p.status = 'active' AND on_channel(p.id, o.channel_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'ITEM_UNAVAILABLE'; END IF;
  -- The same rules as in place_order: quantity breaks look at every unit in the order, someone who only
  -- left an email gets no group price, and this order doesn't make its own customer a returning one.
  SELECT coalesce(sum(l.quantity - coalesce((SELECT sum(quantity) FROM refund_line WHERE order_line_id = l.id), 0)), 0) INTO v_units
  FROM order_line l WHERE l.order_id = o.id AND l.variant_id = v.id;
  v_price := variant_price(v.id, v_units + p_quantity, o.currency, o.channel_id, CASE WHEN NOT o.guest THEN o.customer_id END, o.id);
  v_tax := CASE WHEN v.taxable THEN round(v_price * p_quantity * p_tax_rate_bps / (10000.0 + CASE WHEN o.tax_included THEN p_tax_rate_bps ELSE 0 END)) ELSE 0 END;

  -- Where it ships from: with the rest of the order if there's enough there, or else the first location that has it.
  SELECT location_id INTO v_pickup_id FROM fulfillment_order WHERE order_id = o.id AND delivery_method = 'pickup' LIMIT 1;
  v_method := CASE WHEN NOT v.requires_shipping THEN 'none' WHEN v_pickup_id IS NULL THEN 'shipping' ELSE 'pickup' END;
  PERFORM 1 FROM stock_level WHERE inventory_item_id = v.item ORDER BY location_id FOR UPDATE;
  SELECT l.id INTO v_location_id
  FROM location l LEFT JOIN stock_level s ON s.location_id = l.id AND s.inventory_item_id = v.item
  WHERE (v_method <> 'pickup' OR l.id = v_pickup_id) AND (NOT v.tracked OR v.oversell OR s.available >= p_quantity)
  ORDER BY EXISTS (SELECT 1 FROM fulfillment_order f WHERE f.order_id = o.id AND f.location_id = l.id AND f.status IN ('open','in_progress')) DESC,
           l.priority, l.id LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'OUT_OF_STOCK'; END IF;

  INSERT INTO order_line (order_id, product_id, variant_id, inventory_item_id, title, variant_title, sku, unit_price, quantity, requires_shipping)
  VALUES (o.id, v.product_id, v.id, v.item, v.title, CASE WHEN v.has_options THEN v.variant_title END, v.sku, v_price, p_quantity, v.requires_shipping)
  RETURNING id INTO v_line_id;
  IF v_tax > 0 THEN INSERT INTO tax_line (order_line_id, title, rate_bps, amount) VALUES (v_line_id, 'VAT', p_tax_rate_bps, v_tax); END IF;
  SELECT id INTO v_fo_id FROM fulfillment_order
   WHERE order_id = o.id AND location_id = v_location_id AND delivery_method = v_method AND status IN ('open','in_progress') ORDER BY id LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO fulfillment_order (order_id, location_id, delivery_method) VALUES (o.id, v_location_id, v_method) RETURNING id INTO v_fo_id;
  END IF;
  INSERT INTO fulfillment_order_line (fulfillment_order_id, order_line_id, quantity, remaining_quantity) VALUES (v_fo_id, v_line_id, p_quantity, p_quantity);
  PERFORM move_stock(p_key, v_location_id, v.item, -p_quantity, p_quantity, 'order_edited', 'order', o.id, p_actor_id);

  UPDATE orders SET subtotal = subtotal + v_price * p_quantity, tax_total = tax_total + v_tax, closed_at = NULL WHERE id = o.id;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_item_added', p_actor_id,
    jsonb_build_object('key', p_key, 'order_line_id', v_line_id, 'title', v.title, 'quantity', p_quantity));
  RETURN v_line_id;
END $$;
-- +goose StatementEnd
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
                      shipping_total, tax_total, shipping_address, billing_address, note, guest)
  VALUES ('#' || nextval('order_number_seq'), v_customer_id, c.id, c.channel_id, c.email, c.phone, c.currency, v_subtotal,
          v_discount + v_ship_off, v_ship_price, v_tax, c.shipping_address, coalesce(c.billing_address, c.shipping_address), c.note, c.customer_id IS NULL)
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
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION add_order_item(p_order_id bigint, p_key uuid, p_variant_id bigint, p_quantity integer, p_tax_rate_bps integer,
                               p_actor_id bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  o             orders;
  v             record;
  v_line_id     bigint;
  v_fo_id       bigint;
  v_location_id bigint;
  v_pickup_id   bigint;
  v_method      text;
  v_units       bigint;
  v_price       bigint;
  v_tax         bigint;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  o := lock_order(p_order_id);
  SELECT (payload->>'order_line_id')::bigint INTO v_line_id FROM order_event
   WHERE order_id = o.id AND type = 'order_item_added' AND payload->>'key' = p_key::text;
  IF FOUND THEN RETURN v_line_id; END IF;
  IF o.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'ORDER_CANCELLED'; END IF;
  IF coalesce(p_quantity, 0) <= 0 THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;

  SELECT x.id, x.product_id, x.title AS variant_title, x.taxable, x.oversell, p.title, i.id AS item, i.sku, i.tracked, i.requires_shipping,
         EXISTS (SELECT 1 FROM product_option WHERE product_id = p.id) AS has_options
    INTO v
  FROM product_variant x JOIN product p ON p.id = x.product_id JOIN inventory_item i ON i.id = x.inventory_item_id
  WHERE x.id = p_variant_id AND p.status = 'active' AND on_channel(p.id, o.channel_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'ITEM_UNAVAILABLE'; END IF;
  -- The same rules as in place_order: quantity breaks look at every unit in the order, someone who only
  -- left an email gets no group price, and this order doesn't make its own customer a returning one.
  SELECT coalesce(sum(l.quantity - coalesce((SELECT sum(quantity) FROM refund_line WHERE order_line_id = l.id), 0)), 0) INTO v_units
  FROM order_line l WHERE l.order_id = o.id AND l.variant_id = v.id;
  v_price := variant_price(v.id, v_units + p_quantity, o.currency, o.channel_id, CASE WHEN NOT o.guest THEN o.customer_id END, o.id);
  v_tax := CASE WHEN v.taxable THEN round(v_price * p_quantity * p_tax_rate_bps / 10000.0) ELSE 0 END;

  -- Where it ships from: with the rest of the order if there's enough there, or else the first location that has it.
  SELECT location_id INTO v_pickup_id FROM fulfillment_order WHERE order_id = o.id AND delivery_method = 'pickup' LIMIT 1;
  v_method := CASE WHEN NOT v.requires_shipping THEN 'none' WHEN v_pickup_id IS NULL THEN 'shipping' ELSE 'pickup' END;
  PERFORM 1 FROM stock_level WHERE inventory_item_id = v.item ORDER BY location_id FOR UPDATE;
  SELECT l.id INTO v_location_id
  FROM location l LEFT JOIN stock_level s ON s.location_id = l.id AND s.inventory_item_id = v.item
  WHERE (v_method <> 'pickup' OR l.id = v_pickup_id) AND (NOT v.tracked OR v.oversell OR s.available >= p_quantity)
  ORDER BY EXISTS (SELECT 1 FROM fulfillment_order f WHERE f.order_id = o.id AND f.location_id = l.id AND f.status IN ('open','in_progress')) DESC,
           l.priority, l.id LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'OUT_OF_STOCK'; END IF;

  INSERT INTO order_line (order_id, product_id, variant_id, inventory_item_id, title, variant_title, sku, unit_price, quantity, requires_shipping)
  VALUES (o.id, v.product_id, v.id, v.item, v.title, CASE WHEN v.has_options THEN v.variant_title END, v.sku, v_price, p_quantity, v.requires_shipping)
  RETURNING id INTO v_line_id;
  IF v_tax > 0 THEN INSERT INTO tax_line (order_line_id, title, rate_bps, amount) VALUES (v_line_id, 'VAT', p_tax_rate_bps, v_tax); END IF;
  SELECT id INTO v_fo_id FROM fulfillment_order
   WHERE order_id = o.id AND location_id = v_location_id AND delivery_method = v_method AND status IN ('open','in_progress') ORDER BY id LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO fulfillment_order (order_id, location_id, delivery_method) VALUES (o.id, v_location_id, v_method) RETURNING id INTO v_fo_id;
  END IF;
  INSERT INTO fulfillment_order_line (fulfillment_order_id, order_line_id, quantity, remaining_quantity) VALUES (v_fo_id, v_line_id, p_quantity, p_quantity);
  PERFORM move_stock(p_key, v_location_id, v.item, -p_quantity, p_quantity, 'order_edited', 'order', o.id, p_actor_id);

  UPDATE orders SET subtotal = subtotal + v_price * p_quantity, tax_total = tax_total + v_tax, closed_at = NULL WHERE id = o.id;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_item_added', p_actor_id,
    jsonb_build_object('key', p_key, 'order_line_id', v_line_id, 'title', v.title, 'quantity', p_quantity));
  RETURN v_line_id;
END $$;
-- +goose StatementEnd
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
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION add_refund_line(p_refund_id bigint, p_order_line_id bigint, p_return_line_id bigint, p_quantity integer,
                                p_restock_type text, p_location_id bigint) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO refund_line (refund_id, order_line_id, return_line_id, quantity, restock_type, location_id, subtotal, discount, tax)
  SELECT p_refund_id, l.id, p_return_line_id, p_quantity, p_restock_type, p_location_id, l.unit_price * p_quantity,
         round(d.amount * (x.done + p_quantity) / l.quantity) - round(d.amount * x.done / l.quantity),
         round(t.amount * (x.done + p_quantity) / l.quantity) - round(t.amount * x.done / l.quantity)
  FROM order_line l
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::numeric AS amount FROM discount_allocation WHERE order_line_id = l.id) d
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::numeric AS amount FROM tax_line WHERE order_line_id = l.id) t
  CROSS JOIN LATERAL (SELECT coalesce(sum(quantity), 0) AS done FROM refund_line WHERE order_line_id = l.id) x
  WHERE l.id = p_order_line_id;
$$;
-- +goose StatementEnd

CREATE OR REPLACE VIEW order_profit AS
SELECT o.id AS order_id, p.goods::bigint AS goods, p.cost::bigint AS cost
FROM orders o
CROSS JOIN LATERAL (
  SELECT coalesce(sum(l.unit_price * l.quantity - d.amount - r.amount), 0) AS goods,
         CASE WHEN bool_or(l.unit_cost IS NULL AND l.quantity > r.restocked) THEN NULL
              ELSE coalesce(sum(l.unit_cost * (l.quantity - r.restocked)), 0) END AS cost
  FROM order_line l
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS amount FROM discount_allocation WHERE order_line_id = l.id) d
  CROSS JOIN LATERAL (SELECT coalesce(sum(subtotal - discount), 0) AS amount,
                             coalesce(sum(quantity) FILTER (WHERE restock_type <> 'no_restock'), 0) AS restocked
                      FROM refund_line WHERE order_line_id = l.id) r
  WHERE l.order_id = o.id) p;
DROP VIEW order_line_sales;
CREATE OR REPLACE VIEW order_balance AS
SELECT o.id AS order_id, o.number, o.total AS original_total, o.total - r.reduced AS current_total, p.paid, p.refunded,
       p.paid - p.refunded - (o.total - r.reduced) AS balance
FROM orders o
CROSS JOIN LATERAL (
  SELECT coalesce((SELECT sum(l.subtotal - l.discount + l.tax) FROM refund_line l JOIN refund f ON f.id = l.refund_id WHERE f.order_id = o.id), 0)
       + coalesce((SELECT sum(f.adjustment) FROM refund f WHERE f.order_id = o.id), 0) AS reduced) r
CROSS JOIN LATERAL (
  SELECT coalesce(sum(t.amount) FILTER (WHERE t.kind IN ('sale', 'capture')), 0) AS paid,
         coalesce(sum(t.amount) FILTER (WHERE t.kind = 'refund'), 0) AS refunded
  FROM payment_transaction t WHERE t.order_id = o.id AND t.status = 'success') p;

ALTER TABLE refund_line DROP COLUMN amount, DROP COLUMN tax_included;
ALTER TABLE order_shipping_line DROP COLUMN tax;
ALTER TABLE orders ALTER COLUMN total SET EXPRESSION AS (subtotal - discount_total + shipping_total + tax_total);
ALTER TABLE orders DROP COLUMN tax_included;
