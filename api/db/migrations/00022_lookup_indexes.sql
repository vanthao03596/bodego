-- +goose NO TRANSACTION
-- Each index is made on its own, so orders wait for one table at a time and not for all of them until the end.
-- If it stops half-way, run it again: it makes the ones that are missing.

-- +goose Up
-- The dashboard, the reports and the status of an order look these up for every order, one by one.
CREATE INDEX IF NOT EXISTS discount_allocation_order_id_idx ON discount_allocation (order_id);
CREATE INDEX IF NOT EXISTS fulfillment_line_fulfillment_order_line_id_idx ON fulfillment_line (fulfillment_order_line_id);
-- The other index on this pair starts with the fulfillment, which the returned quantity isn't looked up by.
CREATE INDEX IF NOT EXISTS return_line_fulfillment_order_line_id_idx ON return_line (fulfillment_order_line_id);
-- Deleting a variant looks for it in every order and cart.
CREATE INDEX IF NOT EXISTS order_line_variant_id_idx ON order_line (variant_id);
CREATE INDEX IF NOT EXISTS cart_line_variant_id_idx ON cart_line (variant_id);
-- What sold of an item lately, for the stock that runs out or doesn't sell.
CREATE INDEX IF NOT EXISTS stock_movement_available_idx ON stock_movement (inventory_item_id, created_at) WHERE state = 'available';

-- +goose Down
DROP INDEX IF EXISTS stock_movement_available_idx;
DROP INDEX IF EXISTS cart_line_variant_id_idx;
DROP INDEX IF EXISTS order_line_variant_id_idx;
DROP INDEX IF EXISTS return_line_fulfillment_order_line_id_idx;
DROP INDEX IF EXISTS fulfillment_line_fulfillment_order_line_id_idx;
DROP INDEX IF EXISTS discount_allocation_order_id_idx;
