-- Where the carrier takes a parcel, for the order to say so when its address is another one by now.

-- +goose Up
ALTER TABLE waybill ADD COLUMN ship_to jsonb;  -- the order's address then, with the phone number; null: from before this was kept

-- +goose Down
ALTER TABLE waybill DROP COLUMN ship_to;
