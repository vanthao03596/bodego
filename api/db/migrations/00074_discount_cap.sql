-- +goose Up
-- The most a percentage takes off one order: 20% off, but no more than 100.000đ. NULL is no limit, as before.
-- Free shipping has max_shipping_price instead.
ALTER TABLE discount ADD COLUMN max_discount bigint CHECK (max_discount > 0),
  ADD CONSTRAINT discount_cap_needs_percentage CHECK (max_discount IS NULL OR value_type = 'percentage' AND class <> 'shipping');

-- +goose Down
ALTER TABLE discount DROP COLUMN max_discount;
