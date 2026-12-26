-- +goose Up
-- What became of a parcel after the carrier took it.
ALTER TABLE fulfillment
  ADD COLUMN delivery_status text NOT NULL DEFAULT 'in_transit' CHECK (delivery_status IN ('in_transit', 'delivered', 'refused')),
  ADD COLUMN delivery_changed_at timestamptz;
-- Nobody kept track before, so take what shipped long ago or was archived as delivered.
UPDATE fulfillment f SET delivery_status = 'delivered'
FROM orders o
WHERE o.id = f.order_id AND (o.closed_at IS NOT NULL OR f.created_at < now() - interval '14 days'
  OR NOT EXISTS (SELECT 1 FROM fulfillment_line l JOIN fulfillment_order_line x ON x.id = l.fulfillment_order_line_id
                 JOIN fulfillment_order fo ON fo.id = x.fulfillment_order_id WHERE l.fulfillment_id = f.id AND fo.delivery_method = 'shipping'));

-- As in 00003. What the customer collects is with them at once.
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

  INSERT INTO fulfillment (order_id, name, carrier, tracking_number, idempotency_key, delivery_status, delivery_changed_at)
  VALUES (o.id, o.number || '-F' || (SELECT count(*) + 1 FROM fulfillment WHERE order_id = o.id), p_carrier, p_tracking_number, p_key,
          CASE WHEN fo.delivery_method = 'shipping' THEN 'in_transit' ELSE 'delivered' END, now())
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

-- Refused products come back, so refusing opens a return for them. Taking that back closes it, unless they arrived.
-- +goose StatementBegin
CREATE FUNCTION set_delivery(p_fulfillment_id bigint, p_status text, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  o       orders;
  f       fulfillment;
  v_lines jsonb;
  r       record;
BEGIN
  SELECT * INTO f FROM fulfillment WHERE id = p_fulfillment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'FULFILLMENT_ORDER_NOT_FOUND'; END IF;
  o := lock_order(f.order_id);
  SELECT * INTO f FROM fulfillment WHERE id = p_fulfillment_id;            -- again, now that it's locked
  IF f.delivery_status = p_status THEN RETURN; END IF;                     -- a double click

  IF f.delivery_status = 'refused' THEN
    FOR r IN SELECT t.id, t.status FROM order_return t
             WHERE t.order_id = o.id AND t.status IN ('open', 'closed')
               AND EXISTS (SELECT 1 FROM return_line l WHERE l.return_id = t.id AND l.fulfillment_id = f.id AND l.reason = 'refused') LOOP
      IF EXISTS (SELECT 1 FROM refund WHERE return_id = r.id) THEN RAISE EXCEPTION 'PARCEL_CAME_BACK'; END IF;
      PERFORM close_return(r.id, p_actor_id);
    END LOOP;
  END IF;

  UPDATE fulfillment SET delivery_status = p_status, delivery_changed_at = now() WHERE id = f.id;
  INSERT INTO order_event (order_id, type, actor_id, payload)
  VALUES (o.id, 'order_delivery_' || p_status, p_actor_id, jsonb_build_object('fulfillment', f.name));

  IF p_status = 'refused' THEN
    SELECT jsonb_agg(jsonb_build_object('fulfillment_id', fulfillment_id, 'fulfillment_order_line_id', fulfillment_order_line_id,
                                        'quantity', returnable, 'reason', 'refused')) INTO v_lines
    FROM returnable_line WHERE fulfillment_id = f.id AND returnable > 0;
    IF v_lines IS NOT NULL THEN PERFORM create_return(o.id, gen_random_uuid(), v_lines, 0, p_actor_id); END IF;
  END IF;
END $$;
-- +goose StatementEnd

-- process_return, and once everything a customer refused is back they no longer owe the shipping either.
-- +goose StatementBegin
CREATE FUNCTION receive_return(p_return_id bigint, p_key uuid, p_location_id bigint, p_lines jsonb, p_actor_id bigint DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  v_refund bigint := process_return(p_return_id, p_key, p_location_id, p_lines, p_actor_id);
  v_order  bigint;
BEGIN
  SELECT order_id INTO v_order FROM order_return t
   WHERE id = p_return_id AND EXISTS (SELECT 1 FROM return_line WHERE return_id = t.id AND reason = 'refused')
     AND NOT EXISTS (SELECT 1 FROM order_line l WHERE l.order_id = t.order_id
                       AND l.quantity > (SELECT coalesce(sum(x.quantity), 0) FROM refund_line x WHERE x.order_line_id = l.id));
  IF FOUND THEN
    UPDATE refund SET adjustment = adjustment - b.balance FROM order_balance b
     WHERE refund.id = v_refund AND b.order_id = v_order AND b.balance < 0;
    PERFORM refresh_order_status(v_order);
  END IF;
  RETURN v_refund;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION receive_return;
DROP FUNCTION set_delivery;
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
ALTER TABLE fulfillment DROP COLUMN delivery_status, DROP COLUMN delivery_changed_at;
