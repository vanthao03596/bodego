-- +goose Up
-- Which record an entry is about. The name is kept as it was, for when it's gone.
ALTER TABLE activity
  ADD COLUMN subject_id bigint,
  ADD COLUMN title text NOT NULL DEFAULT '';
-- For the filter on what was changed; the newest are read by id.
CREATE INDEX activity_subject_idx ON activity (subject, id);

-- +goose Down
DROP INDEX activity_subject_idx;
ALTER TABLE activity DROP COLUMN subject_id, DROP COLUMN title;
