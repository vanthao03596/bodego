-- +goose Up
-- Searching for a product took a second with 20,000 of them, nearly all of it for taking the accents out of every name
-- again. Now Postgres keeps the names without accents, and writes them whenever a name changes.
-- IMMUTABLE is what a generated column needs, and true as long as nobody edits the list of accents that comes with
-- unaccent. The schema is named because restoring a backup works these columns out without a search_path.
CREATE OR REPLACE FUNCTION search_text(p_text text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS
$$ SELECT lower(public.unaccent('public.unaccent', normalize(p_text, NFC))) $$;

ALTER TABLE product ADD COLUMN search text NOT NULL GENERATED ALWAYS AS (search_text(title)) STORED;
ALTER TABLE product_variant ADD COLUMN search text NOT NULL GENERATED ALWAYS AS (search_text(title)) STORED;
ALTER TABLE inventory_item ADD COLUMN search text GENERATED ALWAYS AS (search_text(sku)) STORED;

-- The first products by name, which the search shows before anyone types, without sorting all of them.
CREATE INDEX product_by_title ON product (title COLLATE "vi-x-icu");

-- +goose Down
DROP INDEX product_by_title;
ALTER TABLE inventory_item DROP COLUMN search;
ALTER TABLE product_variant DROP COLUMN search;
ALTER TABLE product DROP COLUMN search;

CREATE OR REPLACE FUNCTION search_text(p_text text) RETURNS text LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT lower(unaccent(normalize(p_text, NFC))) $$;
