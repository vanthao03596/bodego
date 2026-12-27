-- +goose Up
-- What a product cost the shop when it was ordered. It used to be only on the product, so the profit of old orders
-- changed with it. Null: it isn't known.
ALTER TABLE order_line ADD COLUMN unit_cost bigint;

-- Orders from before this get the cost of today, the closest there is.
UPDATE order_line l SET unit_cost = i.unit_cost FROM inventory_item i WHERE i.id = l.inventory_item_id AND i.unit_cost IS NOT NULL;

-- A trigger, so that place_order, add_order_item and whatever adds products to orders later all do it.
-- +goose StatementBegin
CREATE FUNCTION copy_unit_cost() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.unit_cost := (SELECT unit_cost FROM inventory_item WHERE id = NEW.inventory_item_id);
  RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER copy_unit_cost BEFORE INSERT ON order_line
  FOR EACH ROW WHEN (NEW.unit_cost IS NULL) EXECUTE FUNCTION copy_unit_cost();

-- A cost that is entered late also counts for the orders that had none. Those that had one keep it.
-- +goose StatementBegin
CREATE FUNCTION fill_unit_cost() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE order_line SET unit_cost = NEW.unit_cost WHERE inventory_item_id = NEW.id AND unit_cost IS NULL;
  RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER fill_unit_cost AFTER UPDATE OF unit_cost ON inventory_item
  FOR EACH ROW WHEN (NEW.unit_cost IS NOT NULL) EXECUTE FUNCTION fill_unit_cost();

-- What the products of an order bring in and cost, now. Without shipping, tax and money given back on top of the
-- products. What went back into stock costs nothing; what was lost or damaged still does.
-- cost is null when one of the products has none.
CREATE VIEW order_profit AS
SELECT o.id AS order_id, p.goods::bigint AS goods, p.cost::bigint AS cost
FROM orders o
CROSS JOIN LATERAL (
  SELECT coalesce(sum(l.unit_price * l.quantity - d.amount - r.amount), 0) AS goods,
         CASE WHEN bool_or(l.unit_cost IS NULL AND l.quantity > r.restocked) THEN NULL
              ELSE coalesce(sum(l.unit_cost * (l.quantity - r.restocked)), 0) END AS cost
  FROM order_line l
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0) AS amount FROM discount_allocation WHERE order_line_id = l.id) d
  CROSS JOIN LATERAL (SELECT coalesce(sum(subtotal - discount), 0) AS amount,
                             coalesce(sum(quantity) FILTER (WHERE restock_type <> 'no_restock'), 0) AS restocked
                      FROM refund_line WHERE order_line_id = l.id) r
  WHERE l.order_id = o.id) p;

-- +goose Down
DROP VIEW order_profit;
DROP TRIGGER fill_unit_cost ON inventory_item;
DROP TRIGGER copy_unit_cost ON order_line;
DROP FUNCTION fill_unit_cost, copy_unit_cost;
ALTER TABLE order_line DROP COLUMN unit_cost;
