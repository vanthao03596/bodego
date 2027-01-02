-- Products that were marked as shipped by mistake, or before the customer changed their mind, can go back to what the
-- order waits to ship. The parcel stays as 'cancelled', for its name, its key and its waybills, and has no products anymore.

-- +goose Up
ALTER TABLE fulfillment DROP CONSTRAINT fulfillment_delivery_status_check,
  ADD CONSTRAINT fulfillment_delivery_status_check CHECK (delivery_status IN ('in_transit', 'delivered', 'refused', 'cancelled'));

-- Why a parcel can't be cancelled, or NULL. A refusal that staff took back left a cancelled return, which doesn't count. What
-- customers pick up, or what needs no shipping, is 'delivered' right away.
-- +goose StatementBegin
CREATE FUNCTION fulfillment_stays(p_fulfillment_id bigint) RETURNS text LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM return_line l JOIN order_return t ON t.id = l.return_id WHERE l.fulfillment_id = f.id
                 AND NOT (t.status = 'cancelled' AND l.reason = 'refused' AND NOT EXISTS (SELECT 1 FROM exchange_line WHERE return_id = t.id))) THEN 'PARCEL_HAS_RETURN'
    WHEN f.delivery_status <> 'in_transit' AND EXISTS (
      SELECT 1 FROM fulfillment_line x JOIN fulfillment_order_line l ON l.id = x.fulfillment_order_line_id JOIN fulfillment_order o ON o.id = l.fulfillment_order_id
      WHERE x.fulfillment_id = f.id AND o.delivery_method = 'shipping') THEN 'PARCEL_ARRIVED' END
  FROM fulfillment f WHERE f.id = p_fulfillment_id;
$$;
-- +goose StatementEnd

-- Undoes fulfill_order, as long as the parcel is still in the shop, which staff know. PARCEL_HAS_WAYBILL comes after every
-- other refusal: once the waybill is cancelled, nothing else is in the way.
-- +goose StatementBegin
CREATE FUNCTION cancel_fulfillment(p_fulfillment_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  o          orders;
  f          fulfillment;
  fo         fulfillment_order;
  r          record;
  v_why      text;
  v_quantity bigint;
  v_key      uuid := gen_random_uuid();
BEGIN
  SELECT * INTO f FROM fulfillment WHERE id = p_fulfillment_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'FULFILLMENT_ORDER_NOT_FOUND'; END IF;
  o := lock_order(f.order_id);
  SELECT * INTO f FROM fulfillment WHERE id = p_fulfillment_id;            -- again, now that it's locked
  IF f.delivery_status = 'cancelled' THEN RETURN; END IF;                  -- a double click
  v_why := fulfillment_stays(f.id);
  IF v_why IS NOT NULL THEN RAISE EXCEPTION '%', v_why; END IF;
  IF EXISTS (SELECT 1 FROM waybill WHERE fulfillment_id = f.id AND cancelled_at IS NULL) THEN RAISE EXCEPTION 'PARCEL_HAS_WAYBILL'; END IF;

  SELECT * INTO fo FROM fulfillment_order WHERE id = (
    SELECT l.fulfillment_order_id FROM fulfillment_line x JOIN fulfillment_order_line l ON l.id = x.fulfillment_order_line_id WHERE x.fulfillment_id = f.id LIMIT 1);
  FOR r IN SELECT ol.inventory_item_id AS item, sum(x.quantity)::integer AS quantity
           FROM fulfillment_line x JOIN fulfillment_order_line l ON l.id = x.fulfillment_order_line_id JOIN order_line ol ON ol.id = l.order_line_id
           WHERE x.fulfillment_id = f.id AND ol.inventory_item_id IS NOT NULL GROUP BY 1 ORDER BY 1 LOOP
    PERFORM move_stock(v_key, fo.location_id, r.item, 0, r.quantity, 'order_unfulfilled', 'order', o.id, p_actor_id);
  END LOOP;
  UPDATE fulfillment_order_line l SET remaining_quantity = l.remaining_quantity + x.quantity
    FROM fulfillment_line x WHERE x.fulfillment_id = f.id AND l.id = x.fulfillment_order_line_id;
  WITH undone AS (DELETE FROM return_line WHERE fulfillment_id = f.id RETURNING return_id) DELETE FROM order_return WHERE id IN (SELECT return_id FROM undone);
  WITH gone AS (DELETE FROM fulfillment_line WHERE fulfillment_id = f.id RETURNING quantity) SELECT sum(quantity) INTO v_quantity FROM gone;
  UPDATE fulfillment SET delivery_status = 'cancelled', delivery_changed_at = now() WHERE id = f.id;

  -- What was added to the order since then waits at the same location, and can go in the same parcel.
  FOR r IN SELECT l.id, l.order_line_id, l.remaining_quantity AS quantity FROM fulfillment_order_line l JOIN fulfillment_order n ON n.id = l.fulfillment_order_id
           WHERE n.order_id = o.id AND n.id <> fo.id AND n.location_id = fo.location_id AND n.delivery_method = fo.delivery_method AND l.remaining_quantity > 0 ORDER BY l.id LOOP
    UPDATE fulfillment_order_line SET quantity = quantity + r.quantity, remaining_quantity = remaining_quantity + r.quantity
     WHERE fulfillment_order_id = fo.id AND order_line_id = r.order_line_id;
    IF NOT FOUND THEN
      INSERT INTO fulfillment_order_line (fulfillment_order_id, order_line_id, quantity, remaining_quantity) VALUES (fo.id, r.order_line_id, r.quantity, r.quantity);
    END IF;
    DELETE FROM fulfillment_order_line WHERE id = r.id AND quantity = r.quantity;
    UPDATE fulfillment_order_line SET quantity = quantity - r.quantity, remaining_quantity = 0 WHERE id = r.id;
  END LOOP;
  DELETE FROM fulfillment_order n WHERE n.order_id = o.id AND NOT EXISTS (SELECT 1 FROM fulfillment_order_line WHERE fulfillment_order_id = n.id);
  UPDATE fulfillment_order n SET status = CASE
      WHEN NOT EXISTS (SELECT 1 FROM fulfillment_order_line WHERE fulfillment_order_id = n.id AND remaining_quantity > 0) THEN 'closed'
      WHEN EXISTS (SELECT 1 FROM fulfillment_line x JOIN fulfillment_order_line l ON l.id = x.fulfillment_order_line_id WHERE l.fulfillment_order_id = n.id) THEN 'in_progress'
      ELSE 'open' END
   WHERE n.order_id = o.id AND n.location_id = fo.location_id AND n.delivery_method = fo.delivery_method;

  UPDATE orders SET closed_at = NULL WHERE id = o.id;                      -- archived, nobody would see that it has to ship
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload)
  VALUES (o.id, 'order_fulfillment_cancelled', p_actor_id, jsonb_build_object('fulfillment', f.name, 'quantity', v_quantity));
END $$;
-- +goose StatementEnd

-- Everything else only has to learn that a cancelled parcel doesn't count.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_code text := pg_get_functiondef(p_function);
BEGIN
  IF position(p_from IN v_code) = 0 THEN RAISE EXCEPTION '% has no %', p_function, p_from; END IF;
  EXECUTE replace(v_code, p_from, p_to);
END $$;
-- +goose StatementEnd
SELECT pg_temp.change('cancel_order', 'FROM fulfillment WHERE order_id = o.id)', 'FROM fulfillment WHERE order_id = o.id AND delivery_status <> ''cancelled'')');
SELECT pg_temp.change('arrived_due', 'delivery_status <> ''delivered''', 'delivery_status IN (''in_transit'', ''refused'')');
-- +goose StatementBegin
SELECT pg_temp.change('set_delivery', '  IF f.delivery_status = ''refused'' THEN', '  IF f.delivery_status = ''cancelled'' THEN RAISE EXCEPTION ''PARCEL_CANCELLED''; END IF;
  IF f.delivery_status = ''refused'' THEN');
-- +goose StatementEnd

-- Counting gives a name twice once a return is gone.
SELECT pg_temp.change('create_return', '(SELECT count(*) + 1 FROM order_return WHERE order_id = o.id)', '(SELECT coalesce(max(substring(name FROM ''-R(\d+)$'')::integer), 0) + 1 FROM order_return WHERE order_id = o.id)');

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_code text := pg_get_functiondef(p_function);
BEGIN
  IF position(p_from IN v_code) = 0 THEN RAISE EXCEPTION '% has no %', p_function, p_from; END IF;
  EXECUTE replace(v_code, p_from, p_to);
END $$;
-- +goose StatementEnd
SELECT pg_temp.change('create_return', '(SELECT coalesce(max(substring(name FROM ''-R(\d+)$'')::integer), 0) + 1 FROM order_return WHERE order_id = o.id)', '(SELECT count(*) + 1 FROM order_return WHERE order_id = o.id)');
-- +goose StatementBegin
SELECT pg_temp.change('set_delivery', '  IF f.delivery_status = ''cancelled'' THEN RAISE EXCEPTION ''PARCEL_CANCELLED''; END IF;
', '');
-- +goose StatementEnd
SELECT pg_temp.change('arrived_due', 'delivery_status IN (''in_transit'', ''refused'')', 'delivery_status <> ''delivered''');
SELECT pg_temp.change('cancel_order', ' AND delivery_status <> ''cancelled'')', ')');
DROP FUNCTION cancel_fulfillment;
DROP FUNCTION fulfillment_stays;
DELETE FROM waybill WHERE fulfillment_id IN (SELECT id FROM fulfillment WHERE delivery_status = 'cancelled');
DELETE FROM fulfillment WHERE delivery_status = 'cancelled';
ALTER TABLE fulfillment DROP CONSTRAINT fulfillment_delivery_status_check,
  ADD CONSTRAINT fulfillment_delivery_status_check CHECK (delivery_status IN ('in_transit', 'delivered', 'refused'));
