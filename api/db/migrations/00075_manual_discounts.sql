-- Staff can take money off an order that they enter, without making a code for it: an amount or a percentage, off one line
-- or off the whole order, with a reason.

-- +goose Up
-- Only on drafts. An amount off a line is for each unit of it. The reason is for staff, customers don't read it.
-- discount_staff_id is who gave it, which can be someone else than who enters or places the order. No foreign key, as in
-- orders.staff_id: it stays when the account is deleted.
ALTER TABLE cart
  ADD COLUMN discount_type text, ADD COLUMN discount_value bigint, ADD COLUMN discount_reason text, ADD COLUMN discount_staff_id bigint,
  ADD CONSTRAINT cart_discount_check CHECK (
    num_nonnulls(discount_type, discount_value, discount_staff_id) IN (0, 3) AND (discount_value IS NOT NULL OR discount_reason IS NULL)
    AND discount_value > 0 AND (discount_type = 'fixed' OR discount_type = 'percentage' AND discount_value <= 10000)),
  ADD CONSTRAINT cart_discount_needs_draft CHECK (draft OR discount_value IS NULL);
ALTER TABLE cart_line
  ADD COLUMN discount_type text, ADD COLUMN discount_value bigint, ADD COLUMN discount_reason text, ADD COLUMN discount_staff_id bigint,
  ADD CONSTRAINT cart_line_discount_check CHECK (
    num_nonnulls(discount_type, discount_value, discount_staff_id) IN (0, 3) AND (discount_value IS NOT NULL OR discount_reason IS NULL)
    AND discount_value > 0 AND (discount_type = 'fixed' OR discount_type = 'percentage' AND discount_value <= 10000));
-- The same product can be there twice: one with a scratch for less, and one at the normal price.
ALTER TABLE cart_line ALTER COLUMN properties_hash SET EXPRESSION AS
  (md5(properties::text || coalesce(discount_type || ' ' || discount_value::text || ' ' || coalesce(discount_reason, ''), '')));

-- On the order it's a discount like any other. staff_id tells it from the shop's discounts, and the title is the reason,
-- empty if they gave none.
ALTER TABLE discount_application ADD COLUMN staff_id bigint, ADD COLUMN staff_name text;

-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.change(p_function regproc, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_code text := pg_get_functiondef(p_function);
BEGIN
  IF position(p_from IN v_code) = 0 THEN RAISE EXCEPTION '% has no %', p_function, p_from; END IF;
  EXECUTE replace(v_code, p_from, p_to);
END $$;
-- +goose StatementEnd
SELECT pg_temp.change('place_order', 'ORDER BY q.discount_id', 'WHERE q.discount_id IS NOT NULL ORDER BY q.discount_id');
-- +goose StatementBegin
SELECT pg_temp.change('place_order', '  -- Mã giảm tiền hàng không được trừ vào phí ship, và ngược lại', $new$  -- Khoản nhân viên bớt: mức, lý do và người bớt đọc từ giỏ. Báo giá chỉ nói nó được chia xuống các dòng thế nào.
  INSERT INTO discount_application (order_id, index, title, value_type, value, allocation, staff_id, staff_name)
  SELECT v_order_id, q.ord - 1, coalesce(x.discount_reason, ''), x.discount_type, x.discount_value, q.allocation,
         x.discount_staff_id, (SELECT name FROM users WHERE id = x.discount_staff_id)
  FROM ROWS FROM (jsonb_to_recordset(p_quote->'discounts') AS (discount_id bigint, allocation text, cart_line_id bigint, value_type text, value bigint))
       WITH ORDINALITY AS q(discount_id, allocation, cart_line_id, value_type, value, ord)
  JOIN (SELECT NULL::bigint AS line_id, c.discount_type, c.discount_value, c.discount_reason, c.discount_staff_id
        UNION ALL SELECT id, discount_type, discount_value, discount_reason, discount_staff_id FROM cart_line WHERE cart_id = c.id) x
    ON x.line_id IS NOT DISTINCT FROM q.cart_line_id AND x.discount_type = q.value_type AND x.discount_value = q.value
  WHERE q.discount_id IS NULL;
  IF (SELECT count(*) FROM discount_application WHERE order_id = v_order_id) <> jsonb_array_length(p_quote->'discounts') THEN
    RAISE EXCEPTION 'CART_CHANGED';
  END IF;

  -- Mã giảm tiền hàng không được trừ vào phí ship, và ngược lại$new$);
-- +goose StatementEnd
-- Each line with its own discount would otherwise be a row for every other line too.
SELECT pg_temp.change('place_order', 'a.target = ''line_item'';', 'a.target = ''line_item'' AND (r.allocations->>a.index::int)::bigint > 0;');

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION pg_temp.change_part(p_function regproc, p_from text, p_until text, p_to text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  v_code text := pg_get_functiondef(p_function);
  v_rest text := substr(v_code, strpos(v_code, p_from));
BEGIN
  IF strpos(v_code, p_from) = 0 OR strpos(v_rest, p_until) = 0 THEN RAISE EXCEPTION '% has no part from % to %', p_function, p_from, p_until; END IF;
  EXECUTE left(v_code, strpos(v_code, p_from) - 1) || p_to || substr(v_rest, strpos(v_rest, p_until));
END $$;
-- +goose StatementEnd
SELECT pg_temp.change_part('place_order', ' AND (r.allocations->>a.index::int)::bigint > 0;', ';', '');
SELECT pg_temp.change_part('place_order', '  -- Khoản nhân viên bớt', '  -- Mã giảm tiền hàng không được trừ vào phí ship, và ngược lại', '');
SELECT pg_temp.change_part('place_order', 'WHERE q.discount_id IS NOT NULL ORDER BY', 'ORDER BY q.discount_id', '');
ALTER TABLE discount_application DROP COLUMN staff_id, DROP COLUMN staff_name;
-- Lines that only differed in their discount are one again.
UPDATE cart_line l SET quantity = s.quantity
FROM (SELECT min(id) AS id, sum(quantity) AS quantity FROM cart_line GROUP BY cart_id, variant_id, properties HAVING count(*) > 1) s WHERE l.id = s.id;
DELETE FROM cart_line l USING cart_line f WHERE f.cart_id = l.cart_id AND f.variant_id = l.variant_id AND f.properties = l.properties AND f.id < l.id;
ALTER TABLE cart_line ALTER COLUMN properties_hash SET EXPRESSION AS (md5(properties::text));
ALTER TABLE cart_line DROP COLUMN discount_type, DROP COLUMN discount_value, DROP COLUMN discount_reason, DROP COLUMN discount_staff_id;
ALTER TABLE cart DROP CONSTRAINT cart_discount_needs_draft,
  DROP COLUMN discount_type, DROP COLUMN discount_value, DROP COLUMN discount_reason, DROP COLUMN discount_staff_id;
UPDATE staff_role SET permissions = array_remove(permissions, 'orders.discount');
