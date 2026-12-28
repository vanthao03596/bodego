-- +goose Up
-- The part of the country that an address is in: its state or, where addresses have none, its city (in Vietnam
-- the province). Shipping zones and reports go by it.
CREATE FUNCTION address_place(p_address jsonb) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(nullif(p_address->>'state', ''), p_address->>'city')
$$;

-- As in 00009, but by address_place.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION shipping_options(p_cart_id uuid, p_merchandise bigint)
RETURNS TABLE (method_id bigint, name text, price bigint, min_days smallint, max_days smallint)
LANGUAGE sql STABLE AS $$
  WITH c AS (
    SELECT shipping_address->>'country' AS country, address_place(shipping_address) AS city,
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
DROP FUNCTION address_place(jsonb);
