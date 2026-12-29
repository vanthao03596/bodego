-- +goose Up
-- The shop's account at Giao Hàng Nhanh (GHN), which picks up parcels and delivers them. 00047 is taken by bank
-- transfers, which may arrive later.
CREATE TABLE ghn_connection (
  id         bigint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  token      bytea NOT NULL,                     -- encrypted with SECRETS_KEY
  token_hint text NOT NULL,                      -- its last characters, to recognize it by
  test       boolean NOT NULL,                   -- GHN's staging, where nobody picks anything up
  -- What a new parcel starts with. Sizes are in centimeters.
  inspection text NOT NULL DEFAULT 'CHOXEMHANGKHONGTHU' CHECK (inspection IN ('CHOTHUHANG', 'CHOXEMHANGKHONGTHU', 'KHONGCHOXEMHANG')),
  length     integer NOT NULL DEFAULT 20 CHECK (length BETWEEN 1 AND 200),
  width      integer NOT NULL DEFAULT 20 CHECK (width BETWEEN 1 AND 200),
  height     integer NOT NULL DEFAULT 10 CHECK (height BETWEEN 1 AND 200),
  checked_at timestamptz,                        -- when a check last worked
  problem    text NOT NULL DEFAULT '' CHECK (problem IN ('', 'token', 'failed'))
);

-- Where GHN picks up what a location ships. They call such a place a shop.
CREATE TABLE ghn_pickup (
  location_id bigint PRIMARY KEY REFERENCES location ON DELETE CASCADE,
  shop_id     bigint NOT NULL,
  name        text NOT NULL,
  address     text NOT NULL
);

-- GHN's own list of wards since July 2025. Parcels need its exact names.
CREATE TABLE ghn_ward (
  id       bigint PRIMARY KEY,
  province text NOT NULL,
  name     text NOT NULL
);

-- Which of them staff chose for a ward that isn't in GHN's list by its name.
CREATE TABLE ghn_ward_choice (
  city    text NOT NULL,                         -- city_key of the address
  ward    text NOT NULL,                         -- as the address has it, in small letters
  ward_id bigint NOT NULL REFERENCES ghn_ward ON DELETE CASCADE,
  PRIMARY KEY (city, ward)
);

CREATE TABLE ghn_waybill (
  code           text PRIMARY KEY,               -- GHN's, the parcel's tracking number
  fulfillment_id bigint NOT NULL REFERENCES fulfillment,
  shop_id        bigint NOT NULL,                -- ghn_pickup.shop_id at the time
  test           boolean NOT NULL,
  status         text NOT NULL,                  -- GHN's own words, such as delivering
  cod            bigint NOT NULL,                -- what the courier collects
  fee            bigint NOT NULL,                -- what GHN charges the shop
  expected_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  check_at       timestamptz DEFAULT now(),      -- when to ask GHN again; NULL once nothing changes anymore
  cancelled_at   timestamptz
);
CREATE UNIQUE INDEX ghn_waybill_one_key ON ghn_waybill (fulfillment_id) WHERE cancelled_at IS NULL;
CREATE INDEX ON ghn_waybill (check_at) WHERE check_at IS NOT NULL;

-- +goose Down
DROP TABLE ghn_waybill, ghn_ward_choice, ghn_ward, ghn_pickup, ghn_connection;
