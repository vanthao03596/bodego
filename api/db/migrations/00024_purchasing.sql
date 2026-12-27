-- +goose Up
-- Suppliers and purchase orders. An order says what is bought and for how much. The goods themselves come in through
-- stock_transfer, as they did before, so that is the only place where stock changes.

-- 1. SUPPLIERS
CREATE TABLE supplier (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          text NOT NULL CHECK (name <> ''),
  contact_name  text NOT NULL DEFAULT '',
  phone         text NOT NULL DEFAULT '',
  email         text NOT NULL DEFAULT '',
  address       text NOT NULL DEFAULT '',
  note          text NOT NULL DEFAULT '',
  payment_terms text CHECK (payment_terms IN ('cod','on_receipt','in_advance','net7','net15','net30','net45','net60')),  -- for new orders
  active        boolean NOT NULL DEFAULT true, -- one with orders can't be deleted, only left out of new ones
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX supplier_name_key ON supplier (lower(name));
CREATE TABLE supplier_item (                   -- how it was bought the last time, to fill in the next order
  supplier_id       bigint NOT NULL REFERENCES supplier ON DELETE CASCADE,
  inventory_item_id bigint NOT NULL REFERENCES inventory_item ON DELETE CASCADE,
  supplier_sku      text NOT NULL DEFAULT '',
  unit_cost         bigint NOT NULL CHECK (unit_cost >= 0),
  tax_rate_bps      integer NOT NULL DEFAULT 0,
  PRIMARY KEY (supplier_id, inventory_item_id)
);
CREATE INDEX ON supplier_item (inventory_item_id);

-- 2. PURCHASE ORDERS
CREATE TABLE purchase_order (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  supplier_id    bigint NOT NULL REFERENCES supplier,
  to_location_id bigint NOT NULL REFERENCES location,
  reference      text NOT NULL DEFAULT '',     -- the supplier's own number, or that of the invoice
  note           text NOT NULL DEFAULT '',
  payment_terms  text CHECK (payment_terms IN ('cod','on_receipt','in_advance','net7','net15','net30','net45','net60')),
  expected_on    date,
  tax_in_cost    boolean NOT NULL DEFAULT false,  -- for a shop that can't deduct the VAT it pays, which makes it a cost
  idempotency_key uuid UNIQUE,
  actor_id       bigint,
  created_at     timestamptz NOT NULL DEFAULT now(),
  ordered_at     timestamptz                   -- NULL = a draft
);
CREATE INDEX ON purchase_order (created_at DESC, id DESC);
CREATE INDEX ON purchase_order (supplier_id);
CREATE TABLE purchase_order_line (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_order_id bigint NOT NULL REFERENCES purchase_order ON DELETE CASCADE,
  inventory_item_id bigint NOT NULL REFERENCES inventory_item,
  title             text NOT NULL,             -- what it was called then, as in order_line
  variant_title     text NOT NULL,
  supplier_sku      text NOT NULL DEFAULT '',
  quantity          integer NOT NULL CHECK (quantity > 0),
  unit_cost         bigint NOT NULL CHECK (unit_cost >= 0),  -- without VAT
  tax_rate_bps      integer NOT NULL DEFAULT 0 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  UNIQUE (purchase_order_id, inventory_item_id)
);
CREATE INDEX ON purchase_order_line (inventory_item_id);
CREATE TABLE purchase_order_charge (           -- for the order as a whole; the lines share it by what they cost
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  purchase_order_id bigint NOT NULL REFERENCES purchase_order ON DELETE CASCADE,
  kind              text NOT NULL CHECK (kind IN ('shipping','customs','insurance','other','discount')),
  amount            bigint NOT NULL CHECK (amount > 0)  -- a discount is taken off
);
CREATE INDEX ON purchase_order_charge (purchase_order_id);

-- 3. TRANSFERS can be drafts, belong to a supplier or an order, and lose or gain units on the way
ALTER TABLE stock_transfer
  ADD COLUMN supplier_id       bigint REFERENCES supplier,
  ADD COLUMN purchase_order_id bigint UNIQUE REFERENCES purchase_order,  -- one for each order; it can be received in parts
  DROP CONSTRAINT stock_transfer_status_check,
  ADD CONSTRAINT stock_transfer_status_check CHECK (status IN ('draft','in_transit','received','cancelled')),
  ADD CONSTRAINT stock_transfer_origin_check CHECK (from_location_id IS NULL OR supplier_id IS NULL);
CREATE INDEX ON stock_transfer (supplier_id);
ALTER TABLE stock_transfer_line
  ADD COLUMN rejected  integer NOT NULL DEFAULT 0 CHECK (rejected >= 0),   -- broken or wrong: in no location's stock
  ADD COLUMN cancelled integer NOT NULL DEFAULT 0 CHECK (cancelled >= 0),  -- isn't coming: back where it left from
  DROP CONSTRAINT stock_transfer_line_check,
  ADD CONSTRAINT stock_transfer_line_received_check CHECK (received >= 0), -- a supplier can send more than was ordered
  ADD COLUMN remaining integer GENERATED ALWAYS AS (greatest(quantity - received - rejected - cancelled, 0)) STORED;
UPDATE stock_transfer_line l SET cancelled = l.quantity - l.received
FROM stock_transfer t WHERE t.id = l.transfer_id AND t.status IN ('received','cancelled') AND l.received < l.quantity;

CREATE TABLE transfer_receipt (                -- each time that something arrived, or was given up on
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_id     bigint NOT NULL REFERENCES stock_transfer,
  idempotency_key uuid NOT NULL UNIQUE,
  actor_id        bigint,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON transfer_receipt (transfer_id);
CREATE TABLE transfer_receipt_line (
  receipt_id  bigint NOT NULL REFERENCES transfer_receipt,
  line_id     bigint NOT NULL REFERENCES stock_transfer_line,
  accepted    integer NOT NULL,
  rejected    integer NOT NULL,
  cancelled   integer NOT NULL,
  note        text NOT NULL DEFAULT '',
  cost_before bigint,                          -- of the item, when this changed it; see receive_transfer
  cost_after  bigint,
  PRIMARY KEY (receipt_id, line_id)
);
CREATE INDEX ON transfer_receipt_line (line_id);

-- What the lines of an order cost. landed_unit_cost is with their share of the charges, and VAT if it can't be deducted.
CREATE VIEW purchase_order_line_cost AS
SELECT l.id AS purchase_order_line_id, l.purchase_order_id, l.inventory_item_id, l.quantity, l.unit_cost * l.quantity AS subtotal,
       round(l.unit_cost::numeric * l.quantity * l.tax_rate_bps / 10000)::bigint AS tax,
       greatest(l.unit_cost
         + CASE WHEN w.value > 0 THEN c.amount * l.unit_cost / w.value ELSE c.amount / w.units END
         + CASE WHEN o.tax_in_cost THEN l.unit_cost::numeric * l.tax_rate_bps / 10000 ELSE 0 END, 0) AS landed_unit_cost
FROM purchase_order_line l JOIN purchase_order o ON o.id = l.purchase_order_id
CROSS JOIN LATERAL (SELECT sum(x.unit_cost * x.quantity) AS value, sum(x.quantity)::numeric AS units
                    FROM purchase_order_line x WHERE x.purchase_order_id = o.id) w
CROSS JOIN LATERAL (SELECT coalesce(sum(CASE kind WHEN 'discount' THEN -amount ELSE amount END), 0) AS amount
                    FROM purchase_order_charge WHERE purchase_order_id = o.id) c;

-- An order in numbers. Its status follows from what happened to the goods.
CREATE VIEW purchase_order_total AS
SELECT o.id AS purchase_order_id, l.goods, l.tax, c.charges, l.goods + l.tax + c.charges AS total, l.quantity,
       coalesce(x.received, 0) AS received, coalesce(x.rejected, 0) AS rejected, coalesce(x.cancelled, 0) AS cancelled,
       CASE WHEN o.ordered_at IS NULL THEN 'draft' WHEN t.status <> 'in_transit' THEN t.status
            WHEN x.received + x.rejected + x.cancelled > 0 THEN 'partial' ELSE 'ordered' END AS status
FROM purchase_order o
CROSS JOIN LATERAL (SELECT coalesce(sum(subtotal), 0)::bigint AS goods, coalesce(sum(tax), 0)::bigint AS tax, coalesce(sum(quantity), 0) AS quantity
                    FROM purchase_order_line_cost WHERE purchase_order_id = o.id) l
CROSS JOIN LATERAL (SELECT coalesce(sum(CASE kind WHEN 'discount' THEN -amount ELSE amount END), 0)::bigint AS charges
                    FROM purchase_order_charge WHERE purchase_order_id = o.id) c
LEFT JOIN stock_transfer t ON t.purchase_order_id = o.id
LEFT JOIN LATERAL (SELECT sum(received) AS received, sum(rejected) AS rejected, sum(cancelled) AS cancelled
                   FROM stock_transfer_line WHERE transfer_id = t.id) x ON true;

-- Locks the stock of an item where it leaves and where it arrives, always in the same order. Without it, A to B and
-- B to A at the same moment wait for each other, and one of them fails.
-- +goose StatementBegin
CREATE FUNCTION lock_stock(p_inventory_item_id bigint, VARIADIC p_location_ids bigint[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO stock_level (location_id, inventory_item_id)
  SELECT l, p_inventory_item_id FROM unnest(p_location_ids) AS l WHERE l IS NOT NULL ORDER BY l ON CONFLICT DO NOTHING;
  PERFORM 1 FROM stock_level WHERE inventory_item_id = p_inventory_item_id AND location_id = ANY (p_location_ids) ORDER BY location_id FOR UPDATE;
END $$;
-- +goose StatementEnd

-- 4. SENDING: a draft is on its way from now on. Doing it twice changes nothing.
-- +goose StatementBegin
CREATE FUNCTION start_transfer(p_transfer_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  t stock_transfer;
  s stock_level;
  r record;
BEGIN
  SELECT * INTO t FROM stock_transfer WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TRANSFER_NOT_FOUND'; END IF;
  IF t.status = 'in_transit' THEN RETURN; END IF;
  IF t.status <> 'draft' THEN RAISE EXCEPTION 'TRANSFER_NOT_OPEN'; END IF;
  IF NOT EXISTS (SELECT 1 FROM stock_transfer_line WHERE transfer_id = t.id) THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;
  IF EXISTS (SELECT 1 FROM stock_transfer_line l JOIN inventory_item i ON i.id = l.inventory_item_id WHERE l.transfer_id = t.id AND NOT i.tracked)
  THEN RAISE EXCEPTION 'ITEM_NOT_TRACKED'; END IF;

  FOR r IN SELECT inventory_item_id AS item, quantity FROM stock_transfer_line WHERE transfer_id = t.id ORDER BY inventory_item_id LOOP
    PERFORM lock_stock(r.item, t.from_location_id, t.to_location_id);
    IF t.from_location_id IS NOT NULL THEN
      SELECT * INTO s FROM stock_level WHERE location_id = t.from_location_id AND inventory_item_id = r.item;
      IF s.available < r.quantity THEN
        RAISE EXCEPTION 'NOT_ENOUGH_STOCK' USING DETAIL = jsonb_build_object('available', s.available, 'item', (
          SELECT concat_ws(', ', p.title, nullif(v.title, 'Default Title')) FROM product_variant v JOIN product p ON p.id = v.product_id WHERE v.inventory_item_id = r.item))::text;
      END IF;
      PERFORM move_stock(t.idempotency_key, t.from_location_id, r.item, -r.quantity, 0, 'transfer_sent', 'transfer', t.id, p_actor_id);
    END IF;
    PERFORM move_stock(t.idempotency_key, t.to_location_id, r.item, 0, 0, 'transfer_sent', 'transfer', t.id, p_actor_id, 0, r.quantity);
  END LOOP;
  UPDATE stock_transfer SET status = 'in_transit' WHERE id = t.id;
END $$;
-- +goose StatementEnd

-- p_lines: [{"inventory_item_id": 1, "quantity": 10}]. Returns stock_transfer.id. It's sent off at once unless p_draft.
-- The first seven parameters are those of before: the previous version of the API still calls it with them.
DROP FUNCTION create_transfer(uuid, bigint, bigint, text, date, jsonb, bigint);
-- +goose StatementBegin
CREATE FUNCTION create_transfer(p_key uuid, p_from_location_id bigint, p_to_location_id bigint, p_reference text, p_expected_on date, p_lines jsonb,
                                p_actor_id bigint DEFAULT NULL, p_supplier_id bigint DEFAULT NULL, p_draft boolean DEFAULT false,
                                p_purchase_order_id bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE v_id bigint;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  INSERT INTO stock_transfer (from_location_id, to_location_id, reference, expected_on, idempotency_key, actor_id, supplier_id, purchase_order_id, status)
  VALUES (p_from_location_id, p_to_location_id, coalesce(p_reference, ''), p_expected_on, p_key, p_actor_id, p_supplier_id, p_purchase_order_id, 'draft')
  ON CONFLICT (idempotency_key) DO NOTHING RETURNING id INTO v_id;
  IF NOT FOUND THEN RETURN (SELECT id FROM stock_transfer WHERE idempotency_key = p_key); END IF;
  INSERT INTO stock_transfer_line (transfer_id, inventory_item_id, quantity)
  SELECT v_id, x.inventory_item_id, x.quantity FROM jsonb_to_recordset(p_lines) AS x(inventory_item_id bigint, quantity integer);
  IF NOT p_draft THEN PERFORM start_transfer(v_id, p_actor_id); END IF;
  RETURN v_id;
END $$;
-- +goose StatementEnd

-- Writes a draft again, with everything in it, and sends it off unless p_draft.
-- +goose StatementBegin
CREATE FUNCTION change_transfer(p_transfer_id bigint, p_from_location_id bigint, p_to_location_id bigint, p_reference text, p_expected_on date, p_lines jsonb,
                                p_actor_id bigint DEFAULT NULL, p_supplier_id bigint DEFAULT NULL, p_draft boolean DEFAULT true) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  UPDATE stock_transfer SET from_location_id = p_from_location_id, to_location_id = p_to_location_id, reference = coalesce(p_reference, ''),
         expected_on = p_expected_on, supplier_id = p_supplier_id
   WHERE id = p_transfer_id AND status = 'draft';
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM stock_transfer WHERE id = p_transfer_id) THEN RAISE EXCEPTION 'TRANSFER_NOT_DRAFT'; END IF;
    RAISE EXCEPTION 'TRANSFER_NOT_FOUND';
  END IF;
  DELETE FROM stock_transfer_line WHERE transfer_id = p_transfer_id;
  INSERT INTO stock_transfer_line (transfer_id, inventory_item_id, quantity)
  SELECT p_transfer_id, x.inventory_item_id, x.quantity FROM jsonb_to_recordset(p_lines) AS x(inventory_item_id bigint, quantity integer);
  IF NOT p_draft THEN PERFORM start_transfer(p_transfer_id, p_actor_id); END IF;
END $$;
-- +goose StatementEnd

-- Only a draft can go. What was sent stays, because the history of the stock points at it.
-- +goose StatementBegin
CREATE FUNCTION delete_transfer(p_transfer_id bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE t stock_transfer;
BEGIN
  SELECT * INTO t FROM stock_transfer WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TRANSFER_NOT_FOUND'; END IF;
  IF t.status <> 'draft' THEN RAISE EXCEPTION 'TRANSFER_NOT_DRAFT'; END IF;
  DELETE FROM stock_transfer_line WHERE transfer_id = t.id;
  DELETE FROM stock_transfer WHERE id = t.id;
END $$;
-- +goose StatementEnd

-- 5. ORDERING: the goods are on their way from the supplier. Returns stock_transfer.id. Doing it twice changes nothing.
-- +goose StatementBegin
CREATE FUNCTION place_purchase_order(p_purchase_order_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE o purchase_order;
BEGIN
  SELECT * INTO o FROM purchase_order WHERE id = p_purchase_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PURCHASE_ORDER_NOT_FOUND'; END IF;
  IF o.ordered_at IS NOT NULL THEN RETURN (SELECT id FROM stock_transfer WHERE purchase_order_id = o.id); END IF;
  UPDATE purchase_order SET ordered_at = now() WHERE id = o.id;
  INSERT INTO supplier_item (supplier_id, inventory_item_id, supplier_sku, unit_cost, tax_rate_bps)
  SELECT o.supplier_id, inventory_item_id, supplier_sku, unit_cost, tax_rate_bps FROM purchase_order_line WHERE purchase_order_id = o.id ORDER BY inventory_item_id
  ON CONFLICT (supplier_id, inventory_item_id) DO UPDATE
    SET supplier_sku = EXCLUDED.supplier_sku, unit_cost = EXCLUDED.unit_cost, tax_rate_bps = EXCLUDED.tax_rate_bps;
  RETURN create_transfer(gen_random_uuid(), NULL, o.to_location_id, o.reference, o.expected_on,
    (SELECT jsonb_agg(jsonb_build_object('inventory_item_id', inventory_item_id, 'quantity', quantity) ORDER BY id) FROM purchase_order_line WHERE purchase_order_id = o.id),
    p_actor_id, o.supplier_id, false, o.id);
END $$;
-- +goose StatementEnd

-- 6. RECEIVING, in parts if need be. p_lines: [{"line_id": 1, "quantity": 4, "action": "accept", "note": ""}]
--    accept (or no action): into stock. reject: broken or wrong, into no stock. cancel: isn't coming, back to where it left from.
--    More than was sent only goes in with p_allow_extra, and only from a supplier: between locations the extra units would
--    have to come off the other one's stock, which takes a transfer of their own.
--    With a purchase order, the item's cost becomes the average of what's there and what came in.
DROP FUNCTION receive_transfer(bigint, uuid, jsonb, bigint);
-- +goose StatementBegin
CREATE FUNCTION receive_transfer(p_transfer_id bigint, p_key uuid, p_lines jsonb, p_actor_id bigint DEFAULT NULL, p_allow_extra boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  t         stock_transfer;
  r         record;
  v_receipt bigint;
  v_landed  numeric;
  v_before  bigint;
  v_after   bigint;
  v_stock   bigint;
BEGIN
  IF p_key IS NULL THEN RAISE EXCEPTION 'IDEMPOTENCY_KEY_REQUIRED'; END IF;
  SELECT * INTO t FROM stock_transfer WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TRANSFER_NOT_FOUND'; END IF;
  IF EXISTS (SELECT 1 FROM stock_movement WHERE idempotency_key = p_key) OR EXISTS (SELECT 1 FROM transfer_receipt WHERE idempotency_key = p_key) THEN
    -- Before there were receipts, only the movements said so.
    IF NOT EXISTS (SELECT 1 FROM stock_movement WHERE idempotency_key = p_key AND reference_type = 'transfer' AND reference_id = t.id)
       AND NOT EXISTS (SELECT 1 FROM transfer_receipt WHERE idempotency_key = p_key AND transfer_id = t.id)
    THEN RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT'; END IF;
    RETURN;
  END IF;
  IF t.status <> 'in_transit' THEN RAISE EXCEPTION 'TRANSFER_NOT_OPEN'; END IF;
  IF jsonb_array_length(coalesce(p_lines, '[]')) = 0 OR EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_lines) AS j(line_id bigint, quantity integer, action text)
    LEFT JOIN stock_transfer_line l ON l.id = j.line_id AND l.transfer_id = t.id
    WHERE l.id IS NULL OR coalesce(j.quantity, 0) <= 0 OR coalesce(j.action, 'accept') NOT IN ('accept','reject','cancel')
  ) THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;

  INSERT INTO transfer_receipt (transfer_id, idempotency_key, actor_id) VALUES (t.id, p_key, p_actor_id) RETURNING id INTO v_receipt;
  FOR r IN SELECT l.id, l.inventory_item_id AS item, l.remaining, x.*
           FROM stock_transfer_line l JOIN (
             SELECT line_id, coalesce(sum(quantity) FILTER (WHERE coalesce(action, 'accept') = 'accept'), 0)::integer AS accepted,
                    coalesce(sum(quantity) FILTER (WHERE action = 'reject'), 0)::integer AS rejected,
                    coalesce(sum(quantity) FILTER (WHERE action = 'cancel'), 0)::integer AS cancelled,
                    coalesce(string_agg(nullif(note, ''), '; '), '') AS note
             FROM jsonb_to_recordset(p_lines) AS j(line_id bigint, quantity integer, action text, note text) GROUP BY 1) x ON x.line_id = l.id
           ORDER BY l.inventory_item_id LOOP
    IF r.accepted + r.rejected + r.cancelled > r.remaining
       AND (NOT p_allow_extra OR t.from_location_id IS NOT NULL OR r.rejected + r.cancelled > r.remaining)
    THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;

    v_before := NULL; v_after := NULL;
    IF t.purchase_order_id IS NOT NULL AND r.accepted > 0 THEN
      SELECT landed_unit_cost INTO v_landed FROM purchase_order_line_cost WHERE purchase_order_id = t.purchase_order_id AND inventory_item_id = r.item;
      -- Locked before counting: of two arrivals at once, in two locations, the second has to count the first.
      SELECT unit_cost INTO v_before FROM inventory_item WHERE id = r.item FOR NO KEY UPDATE;
      SELECT greatest((SELECT coalesce(sum(on_hand), 0) FROM stock_level WHERE inventory_item_id = r.item), 0)
           + (SELECT coalesce(sum(l.remaining), 0) FROM stock_transfer_line l JOIN stock_transfer x ON x.id = l.transfer_id
              WHERE l.inventory_item_id = r.item AND x.status = 'in_transit' AND x.from_location_id IS NOT NULL) INTO v_stock;
      -- If nobody knows what the units that are there cost, they count as this much too.
      v_after := CASE WHEN v_before IS NULL THEN round(v_landed) ELSE round((v_stock::numeric * v_before + r.accepted * v_landed) / (v_stock + r.accepted)) END;
      IF v_after IS DISTINCT FROM v_before THEN UPDATE inventory_item SET unit_cost = v_after WHERE id = r.item; END IF;
    END IF;

    PERFORM lock_stock(r.item, t.from_location_id, t.to_location_id);
    UPDATE stock_transfer_line SET received = received + r.accepted, rejected = rejected + r.rejected, cancelled = cancelled + r.cancelled WHERE id = r.id;
    INSERT INTO transfer_receipt_line (receipt_id, line_id, accepted, rejected, cancelled, note, cost_before, cost_after)
    VALUES (v_receipt, r.id, r.accepted, r.rejected, r.cancelled, r.note, v_before, v_after);
    PERFORM move_stock(p_key, t.to_location_id, r.item, r.accepted, 0, CASE WHEN r.accepted + r.rejected > 0 THEN 'transfer_received' ELSE 'transfer_cancelled' END,
                       'transfer', t.id, p_actor_id, 0, -least(r.accepted + r.rejected + r.cancelled, r.remaining));
    IF t.from_location_id IS NOT NULL AND r.cancelled > 0 THEN
      PERFORM move_stock(p_key, t.from_location_id, r.item, r.cancelled, 0, 'transfer_cancelled', 'transfer', t.id, p_actor_id);
    END IF;
  END LOOP;
  UPDATE stock_transfer SET closed_at = now(),
         status = CASE WHEN EXISTS (SELECT 1 FROM stock_transfer_line WHERE transfer_id = t.id AND received + rejected > 0) THEN 'received' ELSE 'cancelled' END
   WHERE id = t.id AND NOT EXISTS (SELECT 1 FROM stock_transfer_line WHERE transfer_id = t.id AND remaining > 0);
END $$;
-- +goose StatementEnd

-- 7. GIVING UP on what hasn't arrived
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION cancel_transfer(p_transfer_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE t stock_transfer;
BEGIN
  SELECT * INTO t FROM stock_transfer WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'TRANSFER_NOT_FOUND'; END IF;
  IF t.status = 'draft' THEN RAISE EXCEPTION 'TRANSFER_IS_DRAFT'; END IF;
  IF t.status <> 'in_transit' THEN RETURN; END IF;
  PERFORM receive_transfer(t.id, gen_random_uuid(), (SELECT jsonb_agg(jsonb_build_object('line_id', id, 'quantity', remaining, 'action', 'cancel'))
                                                     FROM stock_transfer_line WHERE transfer_id = t.id AND remaining > 0), p_actor_id);
END $$;
-- +goose StatementEnd

-- 8. WHO MAY. An order shows what products cost, so it's for people who see costs already.
UPDATE staff_role SET permissions = ARRAY(
  SELECT p FROM unnest(permissions) p
  UNION SELECT 'purchases.view'
  UNION SELECT 'purchases.edit' WHERE 'inventory.transfer' = ANY (permissions)
  ORDER BY 1)
WHERE NOT is_admin AND permissions @> '{costs.view,inventory.view}';

-- +goose Down
UPDATE staff_role SET permissions = ARRAY(SELECT p FROM unnest(permissions) p WHERE p NOT IN ('purchases.view', 'purchases.edit') ORDER BY 1);
DROP FUNCTION cancel_transfer, receive_transfer, place_purchase_order, delete_transfer, change_transfer, create_transfer, start_transfer, lock_stock;
DROP VIEW purchase_order_total, purchase_order_line_cost;
DROP TABLE transfer_receipt_line, transfer_receipt;
DELETE FROM stock_transfer_line l USING stock_transfer t WHERE t.id = l.transfer_id AND t.status = 'draft';
DELETE FROM stock_transfer WHERE status = 'draft';
-- What was rejected or given up on, while the rest is still coming, is no longer part of it. Neither did more come in than was sent.
DELETE FROM stock_transfer_line l USING stock_transfer t WHERE t.id = l.transfer_id AND t.status = 'in_transit' AND l.received + l.remaining = 0;
UPDATE stock_transfer_line l SET quantity = l.received + CASE t.status WHEN 'in_transit' THEN l.remaining ELSE greatest(l.quantity - l.received, 0) END
FROM stock_transfer t WHERE t.id = l.transfer_id;
ALTER TABLE stock_transfer_line
  DROP COLUMN remaining, DROP COLUMN rejected, DROP COLUMN cancelled, DROP CONSTRAINT stock_transfer_line_received_check,
  ADD CONSTRAINT stock_transfer_line_check CHECK (received BETWEEN 0 AND quantity);
ALTER TABLE stock_transfer
  DROP CONSTRAINT stock_transfer_origin_check, DROP CONSTRAINT stock_transfer_status_check, DROP COLUMN purchase_order_id, DROP COLUMN supplier_id,
  ADD CONSTRAINT stock_transfer_status_check CHECK (status IN ('in_transit','received','cancelled'));
DROP TABLE purchase_order_charge, purchase_order_line, purchase_order, supplier_item, supplier;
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
