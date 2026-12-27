-- +goose Up
-- A small copy for lists, made when someone first asks for it. NULL: not made yet. Empty: the image itself is used,
-- because it is small already or can't be made smaller.
ALTER TABLE image ADD COLUMN thumb bytea;
ALTER TABLE image ALTER COLUMN thumb SET STORAGE EXTERNAL;  -- Compressed already, like the image.

-- +goose Down
ALTER TABLE image DROP COLUMN thumb;
