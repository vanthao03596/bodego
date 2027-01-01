-- Four small mistakes of the functions, each at its line below. The rest of them stays as it was.

-- +goose Up
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_code text := pg_get_functiondef(p_function);
BEGIN
  IF position(p_from IN v_code) = 0 THEN RAISE EXCEPTION '% has no %', p_function, p_from; END IF;
  EXECUTE replace(v_code, p_from, p_to);
END $$;
-- +goose StatementEnd

-- Whoever typed the phone number of a customer without an address at the checkout gave them theirs. Only a new customer
-- gets it now, one that staff chose, or one of an order that staff entered.
SELECT pg_temp.change('place_order', 'v_customer_id bigint;', 'v_customer_id bigint; v_new boolean := false;');
SELECT pg_temp.change('place_order', 'IF v_customer_id IS NULL THEN', 'IF v_customer_id IS NULL THEN v_new := true;');
SELECT pg_temp.change('place_order', 'IF c.shipping_address IS NOT NULL THEN', 'IF c.shipping_address IS NOT NULL AND (v_new OR c.draft OR c.customer_id IS NOT NULL) THEN');

-- A line that was free had no tax rate, so nor had the dearer product that it was exchanged for.
SELECT pg_temp.change('place_order', 'q.tax_rate_bps, q.tax,', 'q.tax_rate_bps, q.tax, v.taxable,');
SELECT pg_temp.change('place_order', 'IF r.tax > 0 THEN', 'IF r.taxable AND r.tax_rate_bps > 0 THEN');
SELECT pg_temp.change('send_exchange', 'IF r.tax > 0 THEN', 'IF r.tax_rate_bps > 0 THEN');
SELECT pg_temp.change('add_order_item', 'IF v_tax > 0 THEN', 'IF v.taxable AND p_tax_rate_bps > 0 THEN');

-- Two first counts of a product at the same moment found no row to wait for, and were added together.
SELECT pg_temp.change('count_stock', 'SELECT on_hand INTO v_on_hand',
  'INSERT INTO stock_level (location_id, inventory_item_id) SELECT p_location_id, id FROM inventory_item WHERE id = p_inventory_item_id AND tracked ON CONFLICT DO NOTHING; SELECT on_hand INTO v_on_hand');

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE replace(pg_get_functiondef(p_function), p_from, p_to);
END $$;
-- +goose StatementEnd
SELECT pg_temp.change('count_stock',
  'INSERT INTO stock_level (location_id, inventory_item_id) SELECT p_location_id, id FROM inventory_item WHERE id = p_inventory_item_id AND tracked ON CONFLICT DO NOTHING; SELECT on_hand INTO v_on_hand',
  'SELECT on_hand INTO v_on_hand');
SELECT pg_temp.change('add_order_item', 'IF v.taxable AND p_tax_rate_bps > 0 THEN', 'IF v_tax > 0 THEN');
SELECT pg_temp.change('send_exchange', 'IF r.tax_rate_bps > 0 THEN', 'IF r.tax > 0 THEN');
SELECT pg_temp.change('place_order', 'IF r.taxable AND r.tax_rate_bps > 0 THEN', 'IF r.tax > 0 THEN');
SELECT pg_temp.change('place_order', 'q.tax_rate_bps, q.tax, v.taxable,', 'q.tax_rate_bps, q.tax,');
SELECT pg_temp.change('place_order', 'IF c.shipping_address IS NOT NULL AND (v_new OR c.draft OR c.customer_id IS NOT NULL) THEN', 'IF c.shipping_address IS NOT NULL THEN');
SELECT pg_temp.change('place_order', 'IF v_customer_id IS NULL THEN v_new := true;', 'IF v_customer_id IS NULL THEN');
SELECT pg_temp.change('place_order', 'v_customer_id bigint; v_new boolean := false;', 'v_customer_id bigint;');
