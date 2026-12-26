-- +goose Up
-- A city as people write it: "TP.HCM", "Thành phố Hồ Chí Minh" and "ho chi minh" are the same place.
-- The admin panel knows the same names: src/features/customers/vietnam.ts.
-- +goose StatementBegin
CREATE FUNCTION city_key(p_city text) RETURNS text LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT CASE k
    WHEN 'hcm' THEN 'ho chi minh' WHEN 'tphcm' THEN 'ho chi minh' WHEN 'hcmc' THEN 'ho chi minh'
    WHEN 'ho chi minh city' THEN 'ho chi minh' WHEN 'sai gon' THEN 'ho chi minh'
    WHEN 'saigon' THEN 'ho chi minh' WHEN 'sg' THEN 'ho chi minh'
    WHEN 'hn' THEN 'ha noi' WHEN 'hanoi' THEN 'ha noi'
    WHEN 'thua thien hue' THEN 'hue'
    ELSE k END
  FROM (SELECT regexp_replace(trim(regexp_replace(search_text(p_city), '[^[:alnum:]]+', ' ', 'g')),
                              '^(tinh|thanh pho|tp) ', '') AS k) t
$$;

-- As in 00002, but finds the region of a city however it's written. The exact name goes first.
CREATE OR REPLACE FUNCTION shipping_options(p_cart_id uuid, p_merchandise bigint)
RETURNS TABLE (method_id bigint, name text, price bigint, min_days smallint, max_days smallint)
LANGUAGE sql STABLE AS $$
  WITH c AS (
    SELECT shipping_address->>'country' AS country, shipping_address->>'city' AS city,
           (SELECT sum(i.weight_g::bigint * l.quantity)
            FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
            WHERE l.cart_id = p_cart_id AND i.requires_shipping) AS weight_g   -- NULL: nothing to deliver
    FROM cart WHERE id = p_cart_id
  ), z AS (
    SELECT r.zone_id FROM shipping_zone_region r, c
    WHERE r.country IN (c.country, '*') AND (r.city IN (c.city, '*') OR city_key(r.city) = city_key(c.city))
      AND c.country IS NOT NULL
    ORDER BY r.country = '*', r.city = '*', r.city IS DISTINCT FROM c.city, r.zone_id LIMIT 1
  )
  SELECT m.id, m.name, CASE WHEN p_merchandise >= m.free_from THEN 0 ELSE t.price END, m.min_days, m.max_days
  FROM c CROSS JOIN z
  JOIN shipping_method m ON m.zone_id = z.zone_id AND m.active
  CROSS JOIN LATERAL (
    SELECT r.price FROM shipping_rate r
    WHERE r.method_id = m.id
      AND r.from_value <= CASE m.rate_basis WHEN 'weight' THEN c.weight_g WHEN 'subtotal' THEN p_merchandise ELSE 0 END
    ORDER BY r.from_value DESC LIMIT 1) t
  WHERE c.weight_g IS NOT NULL AND t.price IS NOT NULL
  ORDER BY 3, 1;
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION shipping_options(p_cart_id uuid, p_merchandise bigint)
RETURNS TABLE (method_id bigint, name text, price bigint, min_days smallint, max_days smallint)
LANGUAGE sql STABLE AS $$
  WITH c AS (
    SELECT shipping_address->>'country' AS country, shipping_address->>'city' AS city,
           (SELECT sum(i.weight_g::bigint * l.quantity)
            FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
            WHERE l.cart_id = p_cart_id AND i.requires_shipping) AS weight_g
    FROM cart WHERE id = p_cart_id
  ), z AS (
    SELECT r.zone_id FROM shipping_zone_region r, c
    WHERE r.country IN (c.country, '*') AND r.city IN (c.city, '*') AND c.country IS NOT NULL
    ORDER BY r.country = '*', r.city = '*' LIMIT 1
  )
  SELECT m.id, m.name, CASE WHEN p_merchandise >= m.free_from THEN 0 ELSE t.price END, m.min_days, m.max_days
  FROM c CROSS JOIN z
  JOIN shipping_method m ON m.zone_id = z.zone_id AND m.active
  CROSS JOIN LATERAL (
    SELECT r.price FROM shipping_rate r
    WHERE r.method_id = m.id
      AND r.from_value <= CASE m.rate_basis WHEN 'weight' THEN c.weight_g WHEN 'subtotal' THEN p_merchandise ELSE 0 END
    ORDER BY r.from_value DESC LIMIT 1) t
  WHERE c.weight_g IS NOT NULL AND t.price IS NOT NULL
  ORDER BY 3, 1;
$$;
DROP FUNCTION city_key(text);
-- +goose StatementEnd
