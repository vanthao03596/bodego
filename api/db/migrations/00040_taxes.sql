-- What the shop calls its tax, and categories that are taxed at another rate, such as food and books in Germany.

-- +goose Up
ALTER TABLE tax_setting ADD COLUMN name text NOT NULL DEFAULT 'VAT' CHECK (name <> '');

CREATE TABLE tax_category_rate (
  category_id bigint PRIMARY KEY REFERENCES category ON DELETE CASCADE,
  rate_bps    integer NOT NULL CHECK (rate_bps BETWEEN 0 AND 10000)  -- instead of tax_setting.rate_bps
);

-- What a product is taxed at when it's sold now. A shop without tax has none in its categories either.
-- +goose StatementBegin
CREATE FUNCTION tax_rate(p_product_id bigint) RETURNS integer LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN t.rate_bps = 0 THEN 0 ELSE coalesce(
    (SELECT c.rate_bps FROM product p JOIN tax_category_rate c ON c.category_id = p.category_id WHERE p.id = p_product_id), t.rate_bps) END
  FROM tax_setting t
$$;
-- +goose StatementEnd

-- These stay as they were, but for the name and the rate. Whoever writes them again has to keep both: the tests check.
-- +goose StatementBegin
CREATE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_code text := pg_get_functiondef(p_function);
BEGIN
  IF position(p_from IN v_code) = 0 THEN RAISE EXCEPTION '% has no %', p_function, p_from; END IF;
  EXECUTE replace(v_code, p_from, p_to);
END $$;
-- +goose StatementEnd
SELECT pg_temp.change('place_order', '''VAT''', '(SELECT name FROM tax_setting)');
SELECT pg_temp.change('add_order_item', '''VAT''', '(SELECT name FROM tax_setting)');
SELECT pg_temp.change('send_exchange', '''VAT''', '(SELECT name FROM tax_setting)');
SELECT pg_temp.change('write_exchange', 'v_rate     integer := (SELECT rate_bps FROM tax_setting);', 'v_rate     integer;');
SELECT pg_temp.change('write_exchange', 'v_left := r.quantity;', 'v_left := r.quantity; v_rate := tax_rate(v.product_id);');

-- +goose Down
-- +goose StatementBegin
CREATE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE replace(pg_get_functiondef(p_function), p_from, p_to);
END $$;
-- +goose StatementEnd
SELECT pg_temp.change('place_order', '(SELECT name FROM tax_setting)', '''VAT''');
SELECT pg_temp.change('add_order_item', '(SELECT name FROM tax_setting)', '''VAT''');
SELECT pg_temp.change('send_exchange', '(SELECT name FROM tax_setting)', '''VAT''');
SELECT pg_temp.change('write_exchange', 'v_rate     integer;', 'v_rate     integer := (SELECT rate_bps FROM tax_setting);');
SELECT pg_temp.change('write_exchange', ' v_rate := tax_rate(v.product_id);', '');
DROP FUNCTION tax_rate(bigint);
DROP TABLE tax_category_rate;
ALTER TABLE tax_setting DROP COLUMN name;
