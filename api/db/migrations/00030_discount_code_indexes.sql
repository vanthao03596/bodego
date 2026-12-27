-- +goose NO TRANSACTION
-- Made one by one, as in 00022. If it stops half-way, run it again: it makes the one that is missing.

-- +goose Up
-- Deleting a code looks for it in every cart that has codes, once for each code.
CREATE INDEX IF NOT EXISTS cart_discount_code_discount_code_id_idx ON cart_discount_code (discount_code_id);
-- The codes of one discount, for each discount in the list, and when it is changed or deleted.
CREATE INDEX IF NOT EXISTS discount_code_discount_id_idx ON discount_code (discount_id);

-- +goose Down
DROP INDEX IF EXISTS discount_code_discount_id_idx;
DROP INDEX IF EXISTS cart_discount_code_discount_code_id_idx;
