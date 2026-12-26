-- +goose Up

-- 1. PRODUCT CATEGORIES
CREATE TABLE category (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL
);
CREATE UNIQUE INDEX category_name_key ON category (lower(name));
-- Numbers from before this table existed keep working under a placeholder name.
INSERT INTO category (id, name) OVERRIDING SYSTEM VALUE
  SELECT DISTINCT category_id, 'Category ' || category_id FROM product WHERE category_id IS NOT NULL;
SELECT setval(pg_get_serial_sequence('category', 'id'), coalesce(max(id), 0) + 1, false) FROM category;
ALTER TABLE product ADD CONSTRAINT product_category_id_fkey FOREIGN KEY (category_id) REFERENCES category ON DELETE SET NULL;
CREATE INDEX ON product (category_id);

-- 2. CHANNELS: a product is on sale there once its date has come. No channel: an order that staff enter.
CREATE FUNCTION on_channel(p_product_id bigint, p_channel_id bigint) RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT p_channel_id IS NULL OR EXISTS (SELECT 1 FROM product_publication
     WHERE channel_id = p_channel_id AND product_id = p_product_id AND publish_at <= now()) $$;

-- 3. CARTS AND ORDERS
ALTER TABLE location ADD COLUMN pickup boolean NOT NULL DEFAULT false;       -- customers can collect their order here
ALTER TABLE cart ADD COLUMN draft boolean NOT NULL DEFAULT false;            -- entered by staff, not the customer's own cart
ALTER TABLE cart ADD COLUMN pickup_location_id bigint REFERENCES location;   -- NULL = delivered
UPDATE cart SET draft = true WHERE channel_id IS NULL;
ALTER TABLE orders ADD COLUMN note text;                                     -- staff can still change it, the cart is history
UPDATE orders o SET note = c.note FROM cart c WHERE c.id = o.cart_id AND c.note IS NOT NULL;
ALTER TABLE order_return ADD COLUMN decline_reason text;

-- The same as before, plus: channel dates, collecting at a location, blocked customers and the note.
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
                      shipping_total, tax_total, shipping_address, billing_address, note)
  VALUES ('#' || nextval('order_number_seq'), v_customer_id, c.id, c.channel_id, c.email, c.phone, c.currency, v_subtotal,
          v_discount + v_ship_off, v_ship_price, v_tax, c.shipping_address, coalesce(c.billing_address, c.shipping_address), c.note)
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
  FOR r IN SELECT id FROM location WHERE c.pickup_location_id IS NULL OR id = c.pickup_location_id ORDER BY priority, id LOOP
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

-- Adds a product to an order that was placed already, at today's price and without discounts.
-- The shipping price stays the same. Returns order_line.id.
-- +goose StatementBegin
CREATE FUNCTION add_order_item(p_order_id bigint, p_key uuid, p_variant_id bigint, p_quantity integer, p_tax_rate_bps integer,
                               p_actor_id bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  o             orders;
  v             record;
  v_line_id     bigint;
  v_fo_id       bigint;
  v_location_id bigint;
  v_pickup_id   bigint;
  v_method      text;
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
  v_price := variant_price(v.id, p_quantity, o.currency, o.channel_id, o.customer_id);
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

-- 4. RETURNS that a customer asks for first: approve or decline.
DROP FUNCTION create_return(bigint, uuid, jsonb, bigint, bigint);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION create_return(p_order_id bigint, p_key uuid, p_lines jsonb, p_shipping_fee bigint DEFAULT 0, p_actor_id bigint DEFAULT NULL,
                                         p_requested boolean DEFAULT false)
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

  INSERT INTO order_return (order_id, name, status, shipping_fee, idempotency_key)
  VALUES (o.id, o.number || '-R' || (SELECT count(*) + 1 FROM order_return WHERE order_id = o.id),
          CASE WHEN p_requested THEN 'requested' ELSE 'open' END, p_shipping_fee, p_key) RETURNING * INTO t;
  INSERT INTO return_line (return_id, fulfillment_id, fulfillment_order_line_id, quantity, reason, note, restocking_fee)
  SELECT t.id, x.fulfillment_id, x.fulfillment_order_line_id, x.quantity, x.reason, x.note, coalesce(x.restocking_fee, 0)
  FROM jsonb_to_recordset(p_lines) AS x(fulfillment_id bigint, fulfillment_order_line_id bigint, quantity integer, reason text, note text, restocking_fee bigint);
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, CASE WHEN p_requested THEN 'order_return_requested' ELSE 'order_return_created' END, p_actor_id, jsonb_build_object('return', t.name));
  RETURN t.id;
END $$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE FUNCTION answer_return(p_return_id bigint, p_approve boolean, p_reason text DEFAULT NULL, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  o orders;
  t order_return;
BEGIN
  SELECT * INTO t FROM order_return WHERE id = p_return_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_FOUND'; END IF;
  o := lock_order(t.order_id);
  SELECT * INTO t FROM order_return WHERE id = p_return_id;                -- again, now that it's locked
  IF t.status = (CASE WHEN p_approve THEN 'open' ELSE 'declined' END) THEN RETURN; END IF;  -- a double click
  IF t.status <> 'requested' THEN RAISE EXCEPTION 'RETURN_NOT_REQUESTED'; END IF;
  UPDATE order_return SET status = CASE WHEN p_approve THEN 'open' ELSE 'declined' END,
         closed_at = CASE WHEN NOT p_approve THEN now() END, decline_reason = CASE WHEN NOT p_approve THEN p_reason END WHERE id = t.id;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload)
  VALUES (o.id, CASE WHEN p_approve THEN 'order_return_approved' ELSE 'order_return_declined' END, p_actor_id, jsonb_build_object('return', t.name));
END $$;
-- +goose StatementEnd

-- 5. STOCK: what's set aside, and what's on its way
DROP FUNCTION move_stock(uuid, bigint, bigint, integer, integer, text, text, bigint, bigint);
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION move_stock(p_key uuid, p_location_id bigint, p_inventory_item_id bigint, p_available integer, p_committed integer,
                           p_reason text, p_reference_type text, p_reference_id bigint, p_actor_id bigint,
                           p_unavailable integer DEFAULT 0, p_incoming integer DEFAULT 0) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE s stock_level;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM inventory_item WHERE id = p_inventory_item_id AND tracked) THEN RETURN; END IF;
  INSERT INTO stock_level (location_id, inventory_item_id) VALUES (p_location_id, p_inventory_item_id) ON CONFLICT DO NOTHING;
  UPDATE stock_level SET available = available + p_available, committed = committed + p_committed,
                         unavailable = unavailable + p_unavailable, incoming = incoming + p_incoming
   WHERE location_id = p_location_id AND inventory_item_id = p_inventory_item_id RETURNING * INTO s;
  INSERT INTO stock_movement (idempotency_key, location_id, inventory_item_id, state, delta, quantity_after, reason, reference_type, reference_id, actor_id)
  SELECT p_key, p_location_id, p_inventory_item_id, m.state, m.delta, m.quantity_after, p_reason, p_reference_type, p_reference_id, p_actor_id
  FROM (VALUES ('available', p_available, s.available), ('committed', p_committed, s.committed),
               ('unavailable', p_unavailable, s.unavailable), ('incoming', p_incoming, s.incoming)) AS m(state, delta, quantity_after)
  WHERE m.delta <> 0;
END $$;
-- +goose StatementEnd

-- p_delta > 0 sets units aside, so they can't be sold; p_delta < 0 puts them back on sale. Returns what's available now.
-- +goose StatementBegin
CREATE FUNCTION set_aside_stock(p_location_id bigint, p_inventory_item_id bigint, p_key uuid, p_delta integer, p_reason text, p_actor_id bigint DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql AS $$
DECLARE s stock_level;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  IF coalesce(p_delta, 0) = 0 THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;
  IF NOT EXISTS (SELECT 1 FROM inventory_item WHERE id = p_inventory_item_id AND tracked) THEN RAISE EXCEPTION 'ITEM_NOT_TRACKED'; END IF;
  INSERT INTO stock_level (location_id, inventory_item_id) VALUES (p_location_id, p_inventory_item_id) ON CONFLICT DO NOTHING;
  SELECT * INTO s FROM stock_level WHERE location_id = p_location_id AND inventory_item_id = p_inventory_item_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM stock_movement WHERE idempotency_key = p_key) THEN
    IF NOT EXISTS (SELECT 1 FROM stock_movement WHERE idempotency_key = p_key AND location_id = p_location_id AND inventory_item_id = p_inventory_item_id
                     AND state = 'unavailable' AND delta = p_delta) THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN s.available;
  END IF;
  IF p_delta > s.available THEN RAISE EXCEPTION 'NOT_ENOUGH_STOCK' USING DETAIL = jsonb_build_object('available', s.available)::text; END IF;
  IF -p_delta > s.unavailable THEN RAISE EXCEPTION 'NOT_ENOUGH_SET_ASIDE' USING DETAIL = jsonb_build_object('available', s.unavailable)::text; END IF;
  PERFORM move_stock(p_key, p_location_id, p_inventory_item_id, -p_delta, 0, p_reason, NULL, NULL, p_actor_id, p_delta);
  RETURN s.available - p_delta;
END $$;
-- +goose StatementEnd

CREATE TABLE stock_transfer (                  -- stock on its way: from another location, or from a supplier
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  from_location_id bigint REFERENCES location, -- NULL = from a supplier
  to_location_id   bigint NOT NULL REFERENCES location,
  reference        text NOT NULL DEFAULT '',   -- supplier, invoice number...
  expected_on      date,
  status           text NOT NULL DEFAULT 'in_transit' CHECK (status IN ('in_transit','received','cancelled')),
  idempotency_key  uuid NOT NULL UNIQUE,
  actor_id         bigint,
  created_at       timestamptz NOT NULL DEFAULT now(),
  closed_at        timestamptz,
  CHECK (from_location_id IS DISTINCT FROM to_location_id)
);
CREATE INDEX ON stock_transfer (created_at DESC, id DESC);
CREATE TABLE stock_transfer_line (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_id       bigint NOT NULL REFERENCES stock_transfer,
  inventory_item_id bigint NOT NULL REFERENCES inventory_item,
  quantity          integer NOT NULL CHECK (quantity > 0),
  received          integer NOT NULL DEFAULT 0,
  CHECK (received BETWEEN 0 AND quantity),
  UNIQUE (transfer_id, inventory_item_id)
);
CREATE INDEX ON stock_transfer_line (inventory_item_id);

-- Sends stock off. p_lines: [{"inventory_item_id": 1, "quantity": 10}]. Returns stock_transfer.id.
-- +goose StatementBegin
CREATE FUNCTION create_transfer(p_key uuid, p_from_location_id bigint, p_to_location_id bigint, p_reference text, p_expected_on date, p_lines jsonb,
                                p_actor_id bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  v_id bigint;
  s    stock_level;
  r    record;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  INSERT INTO stock_transfer (from_location_id, to_location_id, reference, expected_on, idempotency_key, actor_id)
  VALUES (p_from_location_id, p_to_location_id, coalesce(p_reference, ''), p_expected_on, p_key, p_actor_id)
  ON CONFLICT (idempotency_key) DO NOTHING RETURNING id INTO v_id;
  IF NOT FOUND THEN RETURN (SELECT id FROM stock_transfer WHERE idempotency_key = p_key); END IF;
  INSERT INTO stock_transfer_line (transfer_id, inventory_item_id, quantity)
  SELECT v_id, x.inventory_item_id, x.quantity FROM jsonb_to_recordset(p_lines) AS x(inventory_item_id bigint, quantity integer);
  IF NOT FOUND THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;
  IF EXISTS (SELECT 1 FROM stock_transfer_line l JOIN inventory_item i ON i.id = l.inventory_item_id WHERE l.transfer_id = v_id AND NOT i.tracked)
  THEN RAISE EXCEPTION 'ITEM_NOT_TRACKED'; END IF;

  FOR r IN SELECT inventory_item_id AS item, quantity FROM stock_transfer_line WHERE transfer_id = v_id ORDER BY inventory_item_id LOOP
    IF p_from_location_id IS NOT NULL THEN
      SELECT * INTO s FROM stock_level WHERE location_id = p_from_location_id AND inventory_item_id = r.item FOR UPDATE;
      IF coalesce(s.available, 0) < r.quantity THEN
        RAISE EXCEPTION 'NOT_ENOUGH_STOCK' USING DETAIL = jsonb_build_object('available', coalesce(s.available, 0), 'item', (
          SELECT concat_ws(', ', p.title, nullif(v.title, 'Default Title')) FROM product_variant v JOIN product p ON p.id = v.product_id WHERE v.inventory_item_id = r.item))::text;
      END IF;
      PERFORM move_stock(p_key, p_from_location_id, r.item, -r.quantity, 0, 'transfer_sent', 'transfer', v_id, p_actor_id);
    END IF;
    PERFORM move_stock(p_key, p_to_location_id, r.item, 0, 0, 'transfer_sent', 'transfer', v_id, p_actor_id, 0, r.quantity);
  END LOOP;
  RETURN v_id;
END $$;
-- +goose StatementEnd

-- Takes in what arrived. It can come in parts. p_lines: [{"line_id": 1, "quantity": 4}]
-- +goose StatementBegin
CREATE FUNCTION receive_transfer(p_transfer_id bigint, p_key uuid, p_lines jsonb, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  t stock_transfer;
  r record;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  SELECT * INTO t FROM stock_transfer WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TRANSFER_NOT_FOUND'; END IF;
  IF EXISTS (SELECT 1 FROM stock_movement WHERE idempotency_key = p_key) THEN
    IF NOT EXISTS (SELECT 1 FROM stock_movement WHERE idempotency_key = p_key AND reference_type = 'transfer' AND reference_id = t.id)
    THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN;
  END IF;
  IF t.status <> 'in_transit' THEN RAISE EXCEPTION 'TRANSFER_NOT_OPEN'; END IF;
  IF jsonb_array_length(coalesce(p_lines, '[]')) = 0 OR EXISTS (
    SELECT 1 FROM (SELECT line_id, sum(quantity) AS quantity, bool_and(coalesce(quantity, 0) > 0) AS valid
                   FROM jsonb_to_recordset(p_lines) AS j(line_id bigint, quantity integer) GROUP BY 1) w
    LEFT JOIN stock_transfer_line l ON l.id = w.line_id AND l.transfer_id = t.id
    WHERE l.id IS NULL OR NOT w.valid OR w.quantity > l.quantity - l.received
  ) THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;

  FOR r IN SELECT l.id, l.inventory_item_id AS item, sum(j.quantity)::integer AS quantity
           FROM jsonb_to_recordset(p_lines) AS j(line_id bigint, quantity integer) JOIN stock_transfer_line l ON l.id = j.line_id
           GROUP BY l.id ORDER BY l.inventory_item_id LOOP
    UPDATE stock_transfer_line SET received = received + r.quantity WHERE id = r.id;
    PERFORM move_stock(p_key, t.to_location_id, r.item, r.quantity, 0, 'transfer_received', 'transfer', t.id, p_actor_id, 0, -r.quantity);
  END LOOP;
  UPDATE stock_transfer SET status = 'received', closed_at = now()
   WHERE id = t.id AND NOT EXISTS (SELECT 1 FROM stock_transfer_line WHERE transfer_id = t.id AND received < quantity);
END $$;
-- +goose StatementEnd

-- What hasn't arrived isn't coming any more. It goes back to the location it left from.
-- +goose StatementBegin
CREATE FUNCTION cancel_transfer(p_transfer_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  t     stock_transfer;
  r     record;
  v_key uuid := gen_random_uuid();
BEGIN
  SELECT * INTO t FROM stock_transfer WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TRANSFER_NOT_FOUND'; END IF;
  IF t.status <> 'in_transit' THEN RETURN; END IF;
  FOR r IN SELECT inventory_item_id AS item, quantity - received AS quantity FROM stock_transfer_line
           WHERE transfer_id = t.id AND received < quantity ORDER BY inventory_item_id LOOP
    PERFORM move_stock(v_key, t.to_location_id, r.item, 0, 0, 'transfer_cancelled', 'transfer', t.id, p_actor_id, 0, -r.quantity);
    IF t.from_location_id IS NOT NULL THEN
      PERFORM move_stock(v_key, t.from_location_id, r.item, r.quantity, 0, 'transfer_cancelled', 'transfer', t.id, p_actor_id);
    END IF;
  END LOOP;
  UPDATE stock_transfer SET closed_at = now(),
    status = CASE WHEN EXISTS (SELECT 1 FROM stock_transfer_line WHERE transfer_id = t.id AND received > 0) THEN 'received' ELSE 'cancelled' END
   WHERE id = t.id;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION cancel_transfer, receive_transfer, create_transfer, set_aside_stock, answer_return, add_order_item;
DROP TABLE stock_transfer_line, stock_transfer;
DROP FUNCTION move_stock;
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION move_stock(p_key uuid, p_location_id bigint, p_inventory_item_id bigint, p_available integer, p_committed integer,
                           p_reason text, p_reference_type text, p_reference_id bigint, p_actor_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE s stock_level;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM inventory_item WHERE id = p_inventory_item_id AND tracked) THEN RETURN; END IF;
  INSERT INTO stock_level (location_id, inventory_item_id) VALUES (p_location_id, p_inventory_item_id) ON CONFLICT DO NOTHING;
  UPDATE stock_level SET available = available + p_available, committed = committed + p_committed
   WHERE location_id = p_location_id AND inventory_item_id = p_inventory_item_id RETURNING * INTO s;
  INSERT INTO stock_movement (idempotency_key, location_id, inventory_item_id, state, delta, quantity_after, reason, reference_type, reference_id, actor_id)
  SELECT p_key, p_location_id, p_inventory_item_id, m.state, m.delta, m.quantity_after, p_reason, p_reference_type, p_reference_id, p_actor_id
  FROM (VALUES ('available', p_available, s.available), ('committed', p_committed, s.committed)) AS m(state, delta, quantity_after)
  WHERE m.delta <> 0;
END $$;
-- +goose StatementEnd
DROP FUNCTION create_return;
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
ALTER TABLE order_return DROP COLUMN decline_reason;
ALTER TABLE orders DROP COLUMN note;
ALTER TABLE cart DROP COLUMN pickup_location_id, DROP COLUMN draft;
ALTER TABLE location DROP COLUMN pickup;
DROP FUNCTION on_channel;
DROP INDEX product_category_id_idx;
ALTER TABLE product DROP CONSTRAINT product_category_id_fkey;
DROP TABLE category;
