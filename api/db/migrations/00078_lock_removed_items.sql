-- Taking products off an order that ships from several locations locked the stock of one location after the other, and
-- transfers lock one product after the other. Done at the same time, each could wait for the other, and one of them
-- failed. Now these lock all of it first, as everything else that an order does to stock.

-- +goose Up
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

  PERFORM lock_items(ARRAY(SELECT ol.inventory_item_id FROM open_lines(o.id, NULL, p_lines) x JOIN order_line ol ON ol.id = x.order_line_id));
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

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION drop_exchange(p_order_id bigint, p_return_id bigint, p_actor_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  PERFORM lock_items(ARRAY(SELECT inventory_item_id FROM exchange_line WHERE return_id = p_return_id AND order_line_id IS NULL));
  FOR r IN SELECT e.location_id, e.inventory_item_id AS item, sum(e.quantity)::integer AS quantity FROM exchange_line e JOIN location l ON l.id = e.location_id
           WHERE e.return_id = p_return_id AND e.order_line_id IS NULL
           GROUP BY l.priority, e.location_id, e.inventory_item_id ORDER BY l.priority, e.location_id, e.inventory_item_id LOOP
    PERFORM move_stock(gen_random_uuid(), r.location_id, r.item, r.quantity, -r.quantity, 'exchange_dropped', 'order', p_order_id, p_actor_id);
  END LOOP;
  UPDATE exchange_line SET location_id = NULL WHERE return_id = p_return_id AND order_line_id IS NULL;
END $$;
-- +goose StatementEnd

-- +goose Down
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

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION drop_exchange(p_order_id bigint, p_return_id bigint, p_actor_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT e.location_id, e.inventory_item_id AS item, sum(e.quantity)::integer AS quantity FROM exchange_line e JOIN location l ON l.id = e.location_id
           WHERE e.return_id = p_return_id AND e.order_line_id IS NULL
           GROUP BY l.priority, e.location_id, e.inventory_item_id ORDER BY l.priority, e.location_id, e.inventory_item_id LOOP
    PERFORM move_stock(gen_random_uuid(), r.location_id, r.item, r.quantity, -r.quantity, 'exchange_dropped', 'order', p_order_id, p_actor_id);
  END LOOP;
  UPDATE exchange_line SET location_id = NULL WHERE return_id = p_return_id AND order_line_id IS NULL;
END $$;
-- +goose StatementEnd
