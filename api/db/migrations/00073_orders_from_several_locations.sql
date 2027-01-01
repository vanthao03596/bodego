-- Three mistakes: an order needed one location with everything in it, a cancelled order kept the use of its discount code,
-- and saving a product could deadlock with stock that moved.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_code text := pg_get_functiondef(p_function);
BEGIN
  IF position(p_from IN v_code) = 0 THEN RAISE EXCEPTION '% has no %', p_function, p_from; END IF;
  EXECUTE replace(v_code, p_from, p_to);
END $$;
-- +goose StatementEnd
-- +goose StatementBegin
-- Replaces what stands from one text up to another.
CREATE OR REPLACE FUNCTION pg_temp.change_part(p_function regproc, p_from text, p_until text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_code text := pg_get_functiondef(p_function);
  v_rest text := substr(v_code, strpos(v_code, p_from));
BEGIN
  IF strpos(v_code, p_from) = 0 OR strpos(v_rest, p_until) = 0 THEN RAISE EXCEPTION '% has no part from % to %', p_function, p_from, p_until; END IF;
  EXECUTE left(v_code, strpos(v_code, p_from) - 1) || p_to || substr(v_rest, strpos(v_rest, p_until));
END $$;
-- +goose StatementEnd

-- Each product looks in stock when one location has enough of it, but a cart with products of two locations couldn't be
-- ordered. Now every location ships its part. A product goes from one location as a whole, which is also what the website
-- and the panel count as available.
-- +goose StatementBegin
CREATE FUNCTION allocate_order(p_order_id bigint, p_key uuid, p_pickup_location_id bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_left        bigint[];  -- Items that no location ships yet.
  v_items       bigint[];
  v_location_id bigint;
  r             record;
BEGIN
  SELECT array_agg(DISTINCT inventory_item_id) INTO v_left FROM order_line WHERE order_id = p_order_id;
  PERFORM lock_items(v_left);
  WHILE cardinality(v_left) > 0 LOOP
    -- The one that can send the most, for as few parcels as possible. What is also sold without stock comes from where
    -- there is some, if anywhere.
    SELECT l.id, array_agg(n.item) INTO v_location_id, v_items
    FROM (SELECT i.id AS item, i.tracked, bool_or(v.oversell) AS oversell, sum(ol.quantity) AS quantity
          FROM order_line ol JOIN product_variant v ON v.id = ol.variant_id JOIN inventory_item i ON i.id = ol.inventory_item_id
          WHERE ol.order_id = p_order_id AND i.id = ANY (v_left) GROUP BY i.id) n
    CROSS JOIN location l LEFT JOIN stock_level s ON s.location_id = l.id AND s.inventory_item_id = n.item
    WHERE (p_pickup_location_id IS NULL OR l.id = p_pickup_location_id) AND (NOT n.tracked OR n.oversell OR s.available >= n.quantity)
    GROUP BY l.id
    ORDER BY count(*) DESC, count(*) FILTER (WHERE n.tracked AND s.available >= n.quantity) DESC, count(s.location_id) DESC, l.priority, l.id LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'OUT_OF_STOCK'; END IF;

    FOR r IN SELECT inventory_item_id AS item, sum(quantity)::integer AS quantity FROM order_line
             WHERE order_id = p_order_id AND inventory_item_id = ANY (v_items) GROUP BY 1 ORDER BY 1 LOOP
      PERFORM move_stock(p_key, v_location_id, r.item, -r.quantity, r.quantity, 'order_created', 'order', p_order_id, NULL);
    END LOOP;
    -- What has to be shipped, and what doesn't, are apart.
    INSERT INTO fulfillment_order (order_id, location_id, delivery_method)
    SELECT p_order_id, v_location_id, CASE WHEN NOT requires_shipping THEN 'none' WHEN p_pickup_location_id IS NULL THEN 'shipping' ELSE 'pickup' END
    FROM order_line WHERE order_id = p_order_id AND inventory_item_id = ANY (v_items) GROUP BY requires_shipping ORDER BY requires_shipping DESC;
    INSERT INTO fulfillment_order_line (fulfillment_order_id, order_line_id, quantity, remaining_quantity)
    SELECT f.id, l.id, l.quantity, l.quantity
    FROM order_line l JOIN fulfillment_order f ON f.order_id = l.order_id AND f.location_id = v_location_id AND (f.delivery_method <> 'none') = l.requires_shipping
    WHERE l.order_id = p_order_id AND l.inventory_item_id = ANY (v_items) ORDER BY l.id;
    v_left := ARRAY(SELECT unnest(v_left) EXCEPT SELECT unnest(v_items));
  END LOOP;
END $$;
-- +goose StatementEnd
SELECT pg_temp.change_part('place_order', '  -- 8. ', '  -- 10. ',
  E'  -- 8, 9. Lấy hàng ở các kho, và ghi việc mỗi kho cần giao\n  PERFORM allocate_order(v_order_id, c.id, c.pickup_location_id);\n\n');
SELECT pg_temp.change('place_order', E'  v_fo_id       bigint;\n', '');
SELECT pg_temp.change('place_order', E'  v_location_id bigint;\n', '');

-- An online order that wasn't paid in time cancels itself, and its customer was told that they had used their code.
-- +goose StatementBegin
SELECT pg_temp.change('cancel_order', 'THEN RAISE EXCEPTION ''ORDER_ALREADY_FULFILLED''; END IF;', 'THEN RAISE EXCEPTION ''ORDER_ALREADY_FULFILLED''; END IF;

  -- Trả lại lượt dùng mã giảm giá. Trước khi động tới kho, vì place_order cũng khoá mã rồi mới tới kho.
  PERFORM 1 FROM discount WHERE id IN (SELECT discount_id FROM discount_redemption WHERE order_id = o.id) ORDER BY id FOR NO KEY UPDATE;
  WITH given AS (DELETE FROM discount_redemption WHERE order_id = o.id RETURNING discount_id)
  UPDATE discount SET used_count = used_count - 1 WHERE id IN (SELECT discount_id FROM given) AND (usage_limit IS NOT NULL OR once_per_customer);');
-- +goose StatementEnd
DELETE FROM discount_redemption r USING orders o WHERE o.id = r.order_id AND o.cancelled_at IS NOT NULL;
UPDATE discount d SET used_count = (SELECT count(*) FROM discount_redemption r WHERE r.discount_id = d.id) WHERE usage_limit IS NOT NULL OR once_per_customer;

-- Postgres locks a row harder when a column changes that a foreign key could refer to, so that whoever refers to the row
-- waits: purchase orders, transfers and orders for a product that is being saved, and the other way round. Nothing refers
-- to an SKU, and with a condition on its index Postgres knows that.
ALTER TABLE inventory_item DROP CONSTRAINT inventory_item_sku_key;
CREATE UNIQUE INDEX inventory_item_sku_key ON inventory_item (sku) WHERE sku IS NOT NULL;

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_code text := pg_get_functiondef(p_function);
BEGIN
  IF position(p_from IN v_code) = 0 THEN RAISE EXCEPTION '% has no %', p_function, p_from; END IF;
  EXECUTE replace(v_code, p_from, p_to);
END $$;
-- +goose StatementEnd
-- +goose StatementBegin
-- Replaces what stands from one text up to another.
CREATE OR REPLACE FUNCTION pg_temp.change_part(p_function regproc, p_from text, p_until text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_code text := pg_get_functiondef(p_function);
  v_rest text := substr(v_code, strpos(v_code, p_from));
BEGIN
  IF strpos(v_code, p_from) = 0 OR strpos(v_rest, p_until) = 0 THEN RAISE EXCEPTION '% has no part from % to %', p_function, p_from, p_until; END IF;
  EXECUTE left(v_code, strpos(v_code, p_from) - 1) || p_to || substr(v_rest, strpos(v_rest, p_until));
END $$;
-- +goose StatementEnd

DROP INDEX inventory_item_sku_key;
ALTER TABLE inventory_item ADD CONSTRAINT inventory_item_sku_key UNIQUE (sku);
SELECT pg_temp.change_part('cancel_order', '  -- Trả lại lượt dùng mã giảm giá.', '  IF EXISTS (SELECT 1 FROM fulfillment_order_line', '');
SELECT pg_temp.change('place_order', E'  v_line_id     bigint;\n', E'  v_line_id     bigint;\n  v_fo_id       bigint;\n');
SELECT pg_temp.change('place_order', E'v_new boolean := false;\n', E'v_new boolean := false;\n  v_location_id bigint;\n');
-- +goose StatementBegin
SELECT pg_temp.change_part('place_order', '  -- 8, 9. ', '  -- 10. ', $old$  -- 8. Chọn kho đầu tiên đủ hàng cho cả đơn. Khoá theo cùng một thứ tự nên hai đơn không chờ chéo nhau.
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

$old$);
-- +goose StatementEnd
DROP FUNCTION allocate_order(bigint, uuid, bigint);
