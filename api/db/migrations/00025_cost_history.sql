-- What an item cost before each change, so that a report on last month doesn't value the stock at today's cost.

-- +goose Up
CREATE TABLE inventory_cost_change (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  inventory_item_id bigint NOT NULL REFERENCES inventory_item ON DELETE CASCADE,
  cost_before       bigint NOT NULL,           -- the cost until created_at
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON inventory_cost_change (inventory_item_id, created_at);

-- So far, only receiving a purchase order wrote it down.
INSERT INTO inventory_cost_change (inventory_item_id, cost_before, created_at)
SELECT l.inventory_item_id, r.cost_before, t.created_at
FROM transfer_receipt_line r JOIN transfer_receipt t ON t.id = r.receipt_id JOIN stock_transfer_line l ON l.id = r.line_id
WHERE r.cost_before IS DISTINCT FROM r.cost_after AND r.cost_before IS NOT NULL
ORDER BY t.created_at, r.receipt_id, r.line_id;

-- +goose StatementBegin
CREATE FUNCTION keep_unit_cost() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO inventory_cost_change (inventory_item_id, cost_before) VALUES (OLD.id, OLD.unit_cost);
  RETURN NULL;
END $$;
-- +goose StatementEnd
-- A cost that is entered late isn't a change: it also counts for the time before, as it does for orders (fill_unit_cost).
CREATE TRIGGER keep_unit_cost AFTER UPDATE OF unit_cost ON inventory_item
  FOR EACH ROW WHEN (OLD.unit_cost IS NOT NULL AND NEW.unit_cost IS DISTINCT FROM OLD.unit_cost) EXECUTE FUNCTION keep_unit_cost();

-- +goose Down
DROP TRIGGER keep_unit_cost ON inventory_item;
DROP FUNCTION keep_unit_cost;
DROP TABLE inventory_cost_change;
