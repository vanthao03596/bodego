-- +goose Up
-- Which carriers there are is up to the packages in cmd/api/main.go, so that a new one needs no migration.
ALTER TABLE carrier_connection DROP CONSTRAINT carrier_connection_carrier_check;
ALTER TABLE waybill DROP CONSTRAINT waybill_carrier_check;

-- The lists of wards were GHN's. Another carrier can have one of its own now, with its own numbers.
ALTER TABLE ghn_ward RENAME TO carrier_ward;
ALTER TABLE ghn_ward_choice RENAME TO carrier_ward_choice;
ALTER TABLE carrier_ward_choice DROP CONSTRAINT ghn_ward_choice_ward_id_fkey, DROP CONSTRAINT ghn_ward_choice_pkey;
ALTER TABLE carrier_ward DROP CONSTRAINT ghn_ward_pkey;
ALTER TABLE carrier_ward ADD carrier text NOT NULL DEFAULT 'ghn';
ALTER TABLE carrier_ward ALTER carrier DROP DEFAULT, ADD PRIMARY KEY (carrier, id);
ALTER TABLE carrier_ward_choice ADD carrier text NOT NULL DEFAULT 'ghn';
ALTER TABLE carrier_ward_choice ALTER carrier DROP DEFAULT, ADD PRIMARY KEY (carrier, city, ward),
  ADD FOREIGN KEY (carrier, ward_id) REFERENCES carrier_ward ON DELETE CASCADE;

-- The log calls each connection by its name, as it does with everything else.
UPDATE activity SET subject = 'carriers', title = CASE subject WHEN 'ghn-settings' THEN 'GHN' ELSE 'GHTK' END WHERE subject IN ('ghn-settings', 'ghtk-settings');

-- +goose Down
UPDATE activity SET subject = lower(title) || '-settings', title = '' WHERE subject = 'carriers';

DELETE FROM carrier_ward WHERE carrier <> 'ghn';
ALTER TABLE carrier_ward_choice DROP CONSTRAINT carrier_ward_choice_carrier_ward_id_fkey, DROP CONSTRAINT carrier_ward_choice_pkey, DROP carrier;
ALTER TABLE carrier_ward DROP CONSTRAINT carrier_ward_pkey, DROP carrier;
ALTER TABLE carrier_ward RENAME TO ghn_ward;
ALTER TABLE carrier_ward_choice RENAME TO ghn_ward_choice;
ALTER TABLE ghn_ward ADD CONSTRAINT ghn_ward_pkey PRIMARY KEY (id);
ALTER TABLE ghn_ward_choice ADD CONSTRAINT ghn_ward_choice_pkey PRIMARY KEY (city, ward),
  ADD CONSTRAINT ghn_ward_choice_ward_id_fkey FOREIGN KEY (ward_id) REFERENCES ghn_ward ON DELETE CASCADE;

DELETE FROM waybill WHERE carrier NOT IN ('ghn', 'ghtk');
DELETE FROM carrier_connection WHERE carrier NOT IN ('ghn', 'ghtk');
ALTER TABLE waybill ADD CONSTRAINT waybill_carrier_check CHECK (carrier IN ('ghn', 'ghtk'));
ALTER TABLE carrier_connection ADD CONSTRAINT carrier_connection_carrier_check CHECK (carrier IN ('ghn', 'ghtk'));
