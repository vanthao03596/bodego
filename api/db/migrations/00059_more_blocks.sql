-- Questions with their answers, a video, what customers say and the time until a sale ends, as blocks of the website.

-- +goose Up
ALTER TABLE website_block DROP CONSTRAINT website_block_type_check,
  ADD CONSTRAINT website_block_type_check CHECK (type IN ('banner', 'collection', 'categories', 'products', 'promises', 'picture', 'text', 'article', 'questions', 'video', 'reviews', 'countdown')),
  ADD COLUMN video text NOT NULL DEFAULT '', -- where people watch it, on YouTube, Vimeo or TikTok
  ADD COLUMN ends_at timestamptz;            -- of a countdown: customers don't see it afterwards

-- The questions of a block, or the reviews.
CREATE TABLE website_item (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  block_id bigint NOT NULL REFERENCES website_block ON DELETE CASCADE,
  position smallint NOT NULL,
  title    text NOT NULL,                                               -- the question, or the customer's name
  body     text NOT NULL,                                               -- the answer, or what the customer says
  -- The rest is only for reviews.
  detail   text NOT NULL DEFAULT '',                                    -- such as what they bought
  rating   smallint NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 5),  -- 0: without stars
  image_id uuid REFERENCES image
);
CREATE INDEX ON website_item (block_id);
CREATE INDEX ON website_item (image_id);

-- +goose Down
DROP TABLE website_item;
DELETE FROM website_block WHERE type IN ('questions', 'video', 'reviews', 'countdown');
ALTER TABLE website_block DROP COLUMN video, DROP COLUMN ends_at,
  DROP CONSTRAINT website_block_type_check,
  ADD CONSTRAINT website_block_type_check CHECK (type IN ('banner', 'collection', 'categories', 'products', 'promises', 'picture', 'text', 'article'));
