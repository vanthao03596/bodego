-- Whether prices include tax is up to the shop, in the panel: when it sells, and when it buys. What was sold or
-- ordered before keeps the tax it had. SHOP_TAX_RATE_BPS and SHOP_TAX_INCLUDED did this until now, for sales only.

-- +goose Up
CREATE TABLE tax_setting (
  id                    bigint PRIMARY KEY DEFAULT 1 CHECK (id = 1), -- there's only one
  rate_bps              integer NOT NULL DEFAULT 1000 CHECK (rate_bps BETWEEN 0 AND 10000),  -- of sales; 0 = no tax
  sales_included        boolean NOT NULL DEFAULT true,   -- in the prices of products and delivery
  -- What a new purchase order starts with:
  purchase_included     boolean NOT NULL DEFAULT false,  -- purchase_order.tax_included
  purchase_in_cost      boolean NOT NULL DEFAULT false   -- purchase_order.tax_in_cost
);
INSERT INTO tax_setting DEFAULT VALUES;

ALTER TABLE purchase_order ADD COLUMN tax_included boolean NOT NULL DEFAULT false;  -- in the unit costs of its lines
ALTER TABLE supplier_item ADD COLUMN tax_included boolean NOT NULL DEFAULT false;   -- in unit_cost

-- As before, but the VAT can be part of unit_cost already. subtotal is what was entered, either way.
CREATE OR REPLACE VIEW purchase_order_line_cost AS
SELECT l.id AS purchase_order_line_id, l.purchase_order_id, l.inventory_item_id, l.quantity, l.unit_cost * l.quantity AS subtotal,
       round(l.unit_cost::numeric * l.quantity * l.tax_rate_bps / (10000 + CASE WHEN o.tax_included THEN l.tax_rate_bps ELSE 0 END))::bigint AS tax,
       greatest(l.unit_cost
         + CASE WHEN w.value > 0 THEN c.amount * l.unit_cost / w.value ELSE c.amount / w.units END
         + CASE WHEN o.tax_in_cost AND NOT o.tax_included THEN l.unit_cost::numeric * l.tax_rate_bps / 10000
                WHEN o.tax_included AND NOT o.tax_in_cost THEN -l.unit_cost::numeric * l.tax_rate_bps / (10000 + l.tax_rate_bps) ELSE 0 END, 0) AS landed_unit_cost
FROM purchase_order_line l JOIN purchase_order o ON o.id = l.purchase_order_id
CROSS JOIN LATERAL (SELECT sum(x.unit_cost * x.quantity) AS value, sum(x.quantity)::numeric AS units
                    FROM purchase_order_line x WHERE x.purchase_order_id = o.id) w
CROSS JOIN LATERAL (SELECT coalesce(sum(CASE kind WHEN 'discount' THEN -amount ELSE amount END), 0) AS amount
                    FROM purchase_order_charge WHERE purchase_order_id = o.id) c;

CREATE OR REPLACE VIEW purchase_order_total AS
SELECT o.id AS purchase_order_id, l.goods, l.tax, c.charges, l.goods + CASE WHEN o.tax_included THEN 0 ELSE l.tax END + c.charges AS total, l.quantity,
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

-- As before, but it also keeps whether that price was with VAT.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION place_purchase_order(p_purchase_order_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE o purchase_order;
BEGIN
  SELECT * INTO o FROM purchase_order WHERE id = p_purchase_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'PURCHASE_ORDER_NOT_FOUND'; END IF;
  IF o.ordered_at IS NOT NULL THEN RETURN (SELECT id FROM stock_transfer WHERE purchase_order_id = o.id); END IF;
  UPDATE purchase_order SET ordered_at = now() WHERE id = o.id;
  INSERT INTO supplier_item (supplier_id, inventory_item_id, supplier_sku, unit_cost, tax_rate_bps, tax_included)
  SELECT o.supplier_id, inventory_item_id, supplier_sku, unit_cost, tax_rate_bps, o.tax_included FROM purchase_order_line WHERE purchase_order_id = o.id ORDER BY inventory_item_id
  ON CONFLICT (supplier_id, inventory_item_id) DO UPDATE
    SET supplier_sku = EXCLUDED.supplier_sku, unit_cost = EXCLUDED.unit_cost, tax_rate_bps = EXCLUDED.tax_rate_bps, tax_included = EXCLUDED.tax_included;
  RETURN create_transfer(gen_random_uuid(), NULL, o.to_location_id, o.reference, o.expected_on,
    (SELECT jsonb_agg(jsonb_build_object('inventory_item_id', inventory_item_id, 'quantity', quantity) ORDER BY id) FROM purchase_order_line WHERE purchase_order_id = o.id),
    p_actor_id, o.supplier_id, false, o.id);
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION place_purchase_order(p_purchase_order_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$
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
CREATE OR REPLACE VIEW purchase_order_line_cost AS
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
CREATE OR REPLACE VIEW purchase_order_total AS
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
ALTER TABLE supplier_item DROP COLUMN tax_included;
ALTER TABLE purchase_order DROP COLUMN tax_included;
DROP TABLE tax_setting;
