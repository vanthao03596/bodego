-- +goose Up
-- A variant can have several of its product's pictures, such as the front and the back of one color.
-- The first one stands for it wherever there is room for one.
ALTER TABLE product_variant ADD COLUMN image_ids uuid[] NOT NULL DEFAULT '{}';
UPDATE product_variant SET image_ids = ARRAY[image_id] WHERE image_id IS NOT NULL;
ALTER TABLE product_variant DROP COLUMN image_id;
ALTER TABLE product_variant ADD COLUMN image_id uuid GENERATED ALWAYS AS (image_ids[1]) STORED,
  ADD CONSTRAINT product_variant_image_fkey FOREIGN KEY (product_id, image_id)
  REFERENCES product_image (product_id, image_id) DEFERRABLE INITIALLY DEFERRED;

-- +goose Down
ALTER TABLE product_variant ALTER COLUMN image_id DROP EXPRESSION;
ALTER TABLE product_variant DROP COLUMN image_ids;
