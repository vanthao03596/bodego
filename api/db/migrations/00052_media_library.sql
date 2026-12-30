-- The media library: images have a name and can be in a folder, and stay when nothing shows them. Their files are in this
-- database, in a folder of the server or in S3, whichever the server's settings say.

-- +goose Up
-- Folders are only here. Moving an image never moves its file.
CREATE TABLE image_folder (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_id bigint REFERENCES image_folder,       -- null: at the top
  name      text NOT NULL CHECK (name <> '')
);
CREATE UNIQUE INDEX image_folder_name_key ON image_folder (parent_id, lower(name)) NULLS NOT DISTINCT;

ALTER TABLE image
  ADD COLUMN name       text NOT NULL DEFAULT '',
  ADD COLUMN folder_id  bigint REFERENCES image_folder,  -- null: in none
  ADD COLUMN created_by bigint REFERENCES users ON DELETE SET NULL,
  ADD COLUMN size       integer NOT NULL DEFAULT 0,      -- in bytes
  -- SHA-256, to notice the same image again: of the file, and of the one it was made from. Browsers make another file from
  -- the same photo.
  ADD COLUMN hash        bytea,
  ADD COLUMN source_hash bytea,
  ADD COLUMN store      text NOT NULL DEFAULT 'database' CHECK (store IN ('database', 'local', 's3')),
  -- All of the image, not much larger than the library shows it. Null: not made yet. False: the image itself is used,
  -- because it is small already or can't be made smaller.
  ADD COLUMN has_preview boolean,
  ADD COLUMN preview    bytea,                           -- null too when the file is elsewhere: there it's beside it
  ALTER COLUMN data DROP NOT NULL,
  ADD CONSTRAINT image_data_check CHECK ((store = 'database') = (data IS NOT NULL));
ALTER TABLE image ALTER COLUMN preview SET STORAGE EXTERNAL;  -- Compressed already, like the image.

-- The job that makes the previews fills in the rest about the images from before this.
UPDATE image i SET size = octet_length(data), name = coalesce(
  (SELECT p.title FROM product_image m JOIN product p ON p.id = m.product_id WHERE m.image_id = i.id ORDER BY p.id LIMIT 1),
  (SELECT b.title FROM website_banner b WHERE i.id IN (b.image_id, b.phone_image_id) ORDER BY b.id LIMIT 1),
  (SELECT 'Logo' FROM website_setting s WHERE s.logo_image_id = i.id), '');

CREATE INDEX image_created_idx ON image (created_at, id);
CREATE INDEX image_folder_idx ON image (folder_id);
CREATE INDEX image_hash_idx ON image (hash);
CREATE INDEX image_source_idx ON image (source_hash);
CREATE INDEX image_unfinished_idx ON image (created_at) WHERE has_preview IS NULL;
CREATE INDEX image_store_idx ON image (store, created_at);

-- An image that takes the place of another has an ID of its own, because browsers keep what is at an address for a year.
-- The address of the old one leads to it.
CREATE TABLE image_link (
  old_id   uuid PRIMARY KEY,
  image_id uuid NOT NULL REFERENCES image ON DELETE CASCADE
);
CREATE INDEX ON image_link (image_id);

-- +goose Down
ALTER TABLE image ALTER COLUMN data SET NOT NULL;  -- Fails while files are elsewhere: move them back first.
DROP TABLE image_link;
ALTER TABLE image DROP COLUMN name, DROP COLUMN folder_id, DROP COLUMN created_by, DROP COLUMN size, DROP COLUMN hash, DROP COLUMN source_hash, DROP COLUMN store,
  DROP COLUMN has_preview, DROP COLUMN preview;
DROP TABLE image_folder;
