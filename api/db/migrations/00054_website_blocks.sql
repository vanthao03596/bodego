-- The home page is a list of blocks that staff put together. Banners are in one of them.

-- +goose Up
CREATE TABLE website_block (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  position      smallint NOT NULL,
  type          text NOT NULL CHECK (type IN ('banner', 'collection', 'categories', 'products', 'promises')),
  visible       boolean NOT NULL DEFAULT true,
  -- Of a collection: null for the first one of the shop. Of products: null once it's deleted, and then there are none.
  collection_id bigint REFERENCES collection ON DELETE SET NULL,
  -- The rest is only for products.
  title         text NOT NULL DEFAULT '', -- empty: the website has words for it
  source        text NOT NULL DEFAULT 'popular' CHECK (source IN ('popular', 'newest', 'collection')),
  look          text NOT NULL DEFAULT 'grid' CHECK (look IN ('grid', 'band')), -- a band has three, on the brand's color
  count         smallint NOT NULL DEFAULT 8 CHECK (count IN (4, 8, 12))
);

-- The ones that a block of categories shows. Without any, it shows all of them.
CREATE TABLE website_block_category (
  block_id    bigint REFERENCES website_block ON DELETE CASCADE,
  category_id bigint REFERENCES category ON DELETE CASCADE,
  position    smallint NOT NULL,
  PRIMARY KEY (block_id, category_id)
);

-- The page as it was: banners at the top, or else a collection.
INSERT INTO website_block (position, type, visible)
  SELECT 0, 'banner', bool_or(visible) FROM website_banner HAVING count(*) > 0;
INSERT INTO website_block (position, type)
  SELECT 1, 'collection' WHERE NOT EXISTS (SELECT 1 FROM website_banner WHERE visible);
INSERT INTO website_block (position, type, source, look) VALUES
  (2, 'categories', 'popular', 'grid'), (3, 'products', 'popular', 'grid'), (4, 'products', 'newest', 'band'), (5, 'promises', 'popular', 'grid');

ALTER TABLE website_banner ADD COLUMN block_id bigint REFERENCES website_block ON DELETE CASCADE;
UPDATE website_banner SET block_id = (SELECT id FROM website_block WHERE type = 'banner');
ALTER TABLE website_banner ALTER COLUMN block_id SET NOT NULL;
CREATE INDEX ON website_banner (block_id);

-- +goose Down
ALTER TABLE website_banner DROP COLUMN block_id;
DROP TABLE website_block_category;
DROP TABLE website_block;
