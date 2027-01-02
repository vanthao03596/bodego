-- An order that no location could send alone ships from several. Staff can still make one parcel of it, or send its
-- products from another location than the one that was chosen.

-- +goose Up
-- The order that the goods of a transfer are for.
ALTER TABLE stock_transfer ADD COLUMN order_id bigint REFERENCES orders;
CREATE INDEX stock_transfer_order_id_idx ON stock_transfer (order_id) WHERE order_id IS NOT NULL;

-- Ships products of a fulfillment order from another location. The one that kept them for the order can sell them again,
-- and the other keeps some instead. With p_transfer, what the other doesn't have is sent there from the first one.
-- Without it that is refused. NULL for p_lines is everything that hasn't shipped.
-- +goose StatementBegin
CREATE FUNCTION move_items(p_order_id bigint, p_key uuid, p_fulfillment_order_id bigint, p_location_id bigint, p_lines jsonb DEFAULT NULL,
                           p_transfer boolean DEFAULT false, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  o             orders;
  fo            fulfillment_order;
  r             record;
  v_to_name     text;
  v_to_id       bigint;
  v_missing     integer;
  v_sent        jsonb := '[]';
  v_transfer_id bigint;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  o := lock_order(p_order_id);
  IF EXISTS (SELECT 1 FROM order_event WHERE order_id = o.id AND type = 'order_items_moved' AND payload->>'key' = p_key::text) THEN RETURN; END IF;
  IF o.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'ORDER_CANCELLED'; END IF;
  SELECT * INTO fo FROM fulfillment_order WHERE id = p_fulfillment_order_id AND order_id = o.id;
  IF NOT FOUND THEN RAISE EXCEPTION 'FULFILLMENT_ORDER_NOT_FOUND'; END IF;
  -- Customers know where they pick something up, and what needs no shipping makes no parcel.
  IF fo.delivery_method <> 'shipping' THEN RAISE EXCEPTION 'NOT_SHIPPED_TO_CUSTOMER'; END IF;
  IF fo.location_id = p_location_id THEN RAISE EXCEPTION 'SAME_LOCATION'; END IF;
  SELECT name INTO v_to_name FROM location WHERE id = p_location_id FOR KEY SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LOCATION_NOT_FOUND'; END IF;

  PERFORM lock_items(ARRAY(SELECT ol.inventory_item_id FROM open_lines(o.id, fo.id, p_lines) x JOIN order_line ol ON ol.id = x.order_line_id));
  INSERT INTO order_event (order_id, type, actor_id, payload)
  SELECT o.id, 'order_items_moved', p_actor_id, jsonb_build_object('key', p_key, 'quantity', sum(x.quantity), 'from', max(l.name), 'to', v_to_name)
  FROM open_lines(o.id, fo.id, p_lines) x JOIN location l ON l.id = x.location_id;

  FOR r IN SELECT ol.inventory_item_id AS item, sum(x.quantity)::integer AS quantity, coalesce(bool_or(v.oversell), false) AS oversell,
                  max(concat_ws(', ', ol.title, ol.variant_title)) AS name, coalesce(max(a.available), 0) AS here, greatest(max(b.available), 0) AS there
           FROM open_lines(o.id, fo.id, p_lines) x JOIN order_line ol ON ol.id = x.order_line_id
           JOIN inventory_item i ON i.id = ol.inventory_item_id AND i.tracked LEFT JOIN product_variant v ON v.id = ol.variant_id
           LEFT JOIN stock_level a ON a.location_id = fo.location_id AND a.inventory_item_id = i.id
           LEFT JOIN stock_level b ON b.location_id = p_location_id AND b.inventory_item_id = i.id
           GROUP BY 1 ORDER BY 1 LOOP
    v_missing := greatest(r.quantity - r.there, 0);
    PERFORM move_stock(p_key, fo.location_id, r.item, r.quantity, -r.quantity, 'order_moved', 'order', o.id, p_actor_id);
    PERFORM move_stock(p_key, p_location_id, r.item, -r.quantity, r.quantity, 'order_moved', 'order', o.id, p_actor_id);
    -- After a count or an order without stock, the first one may lack them itself.
    IF v_missing > 0 AND p_transfer AND r.here + r.quantity >= v_missing THEN
      v_sent := v_sent || jsonb_build_object('inventory_item_id', r.item, 'quantity', v_missing);
    ELSIF v_missing > 0 AND NOT r.oversell THEN
      RAISE EXCEPTION 'NOT_ENOUGH_STOCK' USING DETAIL = jsonb_build_object('available', r.there, 'item', r.name)::text;
    END IF;
  END LOOP;
  IF v_sent <> '[]' THEN
    v_transfer_id := create_transfer(md5(p_key || ' transfer')::uuid, fo.location_id, p_location_id, o.number, NULL, v_sent, p_actor_id);
    UPDATE stock_transfer SET order_id = o.id WHERE id = v_transfer_id;
  END IF;

  SELECT id INTO v_to_id FROM fulfillment_order
   WHERE order_id = o.id AND location_id = p_location_id AND delivery_method = 'shipping' AND status IN ('open', 'in_progress') ORDER BY id LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO fulfillment_order (order_id, location_id, delivery_method) VALUES (o.id, p_location_id, 'shipping') RETURNING id INTO v_to_id;
  END IF;
  FOR r IN SELECT * FROM open_lines(o.id, fo.id, p_lines) LOOP
    UPDATE fulfillment_order_line SET quantity = quantity + r.quantity, remaining_quantity = remaining_quantity + r.quantity
     WHERE fulfillment_order_id = v_to_id AND order_line_id = r.order_line_id;
    IF NOT FOUND THEN
      INSERT INTO fulfillment_order_line (fulfillment_order_id, order_line_id, quantity, remaining_quantity) VALUES (v_to_id, r.order_line_id, r.quantity, r.quantity);
    END IF;
    -- What has shipped or was taken off the order stays.
    DELETE FROM fulfillment_order_line WHERE id = r.line_id AND quantity = r.quantity;
    UPDATE fulfillment_order_line SET quantity = quantity - r.quantity, remaining_quantity = remaining_quantity - r.quantity WHERE id = r.line_id;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM fulfillment_order_line WHERE fulfillment_order_id = fo.id) THEN
    DELETE FROM fulfillment_order WHERE id = fo.id;
  ELSIF NOT EXISTS (SELECT 1 FROM fulfillment_order_line WHERE fulfillment_order_id = fo.id AND remaining_quantity > 0) THEN
    UPDATE fulfillment_order SET status = 'closed' WHERE id = fo.id;
  END IF;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION move_items(bigint, uuid, bigint, bigint, jsonb, boolean, bigint);
ALTER TABLE stock_transfer DROP COLUMN order_id;
