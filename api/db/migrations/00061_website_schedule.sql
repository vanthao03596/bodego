-- Customers see another version of the home page, or of a page, at a time that staff chose, such as during a sale.

-- +goose Up
CREATE TABLE website_schedule (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  page_id   bigint REFERENCES website_page ON DELETE CASCADE, -- null: the home page and the look
  -- What customers see next, as in website_version: at starts_at, and once it's running what they go back to at ends_at.
  look      jsonb,
  image_ids uuid[] NOT NULL DEFAULT '{}',                     -- for the media library
  starts_at timestamptz NOT NULL,
  ends_at   timestamptz,                                      -- null: it stays
  running   boolean NOT NULL DEFAULT false,
  saved_at  timestamptz NOT NULL DEFAULT now(),
  staff_id  bigint REFERENCES users ON DELETE SET NULL,
  saved_by  text NOT NULL,                                    -- a name, as in the log
  CONSTRAINT website_schedule_page_key UNIQUE NULLS NOT DISTINCT (page_id),
  CHECK (ends_at > starts_at),
  -- Without anything to go back to, a page is hidden again.
  CHECK (NOT running OR ends_at IS NOT NULL),
  CHECK (look IS NOT NULL OR (running AND page_id IS NOT NULL))
);

-- +goose Down
DROP TABLE website_schedule;
