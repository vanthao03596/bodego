-- +goose Up
-- Exchanges. A return can also say what the customer gets instead. Those items are held for them from the moment the
-- return is open, and join the order when the goods come back, or before that if the shop sends them first.

ALTER TABLE order_return ADD COLUMN exchange_sent_at timestamptz; -- when the new items joined the order
CREATE INDEX order_return_sent_ahead_idx ON order_return (order_id) WHERE status = 'open' AND exchange_sent_at IS NOT NULL;

CREATE TABLE exchange_line (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  return_id         bigint NOT NULL REFERENCES order_return,
  product_id        bigint REFERENCES product ON DELETE SET NULL,
  variant_id        bigint REFERENCES product_variant ON DELETE SET NULL,
  inventory_item_id bigint NOT NULL REFERENCES inventory_item,
  title             text NOT NULL,              -- copied, as in order_line
  variant_title     text,
  sku               text,
  quantity          integer NOT NULL CHECK (quantity > 0),
  unit_price        bigint NOT NULL CHECK (unit_price >= 0),
  replaces_line_id  bigint REFERENCES order_line, -- the line whose price it keeps; NULL at today's price
  kept_discount     bigint NOT NULL DEFAULT 0 CHECK (kept_discount >= 0),   -- what the customer had off on that line
  extra_discount    bigint NOT NULL DEFAULT 0 CHECK (extra_discount >= 0),  -- what staff take off on top
  tax_rate_bps      integer NOT NULL DEFAULT 0,
  tax               bigint NOT NULL DEFAULT 0 CHECK (tax >= 0),
  location_id       bigint REFERENCES location,   -- where it is held; NULL while it isn't
  order_line_id     bigint REFERENCES order_line, -- once it's part of the order
  CHECK (kept_discount + extra_discount <= unit_price * quantity)
);
CREATE INDEX ON exchange_line (return_id);
CREATE INDEX ON exchange_line (order_line_id);

-- 1. MONEY

-- What p_quantity units of an order line are worth, counted after the units that came back or were removed already and
-- p_skip more. Rounding runs on from unit to unit, so the parts of a line always add up to the whole line.
-- +goose StatementBegin
CREATE FUNCTION line_share(p_order_line_id bigint, p_quantity bigint, p_skip bigint DEFAULT 0)
RETURNS TABLE (subtotal bigint, discount bigint, tax bigint, tax_included boolean) LANGUAGE sql STABLE AS $$
  SELECT l.unit_price * p_quantity,
         (round(d.amount * (x.done + p_quantity) / l.quantity) - round(d.amount * x.done / l.quantity))::bigint,
         (round(t.amount * (x.done + p_quantity) / l.quantity) - round(t.amount * x.done / l.quantity))::bigint, o.tax_included
  FROM order_line l JOIN orders o ON o.id = l.order_id
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::numeric AS amount FROM discount_allocation WHERE order_line_id = l.id) d
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::numeric AS amount FROM tax_line WHERE order_line_id = l.id) t
  CROSS JOIN LATERAL (SELECT coalesce(sum(quantity), 0) + p_skip AS done FROM refund_line WHERE order_line_id = l.id) x
  WHERE l.id = p_order_line_id;
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION add_refund_line(p_refund_id bigint, p_order_line_id bigint, p_return_line_id bigint, p_quantity integer,
                                           p_restock_type text, p_location_id bigint) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO refund_line (refund_id, order_line_id, return_line_id, quantity, restock_type, location_id, subtotal, discount, tax, tax_included)
  SELECT p_refund_id, p_order_line_id, p_return_line_id, p_quantity, p_restock_type, p_location_id, s.subtotal, s.discount, s.tax, s.tax_included
  FROM line_share(p_order_line_id, p_quantity) s;
$$;
-- +goose StatementEnd

-- What the shop will owe the customer for the goods of a return that are still to come, after the fees that receive_return keeps.
-- +goose StatementBegin
CREATE FUNCTION return_value(p_return_id bigint) RETURNS bigint LANGUAGE sql STABLE AS $$
  WITH waiting AS (
    SELECT fol.order_line_id, l.quantity - x.done AS quantity, CASE WHEN x.done = 0 THEN l.restocking_fee ELSE 0 END AS fee
    FROM return_line l JOIN fulfillment_order_line fol ON fol.id = l.fulfillment_order_line_id
    CROSS JOIN LATERAL (SELECT coalesce(sum(quantity), 0) AS done FROM refund_line WHERE return_line_id = l.id) x
    WHERE l.return_id = p_return_id AND l.quantity > x.done
  )
  SELECT greatest(0, g.amount - f.amount - CASE WHEN EXISTS (SELECT 1 FROM refund WHERE return_id = t.id) THEN 0 ELSE t.shipping_fee END)::bigint
  FROM order_return t
  CROSS JOIN (SELECT coalesce(sum(s.subtotal - s.discount + CASE WHEN s.tax_included THEN 0 ELSE s.tax END), 0) AS amount
              FROM (SELECT order_line_id, sum(quantity)::bigint AS quantity FROM waiting GROUP BY 1) w CROSS JOIN LATERAL line_share(w.order_line_id, w.quantity) s) g
  CROSS JOIN (SELECT coalesce(sum(fee), 0) AS amount FROM waiting) f
  WHERE t.id = p_return_id;
$$;
-- +goose StatementEnd

-- When the new items go out first, the customer owes both until the old ones are back. "expected" is the part of that debt
-- which the goods on their way will settle: nobody has to pay it, unless the return is closed without them.
CREATE OR REPLACE VIEW order_balance AS
SELECT o.id AS order_id, o.number, o.total AS original_total, o.total - r.reduced AS current_total,
       p.paid, p.refunded, m.balance + least(e.value, greatest(-m.balance, 0)) AS balance, least(e.value, greatest(-m.balance, 0)) AS expected
FROM orders o
CROSS JOIN LATERAL (
  SELECT coalesce((SELECT sum(l.amount) FROM refund_line l JOIN refund f ON f.id = l.refund_id WHERE f.order_id = o.id), 0)
       + coalesce((SELECT sum(f.adjustment) FROM refund f WHERE f.order_id = o.id), 0) AS reduced) r
CROSS JOIN LATERAL (
  SELECT coalesce(sum(t.amount) FILTER (WHERE t.kind IN ('sale','capture')), 0) AS paid,
         coalesce(sum(t.amount) FILTER (WHERE t.kind = 'refund'), 0) AS refunded
  FROM payment_transaction t WHERE t.order_id = o.id AND t.status = 'success') p
CROSS JOIN LATERAL (SELECT p.paid - p.refunded - (o.total - r.reduced) AS balance) m
CROSS JOIN LATERAL (
  SELECT coalesce(sum(return_value(t.id)), 0) AS value FROM order_return t
  WHERE t.order_id = o.id AND t.status = 'open' AND t.exchange_sent_at IS NOT NULL) e;

-- 2. PUTTING ITEMS ON AN ORDER THAT IS THERE ALREADY

-- The same rules as in place_order: quantity breaks look at every unit in the order, someone who only left an email gets
-- no group price, and this order doesn't make its own customer a returning one.
-- +goose StatementBegin
CREATE FUNCTION order_price(o orders, p_variant_id bigint, p_quantity bigint) RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT variant_price(p_variant_id, p_quantity + (SELECT coalesce(sum(l.quantity - coalesce((SELECT sum(quantity) FROM refund_line WHERE order_line_id = l.id), 0)), 0)
                                                   FROM order_line l WHERE l.order_id = (o).id AND l.variant_id = p_variant_id)::bigint,
                       (o).currency, (o).channel_id, CASE WHEN NOT (o).guest THEN (o).customer_id END, (o).id);
$$;
-- +goose StatementEnd

-- Where an item can ship from: at one of p_prefer or with the rest of the order if there's enough there, or else at the
-- first location that has it. Lock the stock first.
-- +goose StatementBegin
CREATE FUNCTION choose_location(p_order_id bigint, p_inventory_item_id bigint, p_quantity bigint, p_oversell boolean, p_prefer bigint[], p_name text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
  i             inventory_item;
  v_pickup_id   bigint;
  v_location_id bigint;
BEGIN
  SELECT * INTO i FROM inventory_item WHERE id = p_inventory_item_id;
  SELECT location_id INTO v_pickup_id FROM fulfillment_order WHERE order_id = p_order_id AND delivery_method = 'pickup' LIMIT 1;
  SELECT l.id INTO v_location_id
  FROM location l LEFT JOIN stock_level s ON s.location_id = l.id AND s.inventory_item_id = i.id
  WHERE (NOT i.requires_shipping OR v_pickup_id IS NULL OR l.id = v_pickup_id) AND (NOT i.tracked OR p_oversell OR s.available >= p_quantity)
  ORDER BY l.id = ANY (p_prefer) DESC,
           EXISTS (SELECT 1 FROM fulfillment_order f WHERE f.order_id = p_order_id AND f.location_id = l.id AND f.status IN ('open','in_progress')) DESC,
           l.priority, l.id LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'OUT_OF_STOCK' USING DETAIL = jsonb_build_object('item', p_name)::text; END IF;
  RETURN v_location_id;
END $$;
-- +goose StatementEnd

-- Locks the stock of these items everywhere, in the order in which place_order and the others get to it.
-- +goose StatementBegin
CREATE FUNCTION lock_items(p_inventory_item_ids bigint[]) RETURNS void LANGUAGE sql AS $$
  SELECT 1 FROM stock_level s JOIN location l ON l.id = s.location_id
  WHERE s.inventory_item_id = ANY (p_inventory_item_ids) ORDER BY l.priority, l.id, s.inventory_item_id FOR UPDATE OF s;
$$;
-- +goose StatementEnd

-- Something to ship from a location, together with what already ships from there.
-- +goose StatementBegin
CREATE FUNCTION add_to_shipment(p_order_id bigint, p_order_line_id bigint, p_location_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  l        order_line;
  v_method text;
  v_fo_id  bigint;
BEGIN
  SELECT * INTO l FROM order_line WHERE id = p_order_line_id;
  v_method := CASE WHEN NOT l.requires_shipping THEN 'none'
                   WHEN EXISTS (SELECT 1 FROM fulfillment_order WHERE order_id = p_order_id AND delivery_method = 'pickup') THEN 'pickup' ELSE 'shipping' END;
  SELECT id INTO v_fo_id FROM fulfillment_order
   WHERE order_id = p_order_id AND location_id = p_location_id AND delivery_method = v_method AND status IN ('open','in_progress') ORDER BY id LIMIT 1;
  IF NOT FOUND THEN
    INSERT INTO fulfillment_order (order_id, location_id, delivery_method) VALUES (p_order_id, p_location_id, v_method) RETURNING id INTO v_fo_id;
  END IF;
  INSERT INTO fulfillment_order_line (fulfillment_order_id, order_line_id, quantity, remaining_quantity) VALUES (v_fo_id, l.id, l.quantity, l.quantity);
END $$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION add_order_item(p_order_id bigint, p_key uuid, p_variant_id bigint, p_quantity integer, p_tax_rate_bps integer,
                                          p_actor_id bigint DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
  o             orders;
  v             record;
  v_line_id     bigint;
  v_location_id bigint;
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

  SELECT x.id, x.product_id, x.title AS variant_title, x.taxable, x.oversell, p.title, i.id AS item, i.sku, i.requires_shipping,
         EXISTS (SELECT 1 FROM product_option WHERE product_id = p.id) AS has_options
    INTO v
  FROM product_variant x JOIN product p ON p.id = x.product_id JOIN inventory_item i ON i.id = x.inventory_item_id
  WHERE x.id = p_variant_id AND p.status = 'active' AND on_channel(p.id, o.channel_id);
  IF NOT FOUND THEN RAISE EXCEPTION 'ITEM_UNAVAILABLE'; END IF;
  v_price := order_price(o, v.id, p_quantity);
  v_tax := CASE WHEN v.taxable THEN round(v_price * p_quantity * p_tax_rate_bps / (10000.0 + CASE WHEN o.tax_included THEN p_tax_rate_bps ELSE 0 END)) ELSE 0 END;
  PERFORM lock_items(ARRAY[v.item]);
  v_location_id := choose_location(o.id, v.item, p_quantity, v.oversell, '{}', NULL);

  INSERT INTO order_line (order_id, product_id, variant_id, inventory_item_id, title, variant_title, sku, unit_price, quantity, requires_shipping)
  VALUES (o.id, v.product_id, v.id, v.item, v.title, CASE WHEN v.has_options THEN v.variant_title END, v.sku, v_price, p_quantity, v.requires_shipping)
  RETURNING id INTO v_line_id;
  IF v_tax > 0 THEN INSERT INTO tax_line (order_line_id, title, rate_bps, amount) VALUES (v_line_id, 'VAT', p_tax_rate_bps, v_tax); END IF;
  PERFORM add_to_shipment(o.id, v_line_id, v_location_id);
  PERFORM move_stock(p_key, v_location_id, v.item, -p_quantity, p_quantity, 'order_edited', 'order', o.id, p_actor_id);

  UPDATE orders SET subtotal = subtotal + v_price * p_quantity, tax_total = tax_total + v_tax, closed_at = NULL WHERE id = o.id;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_item_added', p_actor_id,
    jsonb_build_object('key', p_key, 'order_line_id', v_line_id, 'title', v.title, 'quantity', p_quantity));
  RETURN v_line_id;
END $$;
-- +goose StatementEnd

-- 3. EXCHANGES. write, hold and drop are for the functions below; the order is locked already.

-- Writes down what the customer gets, and for how much. p_lines: [{variant_id, quantity, discount}].
-- For something of the same product they pay what they paid, plus or minus what the two differ in price today. Anything
-- else, and more of it than comes back, has today's price. discount is what staff take off on top.
-- +goose StatementBegin
CREATE FUNCTION write_exchange(o orders, p_return_id bigint, p_lines jsonb) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  r          record;
  v          record;
  s          record;
  k          record;
  v_rate     integer := (SELECT rate_bps FROM tax_setting);
  v_left     integer;
  v_take     integer;
  v_extra    bigint;
  v_off      bigint;
  v_price    bigint;
  v_customer bigint := CASE WHEN NOT o.guest THEN o.customer_id END;
BEGIN
  FOR r IN SELECT * FROM jsonb_to_recordset(coalesce(p_lines, '[]')) AS x(variant_id bigint, quantity integer, discount bigint) LOOP
    IF coalesce(r.quantity, 0) <= 0 THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;
    SELECT x.id, x.product_id, x.taxable, p.title, i.id AS item, i.sku, p.status = 'active' AND on_channel(p.id, o.channel_id) AS on_sale,
           CASE WHEN EXISTS (SELECT 1 FROM product_option WHERE product_id = p.id) THEN x.title END AS variant_title
      INTO v
    FROM product_variant x JOIN product p ON p.id = x.product_id JOIN inventory_item i ON i.id = x.inventory_item_id WHERE x.id = r.variant_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'ITEM_UNAVAILABLE'; END IF;
    v_left := r.quantity;
    v_extra := coalesce(r.discount, 0);

    -- The units of this product that come back, without those that something above already replaces.
    FOR s IN SELECT ol.id, ol.variant_id, ol.unit_price, ol.quantity AS ordered, u.used, x.received, x.returning - u.used AS quantity,
                    (SELECT coalesce(max(rate_bps), 0) FROM tax_line WHERE order_line_id = ol.id) AS rate
             FROM (SELECT fol.order_line_id, sum(l.quantity)::integer AS returning,
                          sum((SELECT coalesce(sum(quantity), 0) FROM refund_line WHERE return_line_id = l.id))::integer AS received
                   FROM return_line l JOIN fulfillment_order_line fol ON fol.id = l.fulfillment_order_line_id WHERE l.return_id = p_return_id GROUP BY 1) x
             JOIN order_line ol ON ol.id = x.order_line_id
             CROSS JOIN LATERAL (SELECT coalesce(sum(e.quantity), 0)::integer AS used FROM exchange_line e WHERE e.return_id = p_return_id AND e.replaces_line_id = ol.id) u
             WHERE ol.product_id = v.product_id AND x.returning > u.used ORDER BY ol.id LOOP
      EXIT WHEN v_left = 0;
      v_take := least(v_left, s.quantity);
      SELECT * INTO k FROM line_share(s.id, v_take, s.used - s.received);
      v_price := greatest(0, s.unit_price + CASE WHEN s.variant_id IS DISTINCT FROM v.id THEN
        coalesce(variant_price(v.id, s.ordered, o.currency, o.channel_id, v_customer, o.id) - variant_price(s.variant_id, s.ordered, o.currency, o.channel_id, v_customer, o.id), 0) ELSE 0 END);
      k.discount := least(k.discount, v_price * v_take);
      v_off := least(v_extra, v_price * v_take - k.discount);
      INSERT INTO exchange_line (return_id, product_id, variant_id, inventory_item_id, title, variant_title, sku, quantity, unit_price, replaces_line_id,
                                 kept_discount, extra_discount, tax_rate_bps, tax)
      VALUES (p_return_id, v.product_id, v.id, v.item, v.title, v.variant_title, v.sku, v_take, v_price, s.id, k.discount, v_off, s.rate,
              greatest(0, k.tax + round(((v_price - s.unit_price) * v_take - v_off) * s.rate / (10000.0 + CASE WHEN o.tax_included THEN s.rate ELSE 0 END))));
      v_left := v_left - v_take;
      v_extra := v_extra - v_off;
    END LOOP;

    IF v_left > 0 THEN
      -- A product that isn't on sale anymore can still replace as many of itself as come back.
      IF NOT v.on_sale THEN RAISE EXCEPTION 'ITEM_UNAVAILABLE'; END IF;
      v_price := order_price(o, v.id, v_left);
      v_off := least(v_extra, v_price * v_left);
      INSERT INTO exchange_line (return_id, product_id, variant_id, inventory_item_id, title, variant_title, sku, quantity, unit_price, extra_discount, tax_rate_bps, tax)
      VALUES (p_return_id, v.product_id, v.id, v.item, v.title, v.variant_title, v.sku, v_left, v_price, v_off, CASE WHEN v.taxable THEN v_rate ELSE 0 END,
              CASE WHEN v.taxable THEN round((v_price * v_left - v_off) * v_rate / (10000.0 + CASE WHEN o.tax_included THEN v_rate ELSE 0 END)) ELSE 0 END);
      v_extra := v_extra - v_off;
    END IF;
    IF v_extra > 0 THEN RAISE EXCEPTION 'EXCHANGE_DISCOUNT_TOO_BIG'; END IF;
  END LOOP;
END $$;
-- +goose StatementEnd

-- From here on nobody else can buy them.
-- +goose StatementBegin
CREATE FUNCTION hold_exchange(p_order_id bigint, p_return_id bigint, p_actor_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  r             record;
  v_location_id bigint;
  v_used        bigint[] := '{}';
BEGIN
  PERFORM lock_items((SELECT array_agg(inventory_item_id) FROM exchange_line WHERE return_id = p_return_id));
  FOR r IN SELECT e.inventory_item_id AS item, sum(e.quantity)::integer AS quantity, coalesce(bool_or(v.oversell), false) AS oversell,
                  max(concat_ws(' / ', e.title, e.variant_title)) AS name
           FROM exchange_line e LEFT JOIN product_variant v ON v.id = e.variant_id WHERE e.return_id = p_return_id GROUP BY 1 ORDER BY 1 LOOP
    v_location_id := choose_location(p_order_id, r.item, r.quantity, r.oversell, v_used, r.name);
    v_used := v_used || v_location_id;
    UPDATE exchange_line SET location_id = v_location_id WHERE return_id = p_return_id AND inventory_item_id = r.item;
    PERFORM move_stock(gen_random_uuid(), v_location_id, r.item, -r.quantity, r.quantity, 'exchange_held', 'order', p_order_id, p_actor_id);
  END LOOP;
END $$;
-- +goose StatementEnd

-- Puts what is held for an exchange back on sale. What has joined the order stays.
-- +goose StatementBegin
CREATE FUNCTION drop_exchange(p_order_id bigint, p_return_id bigint, p_actor_id bigint) RETURNS void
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

-- Puts the new items on the order, ready to ship. It happens by itself when everything has come back.
-- +goose StatementBegin
CREATE FUNCTION send_exchange(p_return_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  o         orders;
  t         order_return;
  r         record;
  v_line_id bigint;
  v_index   smallint;
BEGIN
  SELECT * INTO t FROM order_return WHERE id = p_return_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_FOUND'; END IF;
  o := lock_order(t.order_id);
  SELECT * INTO t FROM order_return WHERE id = p_return_id;                -- again, now that it's locked
  IF t.exchange_sent_at IS NOT NULL THEN RETURN; END IF;                   -- a double click
  IF t.status <> 'open' THEN RAISE EXCEPTION 'RETURN_NOT_OPEN'; END IF;
  IF NOT EXISTS (SELECT 1 FROM exchange_line WHERE return_id = t.id) THEN RAISE EXCEPTION 'NOTHING_LEFT'; END IF;

  FOR r IN SELECT e.*, i.requires_shipping FROM exchange_line e JOIN inventory_item i ON i.id = e.inventory_item_id WHERE e.return_id = t.id ORDER BY e.id LOOP
    INSERT INTO order_line (order_id, product_id, variant_id, inventory_item_id, title, variant_title, sku, unit_price, quantity, requires_shipping)
    VALUES (o.id, r.product_id, r.variant_id, r.inventory_item_id, r.title, r.variant_title, r.sku, r.unit_price, r.quantity, r.requires_shipping)
    RETURNING id INTO v_line_id;
    UPDATE exchange_line SET order_line_id = v_line_id WHERE id = r.id;
    IF r.tax > 0 THEN INSERT INTO tax_line (order_line_id, title, rate_bps, amount) VALUES (v_line_id, 'VAT', r.tax_rate_bps, r.tax); END IF;
    -- What it keeps comes from the same discounts as on the old line, in the same proportion.
    INSERT INTO discount_allocation (order_id, order_line_id, index, amount)
    SELECT o.id, v_line_id, a.index, round(r.kept_discount * a.upto / a.total) - round(r.kept_discount * (a.upto - a.amount) / a.total)
    FROM (SELECT index, amount, sum(amount) OVER (ORDER BY index) AS upto, sum(amount) OVER () AS total FROM discount_allocation WHERE order_line_id = r.replaces_line_id) a
    WHERE r.kept_discount > 0;
    IF r.extra_discount > 0 THEN
      IF v_index IS NULL THEN
        SELECT coalesce(max(index), -1) + 1 INTO v_index FROM discount_application WHERE order_id = o.id;
        INSERT INTO discount_application (order_id, index, title, value_type, value, allocation)
        SELECT o.id, v_index, 'Giảm khi đổi hàng', 'fixed', sum(extra_discount), 'across' FROM exchange_line WHERE return_id = t.id;
      END IF;
      INSERT INTO discount_allocation (order_id, order_line_id, index, amount) VALUES (o.id, v_line_id, v_index, r.extra_discount);
    END IF;
    PERFORM add_to_shipment(o.id, v_line_id, r.location_id);
  END LOOP;
  UPDATE orders SET subtotal = subtotal + e.goods, discount_total = discount_total + e.discount, tax_total = tax_total + e.tax, closed_at = NULL
  FROM (SELECT sum(unit_price * quantity) AS goods, sum(kept_discount + extra_discount) AS discount, sum(tax) AS tax FROM exchange_line WHERE return_id = t.id) e
  WHERE id = o.id;
  UPDATE order_return SET exchange_sent_at = now() WHERE id = t.id;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_exchange_sent', p_actor_id, jsonb_build_object('return', t.name));
END $$;
-- +goose StatementEnd

-- The customer wants something else after all, or only their money: p_lines replaces everything that was chosen.
-- +goose StatementBegin
CREATE FUNCTION change_exchange(p_return_id bigint, p_lines jsonb, p_actor_id bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  o orders;
  t order_return;
BEGIN
  SELECT * INTO t FROM order_return WHERE id = p_return_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_FOUND'; END IF;
  o := lock_order(t.order_id);
  SELECT * INTO t FROM order_return WHERE id = p_return_id;                -- again, now that it's locked
  IF t.status NOT IN ('requested','open') THEN RAISE EXCEPTION 'RETURN_NOT_OPEN'; END IF;
  IF t.exchange_sent_at IS NOT NULL THEN RAISE EXCEPTION 'EXCHANGE_SENT'; END IF;
  -- Both the old and the new items, before any of them moves.
  PERFORM lock_items(ARRAY(SELECT inventory_item_id FROM exchange_line WHERE return_id = t.id
                           UNION SELECT v.inventory_item_id FROM jsonb_to_recordset(p_lines) AS x(variant_id bigint) JOIN product_variant v ON v.id = x.variant_id));
  PERFORM drop_exchange(o.id, t.id, p_actor_id);
  DELETE FROM exchange_line WHERE return_id = t.id;
  PERFORM write_exchange(o, t.id, p_lines);
  IF t.status = 'open' THEN PERFORM hold_exchange(o.id, t.id, p_actor_id); END IF;
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_exchange_changed', p_actor_id, jsonb_build_object('return', t.name));
END $$;
-- +goose StatementEnd

-- 4. RETURNS, NOW WITH AN EXCHANGE

DROP FUNCTION create_return;
-- p_exchange is what the customer gets instead, for write_exchange. Something they only asked for isn't held yet.
-- +goose StatementBegin
CREATE FUNCTION create_return(p_order_id bigint, p_key uuid, p_lines jsonb, p_shipping_fee bigint DEFAULT 0, p_actor_id bigint DEFAULT NULL,
                              p_requested boolean DEFAULT false, p_exchange jsonb DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql AS $$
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
  PERFORM write_exchange(o, t.id, p_exchange);
  IF NOT p_requested THEN PERFORM hold_exchange(o.id, t.id, p_actor_id); END IF;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, CASE WHEN p_requested THEN 'order_return_requested' ELSE 'order_return_created' END, p_actor_id, jsonb_build_object('return', t.name));
  RETURN t.id;
END $$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION answer_return(p_return_id bigint, p_approve boolean, p_reason text DEFAULT NULL, p_actor_id bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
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
  IF p_approve THEN PERFORM hold_exchange(o.id, t.id, p_actor_id); END IF;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload)
  VALUES (o.id, CASE WHEN p_approve THEN 'order_return_approved' ELSE 'order_return_declined' END, p_actor_id, jsonb_build_object('return', t.name));
END $$;
-- +goose StatementEnd

DROP FUNCTION process_return;
-- p_send_exchange: the new items join the order now, also when more has to come back.
-- +goose StatementBegin
CREATE FUNCTION process_return(p_return_id bigint, p_key uuid, p_location_id bigint DEFAULT NULL, p_lines jsonb DEFAULT NULL, p_actor_id bigint DEFAULT NULL,
                               p_send_exchange boolean DEFAULT false) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
  o       orders;
  t       order_return;
  f       refund;
  r       record;
  v_lines jsonb;
  v_fee   bigint;
  v_all   boolean;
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
  v_all := NOT EXISTS (SELECT 1 FROM return_line l WHERE l.return_id = t.id
                         AND l.quantity > (SELECT coalesce(sum(quantity), 0) FROM refund_line WHERE return_line_id = l.id));
  -- Before floor_order_total: what the customer gets instead keeps the order's worth above zero.
  IF (v_all OR p_send_exchange) AND EXISTS (SELECT 1 FROM exchange_line WHERE return_id = t.id) THEN PERFORM send_exchange(t.id, p_actor_id); END IF;
  UPDATE refund SET adjustment = -least(v_fee, (SELECT sum(amount) FROM refund_line WHERE refund_id = f.id)) WHERE id = f.id;
  PERFORM floor_order_total(f.id);

  FOR r IN SELECT x.location_id, ol.inventory_item_id AS item, sum(x.quantity)::integer AS quantity
           FROM refund_line x JOIN order_line ol ON ol.id = x.order_line_id JOIN location loc ON loc.id = x.location_id
           WHERE x.refund_id = f.id AND ol.inventory_item_id IS NOT NULL
           GROUP BY loc.priority, x.location_id, ol.inventory_item_id ORDER BY loc.priority, x.location_id, ol.inventory_item_id LOOP
    PERFORM move_stock(p_key, r.location_id, r.item, r.quantity, 0, 'restock', 'order_return', t.id, p_actor_id);
  END LOOP;
  IF v_all THEN UPDATE order_return SET status = 'closed', closed_at = now() WHERE id = t.id; END IF;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_return_processed', p_actor_id, jsonb_build_object('return', t.name, 'refund_id', f.id));
  RETURN f.id;
END $$;
-- +goose StatementEnd

DROP FUNCTION receive_return;
-- process_return, and once everything a customer refused is back they no longer owe the shipping either. p_refund is the money
-- they get back right away, which has to be what the shop owes them then: whoever pays it out saw that amount.
-- +goose StatementBegin
CREATE FUNCTION receive_return(p_return_id bigint, p_key uuid, p_location_id bigint, p_lines jsonb, p_actor_id bigint DEFAULT NULL,
                               p_send_exchange boolean DEFAULT false, p_refund bigint DEFAULT 0) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE
  v_refund bigint := process_return(p_return_id, p_key, p_location_id, p_lines, p_actor_id, p_send_exchange);
  v_order  bigint;
  v_key    uuid := md5(p_key || ' refund')::uuid;                          -- the same again when the request is repeated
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
  IF p_refund > 0 AND NOT EXISTS (SELECT 1 FROM refund WHERE idempotency_key = v_key) THEN
    SELECT order_id INTO v_order FROM order_return WHERE id = p_return_id;
    IF p_refund IS DISTINCT FROM (SELECT balance FROM order_balance WHERE order_id = v_order) THEN RAISE EXCEPTION 'REFUND_CHANGED'; END IF;
    PERFORM refund_payment(v_order, v_key, p_refund, true, NULL, p_actor_id);
  END IF;
  RETURN v_refund;
END $$;
-- +goose StatementEnd

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION close_return(p_return_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  o orders;
  t order_return;
BEGIN
  SELECT * INTO t FROM order_return WHERE id = p_return_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_FOUND'; END IF;
  o := lock_order(t.order_id);
  UPDATE order_return SET status = CASE WHEN EXISTS (SELECT 1 FROM refund WHERE return_id = p_return_id) THEN 'closed' ELSE 'cancelled' END, closed_at = now()
   WHERE id = p_return_id AND status IN ('open','requested');
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM drop_exchange(o.id, t.id, p_actor_id);
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_return_closed', p_actor_id, jsonb_build_object('return', t.name));
END $$;
-- +goose StatementEnd

-- +goose Down
SELECT drop_exchange(order_id, id, NULL) FROM order_return; -- what was held goes back on sale
DROP FUNCTION create_return, process_return, receive_return, change_exchange, send_exchange, drop_exchange, hold_exchange, write_exchange,
  add_to_shipment, lock_items, choose_location, order_price;
DROP VIEW order_balance;
DROP FUNCTION return_value;
CREATE VIEW order_balance AS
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
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION add_refund_line(p_refund_id bigint, p_order_line_id bigint, p_return_line_id bigint, p_quantity integer, p_restock_type text, p_location_id bigint)
 RETURNS void
 LANGUAGE sql
AS $$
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
CREATE OR REPLACE FUNCTION add_order_item(p_order_id bigint, p_key uuid, p_variant_id bigint, p_quantity integer, p_tax_rate_bps integer, p_actor_id bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
AS $$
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
CREATE OR REPLACE FUNCTION create_return(p_order_id bigint, p_key uuid, p_lines jsonb, p_shipping_fee bigint DEFAULT 0, p_actor_id bigint DEFAULT NULL::bigint, p_requested boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE plpgsql
AS $$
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
CREATE OR REPLACE FUNCTION answer_return(p_return_id bigint, p_approve boolean, p_reason text DEFAULT NULL::text, p_actor_id bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
AS $$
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
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION process_return(p_return_id bigint, p_key uuid, p_location_id bigint DEFAULT NULL::bigint, p_lines jsonb DEFAULT NULL::jsonb, p_actor_id bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
AS $$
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
CREATE OR REPLACE FUNCTION receive_return(p_return_id bigint, p_key uuid, p_location_id bigint, p_lines jsonb, p_actor_id bigint DEFAULT NULL::bigint)
 RETURNS bigint
 LANGUAGE plpgsql
AS $$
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
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION close_return(p_return_id bigint, p_actor_id bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
AS $$
DECLARE
  o orders;
  t order_return;
BEGIN
  SELECT * INTO t FROM order_return WHERE id = p_return_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'RETURN_NOT_FOUND'; END IF;
  o := lock_order(t.order_id);
  UPDATE order_return SET status = CASE WHEN EXISTS (SELECT 1 FROM refund WHERE return_id = p_return_id) THEN 'closed' ELSE 'cancelled' END, closed_at = now()
   WHERE id = p_return_id AND status IN ('open','requested');
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM refresh_order_status(o.id);
  INSERT INTO order_event (order_id, type, actor_id, payload) VALUES (o.id, 'order_return_closed', p_actor_id, jsonb_build_object('return', t.name));
END $$;
-- +goose StatementEnd
DROP FUNCTION line_share;
DROP TABLE exchange_line;
ALTER TABLE order_return DROP COLUMN exchange_sent_at;
