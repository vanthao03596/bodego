-- Staff can work on the website without customers seeing it, and go back to what they saw before.

-- +goose Up
-- Kept as the API answers it, because only the panel reads it. See internal/design.
ALTER TABLE website_setting
  ADD COLUMN draft           jsonb,                         -- null: staff go on from what customers see
  ADD COLUMN draft_at        timestamptz,
  ADD COLUMN draft_by        text NOT NULL DEFAULT '',      -- a name, as in the log
  ADD COLUMN draft_image_ids uuid[] NOT NULL DEFAULT '{}',  -- for the media library
  ADD COLUMN published_at    timestamptz,                   -- null: nobody has changed anything yet
  ADD COLUMN published_by    text NOT NULL DEFAULT '';
UPDATE website_setting SET published_at = a.created_at, published_by = a.actor
  FROM (SELECT created_at, actor FROM activity WHERE subject = 'website-settings' ORDER BY id DESC LIMIT 1) a;

-- What customers saw before. An image in one of these can be deleted.
CREATE TABLE website_version (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  look         jsonb NOT NULL,
  published_at timestamptz,
  published_by text NOT NULL
);

-- +goose Down
DROP TABLE website_version;
ALTER TABLE website_setting DROP COLUMN draft, DROP COLUMN draft_at, DROP COLUMN draft_by, DROP COLUMN draft_image_ids,
  DROP COLUMN published_at, DROP COLUMN published_by;
