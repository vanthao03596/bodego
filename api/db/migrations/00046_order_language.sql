-- The language that customers read the website in, for the emails about their order and the page to pay for it.
-- NULL is the shop's, whichever that is then.

-- +goose Up
ALTER TABLE cart ADD COLUMN language text;    -- ISO 639-1
ALTER TABLE orders ADD COLUMN language text;
ALTER TABLE payment_attempt ADD COLUMN language text;  -- of the gateway's page

-- place_order stays as it was, but for the language. Whoever writes it again has to keep that: the tests check.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_code text := pg_get_functiondef(p_function);
BEGIN
  IF position(p_from IN v_code) = 0 THEN RAISE EXCEPTION '% has no %', p_function, p_from; END IF;
  EXECUTE replace(v_code, p_from, p_to);
END $$;
-- +goose StatementEnd
SELECT pg_temp.change('place_order', 'note, guest, tax_included)', 'note, guest, tax_included, language)');
SELECT pg_temp.change('place_order', 'c.customer_id IS NULL, v_included)', 'c.customer_id IS NULL, v_included, c.language)');

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE replace(pg_get_functiondef(p_function), p_from, p_to);
END $$;
-- +goose StatementEnd
SELECT pg_temp.change('place_order', 'note, guest, tax_included, language)', 'note, guest, tax_included)');
SELECT pg_temp.change('place_order', 'c.customer_id IS NULL, v_included, c.language)', 'c.customer_id IS NULL, v_included)');
ALTER TABLE payment_attempt DROP COLUMN language;
ALTER TABLE orders DROP COLUMN language;
ALTER TABLE cart DROP COLUMN language;
