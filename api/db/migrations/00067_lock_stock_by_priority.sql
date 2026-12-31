-- Orders lock the stock of a product in the order in which locations ship. Transfers did it in that of their IDs, so an order
-- and a transfer of the same product waited for each other, and one of them failed, once a newer location came first.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION lock_stock(p_inventory_item_id bigint, VARIADIC p_location_ids bigint[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO stock_level (location_id, inventory_item_id)
  SELECT id, p_inventory_item_id FROM location WHERE id = ANY (p_location_ids) ORDER BY priority, id ON CONFLICT DO NOTHING;
  PERFORM 1 FROM stock_level s JOIN location l ON l.id = s.location_id
   WHERE s.inventory_item_id = p_inventory_item_id AND l.id = ANY (p_location_ids) ORDER BY l.priority, l.id FOR UPDATE OF s;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION lock_stock(p_inventory_item_id bigint, VARIADIC p_location_ids bigint[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO stock_level (location_id, inventory_item_id)
  SELECT l, p_inventory_item_id FROM unnest(p_location_ids) AS l WHERE l IS NOT NULL ORDER BY l ON CONFLICT DO NOTHING;
  PERFORM 1 FROM stock_level WHERE inventory_item_id = p_inventory_item_id AND location_id = ANY (p_location_ids) ORDER BY location_id FOR UPDATE;
END $$;
-- +goose StatementEnd
