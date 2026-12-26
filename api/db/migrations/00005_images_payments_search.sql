-- +goose Up

-- 1. SEARCH: "ao thun den" also finds "Áo thun Đen".
CREATE EXTENSION IF NOT EXISTS unaccent;
-- normalize() first: some keyboards send a letter and its accent separately.
CREATE FUNCTION search_text(p_text text) RETURNS text LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT lower(unaccent(normalize(p_text, NFC))) $$;

-- 2. PRODUCT DESCRIPTIONS AND IMAGES
ALTER TABLE product ADD COLUMN description text NOT NULL DEFAULT '';  -- HTML, cleaned by the API before it is stored
CREATE TABLE image (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_type text NOT NULL,
  data         bytea NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE image ALTER COLUMN data SET STORAGE EXTERNAL;  -- Images are compressed already.
CREATE TABLE product_image (
  product_id bigint NOT NULL REFERENCES product ON DELETE CASCADE,
  image_id   uuid NOT NULL REFERENCES image,
  alt        text NOT NULL DEFAULT '',
  position   smallint NOT NULL,
  PRIMARY KEY (product_id, image_id)
);
CREATE INDEX ON product_image (image_id);

-- 3. ONLINE PAYMENTS
CREATE TABLE payment_link (                    -- the address a customer gets to pay for an order
  order_id   bigint PRIMARY KEY REFERENCES orders,
  token      uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),  -- whoever has it can see the amount and pay
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE payment_attempt (                 -- one visit to the gateway; its answer names the reference
  reference  text PRIMARY KEY,
  order_id   bigint NOT NULL REFERENCES orders,
  gateway    text NOT NULL,
  amount     bigint NOT NULL CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON payment_attempt (order_id);

-- 4. The panel lists and filters products by channel.
CREATE INDEX ON product_publication (product_id);

-- +goose Down
DROP INDEX product_publication_product_id_idx;
DROP TABLE payment_attempt;
DROP TABLE payment_link;
DROP TABLE product_image;
DROP TABLE image;
ALTER TABLE product DROP COLUMN description;
DROP FUNCTION search_text(text);
DROP EXTENSION unaccent;
