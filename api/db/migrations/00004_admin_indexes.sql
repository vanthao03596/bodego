-- +goose Up
-- The order list and the dashboard read orders by date.
CREATE INDEX orders_created_at_idx ON orders (created_at DESC, id DESC);
-- The history of one item, newest first.
CREATE INDEX stock_movement_item_idx ON stock_movement (inventory_item_id, id DESC);

-- +goose Down
DROP INDEX stock_movement_item_idx;
DROP INDEX orders_created_at_idx;
