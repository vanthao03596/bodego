-- Tax rates that whole hundredths of a percent can't tell, such as 8.875% in New York City or 9.975% in Quebec.
-- 1000 is still 10%, and 887.5 is 8.875%. The views and functions stay as they were, but for the type of a rate.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.retype(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_code text := pg_get_functiondef(p_function);
BEGIN
  IF position(p_from IN v_code) = 0 THEN RAISE EXCEPTION '% has no %', p_function, p_from; END IF;
  EXECUTE 'DROP FUNCTION ' || p_function::regprocedure;
  EXECUTE replace(v_code, p_from, p_to);
END $$;
-- +goose StatementEnd
SELECT pg_temp.retype('tax_rate', 'RETURNS integer', 'RETURNS numeric');
SELECT pg_temp.retype('add_order_item', 'p_tax_rate_bps integer', 'p_tax_rate_bps numeric');
SELECT pg_temp.retype('place_order', 'tax_rate_bps int,', 'tax_rate_bps numeric,');
SELECT pg_temp.retype('write_exchange', 'v_rate     integer;', 'v_rate     numeric;');

-- A column can't change its type while a view reads it.
CREATE TEMP TABLE view_code ON COMMIT DROP AS
  SELECT name, at, pg_get_viewdef(name::regclass) AS code
  FROM unnest(ARRAY['order_line_sales', 'order_profit', 'purchase_order_line_cost', 'purchase_order_total']) WITH ORDINALITY v(name, at);
DROP VIEW order_profit, order_line_sales, purchase_order_total, purchase_order_line_cost;
ALTER TABLE tax_setting ALTER COLUMN rate_bps TYPE numeric(7,2);
ALTER TABLE tax_category_rate ALTER COLUMN rate_bps TYPE numeric(7,2);
ALTER TABLE tax_line ALTER COLUMN rate_bps TYPE numeric(7,2);
ALTER TABLE exchange_line ALTER COLUMN tax_rate_bps TYPE numeric(7,2);
ALTER TABLE purchase_order_line ALTER COLUMN tax_rate_bps TYPE numeric(7,2);
ALTER TABLE supplier_item ALTER COLUMN tax_rate_bps TYPE numeric(7,2);
-- +goose StatementBegin
DO $$
DECLARE v record;
BEGIN
  FOR v IN SELECT * FROM view_code ORDER BY at LOOP
    EXECUTE format('CREATE VIEW %I AS %s', v.name, v.code);
  END LOOP;
END $$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.retype(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_code text := pg_get_functiondef(p_function);
BEGIN
  IF position(p_from IN v_code) = 0 THEN RAISE EXCEPTION '% has no %', p_function, p_from; END IF;
  EXECUTE 'DROP FUNCTION ' || p_function::regprocedure;
  EXECUTE replace(v_code, p_from, p_to);
END $$;
-- +goose StatementEnd
SELECT pg_temp.retype('tax_rate', 'RETURNS numeric', 'RETURNS integer');
SELECT pg_temp.retype('add_order_item', 'p_tax_rate_bps numeric', 'p_tax_rate_bps integer');
SELECT pg_temp.retype('place_order', 'tax_rate_bps numeric,', 'tax_rate_bps int,');
SELECT pg_temp.retype('write_exchange', 'v_rate     numeric;', 'v_rate     integer;');

-- A column can't change its type while a view reads it.
CREATE TEMP TABLE view_code ON COMMIT DROP AS
  SELECT name, at, pg_get_viewdef(name::regclass) AS code
  FROM unnest(ARRAY['order_line_sales', 'order_profit', 'purchase_order_line_cost', 'purchase_order_total']) WITH ORDINALITY v(name, at);
DROP VIEW order_profit, order_line_sales, purchase_order_total, purchase_order_line_cost;
ALTER TABLE tax_setting ALTER COLUMN rate_bps TYPE integer USING round(rate_bps);
ALTER TABLE tax_category_rate ALTER COLUMN rate_bps TYPE integer USING round(rate_bps);
ALTER TABLE tax_line ALTER COLUMN rate_bps TYPE integer USING round(rate_bps);
ALTER TABLE exchange_line ALTER COLUMN tax_rate_bps TYPE integer USING round(tax_rate_bps);
ALTER TABLE purchase_order_line ALTER COLUMN tax_rate_bps TYPE integer USING round(tax_rate_bps);
ALTER TABLE supplier_item ALTER COLUMN tax_rate_bps TYPE integer USING round(tax_rate_bps);
-- +goose StatementBegin
DO $$
DECLARE v record;
BEGIN
  FOR v IN SELECT * FROM view_code ORDER BY at LOOP
    EXECUTE format('CREATE VIEW %I AS %s', v.name, v.code);
  END LOOP;
END $$;
-- +goose StatementEnd
