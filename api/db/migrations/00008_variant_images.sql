-- +goose Up
-- The picture of a variant is one of its product's. Deferred, because saving a product's
-- images takes them all out and puts them back.
ALTER TABLE product_variant ADD COLUMN image_id uuid,
  ADD CONSTRAINT product_variant_image_fkey FOREIGN KEY (product_id, image_id)
  REFERENCES product_image (product_id, image_id) DEFERRABLE INITIALLY DEFERRED;

-- +goose Down
ALTER TABLE product_variant DROP COLUMN image_id;
