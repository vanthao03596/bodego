-- +goose Up
-- Who made the order in the panel, for the sales of each staff member. Both are NULL when customers ordered themselves.
ALTER TABLE orders
  ADD COLUMN staff_id   bigint,  -- like order_event.actor_id: it stays when the account is deleted
  ADD COLUMN staff_name text;    -- what they were called then, for when the account is gone
CREATE INDEX orders_staff_id_idx ON orders (staff_id, created_at) WHERE staff_id IS NOT NULL;

-- +goose Down
ALTER TABLE orders DROP COLUMN staff_name, DROP COLUMN staff_id;
