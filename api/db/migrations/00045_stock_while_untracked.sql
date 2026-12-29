-- What happens while the stock of an item isn't tracked, and still matters once it's tracked again.

-- +goose Up
-- 1. TRANSFERS only start with tracked items. One that's under way still arrives, or is cancelled, after tracking is
-- turned off, or its units would be on their way forever.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION move_stock(p_key uuid, p_location_id bigint, p_inventory_item_id bigint, p_available integer, p_committed integer,
                           p_reason text, p_reference_type text, p_reference_id bigint, p_actor_id bigint,
                           p_unavailable integer DEFAULT 0, p_incoming integer DEFAULT 0) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE s stock_level;
BEGIN
  IF p_reference_type IS DISTINCT FROM 'transfer'
     AND NOT EXISTS (SELECT 1 FROM inventory_item WHERE id = p_inventory_item_id AND tracked) THEN RETURN; END IF;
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

-- 2. EXCHANGES. What is held for a customer who hasn't sent the old item back is reserved too.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION resume_tracking(p_inventory_item_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  r     record;
  v_key uuid := gen_random_uuid();
BEGIN
  -- Orders being placed or shipped right now finish first. Those that come later wait, and see that it's tracked.
  PERFORM 1 FROM inventory_item WHERE id = p_inventory_item_id FOR UPDATE;
  PERFORM 1 FROM orders WHERE id IN (
    SELECT ol.order_id FROM order_line ol JOIN fulfillment_order_line l ON l.order_line_id = ol.id
    WHERE ol.inventory_item_id = p_inventory_item_id AND l.remaining_quantity > 0
    UNION SELECT t.order_id FROM exchange_line e JOIN order_return t ON t.id = e.return_id
    WHERE e.inventory_item_id = p_inventory_item_id AND e.location_id IS NOT NULL AND e.order_line_id IS NULL) ORDER BY id FOR UPDATE;
  FOR r IN
    SELECT location_id, (coalesce(n.units, 0) - coalesce(s.committed, 0))::integer AS change
    FROM (SELECT location_id, sum(quantity) AS units
          FROM (SELECT f.location_id, l.remaining_quantity AS quantity
                FROM fulfillment_order_line l JOIN order_line ol ON ol.id = l.order_line_id JOIN fulfillment_order f ON f.id = l.fulfillment_order_id
                WHERE ol.inventory_item_id = p_inventory_item_id AND l.remaining_quantity > 0
                UNION ALL SELECT location_id, quantity FROM exchange_line
                WHERE inventory_item_id = p_inventory_item_id AND location_id IS NOT NULL AND order_line_id IS NULL) x GROUP BY 1) n
    FULL JOIN (SELECT location_id, committed FROM stock_level WHERE inventory_item_id = p_inventory_item_id) s USING (location_id)
    WHERE coalesce(n.units, 0) <> coalesce(s.committed, 0) ORDER BY 1
  LOOP
    -- More to ship: reserve it. Less: it has left already, so only the reservation goes.
    PERFORM move_stock(v_key, r.location_id, p_inventory_item_id, -greatest(r.change, 0), r.change, 'tracking_resumed', NULL, NULL, p_actor_id);
  END LOOP;
END $$;
-- +goose StatementEnd

-- Repairs items whose tracking was turned off and on before this. What a transfer brought meanwhile isn't added: a
-- count of the stock may have found it already.
SELECT resume_tracking(id) FROM inventory_item WHERE tracked ORDER BY id;
SELECT move_stock(gen_random_uuid(), s.location_id, s.inventory_item_id, 0, 0, 'tracking_resumed', 'transfer', NULL, NULL, 0,
                  (coalesce(o.units, 0) - s.incoming)::integer)
FROM stock_level s LEFT JOIN (
  SELECT t.to_location_id AS location_id, l.inventory_item_id, sum(l.remaining) AS units
  FROM stock_transfer t JOIN stock_transfer_line l ON l.transfer_id = t.id WHERE t.status = 'in_transit' GROUP BY 1, 2
) o USING (location_id, inventory_item_id)
WHERE s.incoming <> coalesce(o.units, 0);

-- +goose Down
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
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION resume_tracking(p_inventory_item_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  r     record;
  v_key uuid := gen_random_uuid();
BEGIN
  -- Orders being placed or shipped right now finish first. Those that come later wait, and see that it's tracked.
  PERFORM 1 FROM inventory_item WHERE id = p_inventory_item_id FOR UPDATE;
  PERFORM 1 FROM orders WHERE id IN (
    SELECT ol.order_id FROM order_line ol JOIN fulfillment_order_line l ON l.order_line_id = ol.id
    WHERE ol.inventory_item_id = p_inventory_item_id AND l.remaining_quantity > 0) ORDER BY id FOR UPDATE;
  FOR r IN
    SELECT location_id, (coalesce(n.units, 0) - coalesce(s.committed, 0))::integer AS change
    FROM (SELECT f.location_id, sum(l.remaining_quantity) AS units
          FROM fulfillment_order_line l JOIN order_line ol ON ol.id = l.order_line_id JOIN fulfillment_order f ON f.id = l.fulfillment_order_id
          WHERE ol.inventory_item_id = p_inventory_item_id AND l.remaining_quantity > 0 GROUP BY 1) n
    FULL JOIN (SELECT location_id, committed FROM stock_level WHERE inventory_item_id = p_inventory_item_id) s USING (location_id)
    WHERE coalesce(n.units, 0) <> coalesce(s.committed, 0) ORDER BY 1
  LOOP
    -- More to ship: reserve it. Less: it has left already, so only the reservation goes.
    PERFORM move_stock(v_key, r.location_id, p_inventory_item_id, -greatest(r.change, 0), r.change, 'tracking_resumed', NULL, NULL, p_actor_id);
  END LOOP;
END $$;
-- +goose StatementEnd
