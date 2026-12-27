-- +goose Up
-- It only reads, and queries that call something else can't use more than one processor.
ALTER FUNCTION customer_in_group PARALLEL SAFE;
-- The one place that says what a variant costs. Postgres can work this into a query that asks for many variants at
-- once, which it can't do with variant_price().
-- +goose StatementBegin
CREATE FUNCTION variant_prices(p_quantity bigint, p_currency char(3), p_channel_id bigint, p_customer_id bigint, p_except_order_id bigint DEFAULT NULL)
RETURNS TABLE (variant product_variant, price bigint) LANGUAGE sql STABLE AS $$
  SELECT v, coalesce(o.price, round(v.price * (10000 + coalesce(pl.adjustment_bps, 0)) / 10000.0)::bigint)
  FROM product_variant v
  LEFT JOIN (
    SELECT l.id, l.adjustment_bps
    FROM price_list l JOIN price_list_assignment a ON a.price_list_id = l.id
    WHERE l.currency = p_currency
      AND (a.channel_id IS NULL OR a.channel_id = p_channel_id)
      AND (a.customer_group_id IS NULL OR customer_in_group(p_customer_id, a.customer_group_id, p_except_order_id))
    ORDER BY a.priority, a.id LIMIT 1) pl ON true
  LEFT JOIN price_list_price o ON o.price_list_id = pl.id AND o.variant_id = v.id AND o.min_qty <= p_quantity
    AND NOT EXISTS (SELECT 1 FROM price_list_price x WHERE x.price_list_id = o.price_list_id AND x.variant_id = o.variant_id
                    AND x.min_qty > o.min_qty AND x.min_qty <= p_quantity);
$$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION variant_price(p_variant_id bigint, p_quantity bigint, p_currency char(3), p_channel_id bigint, p_customer_id bigint,
                                         p_except_order_id bigint DEFAULT NULL)
RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT price FROM variant_prices(p_quantity, p_currency, p_channel_id, p_customer_id, p_except_order_id) WHERE (variant).id = p_variant_id;
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION variant_price(p_variant_id bigint, p_quantity bigint, p_currency char(3), p_channel_id bigint, p_customer_id bigint,
                                         p_except_order_id bigint DEFAULT NULL)
RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT coalesce(
           (SELECT o.price FROM price_list_price o
            WHERE o.price_list_id = pl.id AND o.variant_id = v.id AND o.min_qty <= p_quantity
            ORDER BY o.min_qty DESC LIMIT 1),
           round(v.price * (10000 + coalesce(pl.adjustment_bps, 0)) / 10000.0)::bigint)
  FROM product_variant v
  LEFT JOIN LATERAL (
    SELECT l.id, l.adjustment_bps
    FROM price_list l JOIN price_list_assignment a ON a.price_list_id = l.id
    WHERE l.currency = p_currency
      AND (a.channel_id IS NULL OR a.channel_id = p_channel_id)
      AND (a.customer_group_id IS NULL OR customer_in_group(p_customer_id, a.customer_group_id, p_except_order_id))
    ORDER BY a.priority, a.id LIMIT 1) pl ON true
  WHERE v.id = p_variant_id;
$$;
-- +goose StatementEnd
DROP FUNCTION variant_prices;
ALTER FUNCTION customer_in_group PARALLEL UNSAFE;
