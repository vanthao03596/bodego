-- +goose Up
-- Whether customers can narrow a list of products down by it. Only for what is chosen or yes and
-- no: with a text or a number it has no effect.
ALTER TABLE spec ADD filter boolean NOT NULL DEFAULT false;
UPDATE spec SET filter = type IN ('choice', 'choices', 'boolean') AND name NOT IN ('Xuất xứ', 'Đơn vị chịu trách nhiệm');

-- +goose Down
ALTER TABLE spec DROP filter;
