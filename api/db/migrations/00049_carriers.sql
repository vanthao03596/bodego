-- +goose Up
-- Giao Hàng Tiết Kiệm (GHTK) delivers parcels too, so what the shop kept for GHN is for each carrier now.
ALTER TABLE ghn_connection RENAME TO carrier_connection;
ALTER TABLE carrier_connection ADD carrier text NOT NULL DEFAULT 'ghn' CHECK (carrier IN ('ghn', 'ghtk'));
ALTER TABLE carrier_connection ALTER carrier DROP DEFAULT;
ALTER TABLE carrier_connection DROP id;
ALTER TABLE carrier_connection ADD PRIMARY KEY (carrier);
ALTER TABLE carrier_connection ADD shop_code text NOT NULL DEFAULT '';     -- GHTK wants it with the token

ALTER TABLE ghn_pickup RENAME TO carrier_pickup;
ALTER TABLE carrier_pickup RENAME shop_id TO place_id;                     -- the carrier's number for the place
ALTER TABLE carrier_pickup ADD carrier text NOT NULL DEFAULT 'ghn' REFERENCES carrier_connection ON DELETE CASCADE;
ALTER TABLE carrier_pickup ALTER carrier DROP DEFAULT;
ALTER TABLE carrier_pickup ADD phone text NOT NULL DEFAULT '';
ALTER TABLE carrier_pickup DROP CONSTRAINT ghn_pickup_pkey;
ALTER TABLE carrier_pickup ADD PRIMARY KEY (carrier, location_id);

-- Codes of the two never look the same: S1.A1.2001297581 is GHTK's. Its numbers for a status are written as GHN's
-- words, which people can read.
ALTER TABLE ghn_waybill RENAME TO waybill;
ALTER TABLE waybill RENAME shop_id TO place_id;
ALTER TABLE waybill ADD carrier text NOT NULL DEFAULT 'ghn' CHECK (carrier IN ('ghn', 'ghtk'));
ALTER TABLE waybill ALTER carrier DROP DEFAULT;
ALTER INDEX ghn_waybill_pkey RENAME TO waybill_pkey;
ALTER INDEX ghn_waybill_one_key RENAME TO waybill_one_key;
ALTER INDEX ghn_waybill_check_at_idx RENAME TO waybill_check_at_idx;

-- +goose Down
DELETE FROM waybill WHERE carrier <> 'ghn';
ALTER INDEX waybill_check_at_idx RENAME TO ghn_waybill_check_at_idx;
ALTER INDEX waybill_one_key RENAME TO ghn_waybill_one_key;
ALTER INDEX waybill_pkey RENAME TO ghn_waybill_pkey;
ALTER TABLE waybill DROP carrier;
ALTER TABLE waybill RENAME place_id TO shop_id;
ALTER TABLE waybill RENAME TO ghn_waybill;

DELETE FROM carrier_connection WHERE carrier <> 'ghn';
ALTER TABLE carrier_pickup DROP carrier;
ALTER TABLE carrier_pickup ADD CONSTRAINT ghn_pickup_pkey PRIMARY KEY (location_id);
ALTER TABLE carrier_pickup DROP phone;
ALTER TABLE carrier_pickup RENAME place_id TO shop_id;
ALTER TABLE carrier_pickup RENAME TO ghn_pickup;

ALTER TABLE carrier_connection DROP shop_code;
ALTER TABLE carrier_connection DROP carrier;
ALTER TABLE carrier_connection ADD id bigint PRIMARY KEY DEFAULT 1 CHECK (id = 1);
ALTER TABLE carrier_connection RENAME TO ghn_connection;
