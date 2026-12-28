-- How long customers have to return something, and whether they can ask for it on the website.
-- Staff can always make a return, also later than this.

-- +goose Up
CREATE TABLE return_setting (
  id      bigint PRIMARY KEY DEFAULT 1 CHECK (id = 1), -- there's only one
  days    integer NOT NULL DEFAULT 0 CHECK (days BETWEEN 0 AND 365), -- 0: the shop promises nothing
  online  boolean NOT NULL DEFAULT true
);
INSERT INTO return_setting DEFAULT VALUES;

-- When the time to return a parcel is over: at the end of the last day, in the shop's time zone.
-- Null when the shop promises nothing.
-- +goose StatementBegin
CREATE FUNCTION return_until(p_delivered_at timestamptz) RETURNS timestamptz LANGUAGE sql STABLE AS $$
  SELECT (date_trunc('day', p_delivered_at AT TIME ZONE z.timezone) + make_interval(days => s.days + 1)) AT TIME ZONE z.timezone
  FROM return_setting s, regional_setting z WHERE s.days > 0
$$;
-- +goose StatementEnd

-- The customer asked for it on the website, so they can read there what became of it.
ALTER TABLE order_return ADD COLUMN online boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE order_return DROP COLUMN online;
DROP FUNCTION return_until;
DROP TABLE return_setting;
