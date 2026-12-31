-- Copies of each image for every size of screen, instead of the one that the library had (preview). A phone used to load
-- the image itself, which is made for large screens.

-- +goose Up
ALTER TABLE image
  -- How many pixels wide the copies are, smallest first. Null: not made yet. Empty: the image itself is used, because it is
  -- small already or can't be read.
  ADD COLUMN widths smallint[],
  DROP COLUMN has_preview,
  DROP COLUMN preview;

-- The files of the copies, while those of the images are in this database. Elsewhere they are beside the image.
CREATE TABLE image_copy (
  image_id uuid     NOT NULL REFERENCES image ON DELETE CASCADE,
  width    smallint NOT NULL,
  data     bytea    NOT NULL,
  PRIMARY KEY (image_id, width)
);
ALTER TABLE image_copy ALTER COLUMN data SET STORAGE EXTERNAL;  -- Compressed already, like the image.

-- The job that makes the copies finds its work here.
CREATE INDEX image_unfinished_idx ON image (created_at) WHERE widths IS NULL;

-- +goose Down
DROP TABLE image_copy;
ALTER TABLE image DROP COLUMN widths, ADD COLUMN has_preview boolean, ADD COLUMN preview bytea;
ALTER TABLE image ALTER COLUMN preview SET STORAGE EXTERNAL;
CREATE INDEX image_unfinished_idx ON image (created_at) WHERE has_preview IS NULL;
