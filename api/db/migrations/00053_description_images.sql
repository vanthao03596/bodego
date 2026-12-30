-- Images in the descriptions of products, for the media library to know where an image is shown.

-- +goose Up
-- Filled in from the descriptions when they're saved, in the shop's language and in the others.
CREATE TABLE description_image (
  product_id bigint NOT NULL REFERENCES product ON DELETE CASCADE,
  image_id   uuid NOT NULL REFERENCES image,
  PRIMARY KEY (product_id, image_id)
);
CREATE INDEX ON description_image (image_id);

-- +goose Down
DROP TABLE description_image;
