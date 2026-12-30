-- Two more kinds of blocks for the home page: an image with texts beside it, and texts alone.

-- +goose Up
ALTER TABLE website_block DROP CONSTRAINT website_block_type_check,
  ADD CONSTRAINT website_block_type_check CHECK (type IN ('banner', 'collection', 'categories', 'products', 'promises', 'picture', 'text')),
  ADD COLUMN image_id uuid REFERENCES image,
  ADD CONSTRAINT website_block_image_check CHECK (type <> 'picture' OR image_id IS NOT NULL),
  ADD COLUMN side   text NOT NULL DEFAULT 'left' CHECK (side IN ('left', 'right')), -- where the image is, on a wide screen
  ADD COLUMN body   text NOT NULL DEFAULT '',
  ADD COLUMN button text NOT NULL DEFAULT '', -- empty: the website has a word for it
  ADD COLUMN link   text NOT NULL DEFAULT 'none' CHECK (link IN ('none', 'all', 'newest', 'category', 'collection', 'product')),
  -- Null once it's deleted: then there is no button.
  ADD COLUMN link_category_id   bigint REFERENCES category ON DELETE SET NULL,
  ADD COLUMN link_collection_id bigint REFERENCES collection ON DELETE SET NULL,
  ADD COLUMN link_product_id    bigint REFERENCES product ON DELETE SET NULL;

-- +goose Down
DELETE FROM website_block WHERE type IN ('picture', 'text');
ALTER TABLE website_block DROP COLUMN image_id, DROP COLUMN side, DROP COLUMN body, DROP COLUMN button, DROP COLUMN link,
  DROP COLUMN link_category_id, DROP COLUMN link_collection_id, DROP COLUMN link_product_id,
  DROP CONSTRAINT website_block_type_check,
  ADD CONSTRAINT website_block_type_check CHECK (type IN ('banner', 'collection', 'categories', 'products', 'promises'));
