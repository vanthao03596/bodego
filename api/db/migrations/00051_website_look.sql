-- What the shop's website looks like: its logo, two colors, its fonts, and the banners at the top of the home page.
-- The website mixes every other color from the two. How it does that, and the fonts, are in src/features/website/look.ts.

-- +goose Up
-- In pixels, so that a page can leave room for an image. Null for one from before this, or that can't be read.
ALTER TABLE image ADD COLUMN width integer, ADD COLUMN height integer;

CREATE TABLE website_setting (
  id            bigint PRIMARY KEY DEFAULT 1 CHECK (id = 1), -- there's only one
  logo_image_id uuid REFERENCES image,                       -- null: the shop's name
  brand_color   text NOT NULL DEFAULT '#2b3a63' CHECK (brand_color ~ '^#[0-9a-f]{6}$'),  -- buttons, bars and links
  ground_color  text NOT NULL DEFAULT '#f3f1ec' CHECK (ground_color ~ '^#[0-9a-f]{6}$'), -- behind everything; a light one
  fonts         text NOT NULL DEFAULT 'modern' CHECK (fonts IN ('modern', 'plain', 'classic', 'elegant', 'soft'))
);
INSERT INTO website_setting DEFAULT VALUES;

-- Without a visible one, the home page starts with a collection.
CREATE TABLE website_banner (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  position       smallint NOT NULL,
  visible        boolean NOT NULL DEFAULT true,
  layout         text NOT NULL CHECK (layout IN ('split', 'picture')), -- the texts beside the image, or in it already
  image_id       uuid NOT NULL REFERENCES image,
  phone_image_id uuid REFERENCES image,                                -- null: the same one
  title          text NOT NULL CHECK (title <> ''),                    -- of a picture: what it says, for who can't see it
  body           text NOT NULL DEFAULT '',
  button         text NOT NULL DEFAULT '',                             -- empty: the website has a word for it
  link           text NOT NULL CHECK (link IN ('none', 'all', 'newest', 'category', 'collection', 'product')),
  -- Null once it's deleted: then the banner leads nowhere.
  category_id    bigint REFERENCES category ON DELETE SET NULL,
  collection_id  bigint REFERENCES collection ON DELETE SET NULL,
  product_id     bigint REFERENCES product ON DELETE SET NULL
);
-- For deleting images and what a banner leads to.
CREATE INDEX ON website_banner (image_id);
CREATE INDEX ON website_banner (phone_image_id);

-- Customers read the texts of banners too.
ALTER TABLE word_translation DROP CONSTRAINT word_translation_kind_check,
  ADD CONSTRAINT word_translation_kind_check CHECK (kind IN ('category', 'collection', 'option', 'spec', 'delivery', 'banner'));

-- +goose Down
DELETE FROM word_translation WHERE kind = 'banner';
ALTER TABLE word_translation DROP CONSTRAINT word_translation_kind_check,
  ADD CONSTRAINT word_translation_kind_check CHECK (kind IN ('category', 'collection', 'option', 'spec', 'delivery'));
DROP TABLE website_banner;
DROP TABLE website_setting;
ALTER TABLE image DROP COLUMN width, DROP COLUMN height;
