-- The language that someone reads the panel in. Without one it's the shop's.

-- +goose Up
ALTER TABLE users ADD COLUMN language text; -- ISO 639-1, one that the API knows

-- The only words that a function writes on an order. Whoever writes send_exchange again has to keep them in both: the tests check.
-- +goose StatementBegin
DO $$ BEGIN
  EXECUTE replace(pg_get_functiondef('send_exchange'::regproc), '''Giảm khi đổi hàng''',
    '(SELECT CASE language WHEN ''en'' THEN ''Exchange discount'' ELSE ''Giảm khi đổi hàng'' END FROM regional_setting)');
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN
  EXECUTE replace(pg_get_functiondef('send_exchange'::regproc),
    '(SELECT CASE language WHEN ''en'' THEN ''Exchange discount'' ELSE ''Giảm khi đổi hàng'' END FROM regional_setting)', '''Giảm khi đổi hàng''');
END $$;
-- +goose StatementEnd
ALTER TABLE users DROP COLUMN language;
