-- Pages of the shop's own, such as one about itself or for a sale. They are made of the same blocks as the home page.

-- +goose Up
CREATE TABLE website_page (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title           text NOT NULL,
  handle          text NOT NULL UNIQUE,          -- its address on the website: /trang/{handle}
  description     text NOT NULL DEFAULT '',      -- for search engines, and where people share it
  show_title      boolean NOT NULL DEFAULT true, -- above its blocks
  in_footer       boolean NOT NULL DEFAULT false,
  visible         boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  -- As in website_setting. Null published_at: customers have never seen it.
  draft           jsonb,
  draft_at        timestamptz,
  draft_by        text NOT NULL DEFAULT '',
  draft_image_ids uuid[] NOT NULL DEFAULT '{}',
  published_at    timestamptz,
  published_by    text NOT NULL DEFAULT ''
);

-- Where a page was before. It leads to where the page is now.
CREATE TABLE website_page_address (
  handle  text PRIMARY KEY,
  page_id bigint NOT NULL REFERENCES website_page ON DELETE CASCADE
);
CREATE INDEX ON website_page_address (page_id);

ALTER TABLE website_block
  ADD COLUMN page_id bigint REFERENCES website_page ON DELETE CASCADE,      -- the page that it's on, null: the home page
  ADD COLUMN link_page_id bigint REFERENCES website_page ON DELETE SET NULL,
  DROP CONSTRAINT website_block_link_check,
  ADD CONSTRAINT website_block_link_check CHECK (link IN ('none', 'all', 'newest', 'category', 'collection', 'product', 'page'));
CREATE INDEX ON website_block (page_id);

ALTER TABLE website_banner
  ADD COLUMN page_id bigint REFERENCES website_page ON DELETE SET NULL,     -- the page that it leads to
  DROP CONSTRAINT website_banner_link_check,
  ADD CONSTRAINT website_banner_link_check CHECK (link IN ('none', 'all', 'newest', 'category', 'collection', 'product', 'page'));

ALTER TABLE website_version ADD COLUMN page_id bigint REFERENCES website_page ON DELETE CASCADE; -- null: the home page and the look
CREATE INDEX ON website_version (page_id);

-- +goose Down
DELETE FROM website_version WHERE page_id IS NOT NULL;
DELETE FROM website_block WHERE page_id IS NOT NULL;
UPDATE website_block SET link = 'none' WHERE link = 'page';
UPDATE website_banner SET link = 'none' WHERE link = 'page';
ALTER TABLE website_version DROP COLUMN page_id;
ALTER TABLE website_banner DROP COLUMN page_id,
  DROP CONSTRAINT website_banner_link_check,
  ADD CONSTRAINT website_banner_link_check CHECK (link IN ('none', 'all', 'newest', 'category', 'collection', 'product'));
ALTER TABLE website_block DROP COLUMN page_id, DROP COLUMN link_page_id,
  DROP CONSTRAINT website_block_link_check,
  ADD CONSTRAINT website_block_link_check CHECK (link IN ('none', 'all', 'newest', 'category', 'collection', 'product'));
DROP TABLE website_page_address;
DROP TABLE website_page;
