-- The website found its sales channel by its name, so a new name for the channel in the panel took the whole website down.
-- Now the channel itself says so, and every shop has it from the start.

-- +goose Up
ALTER TABLE channel ADD COLUMN website boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX channel_website_idx ON channel (website) WHERE website;
UPDATE channel SET website = true WHERE name = 'Website';
INSERT INTO channel (name, website) SELECT 'Website', true WHERE NOT EXISTS (SELECT 1 FROM channel WHERE website);

-- +goose Down
ALTER TABLE channel DROP COLUMN website;
