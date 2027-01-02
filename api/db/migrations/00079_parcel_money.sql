-- An order that ships in several parcels was paid for as if it were one: each packing slip, email and waybill had the
-- money of the whole order.

-- +goose Up
-- What is in each parcel of an order, and in what still waits to become one (fulfillment_id is NULL), without what came
-- back. worth is what the customer pays for it, and the parts of a line add up to the whole line. What needs no shipping
-- is here too.
-- +goose StatementBegin
CREATE FUNCTION parcel_lines(p_order_id bigint)
RETURNS TABLE (fulfillment_order_id bigint, fulfillment_id bigint, fulfillment_order_line_id bigint, order_line_id bigint, quantity bigint, worth bigint)
LANGUAGE sql STABLE AS $$
  SELECT x.fo_id, x.f_id, x.line_id, x.order_line_id, x.quantity, s.subtotal - s.discount + CASE WHEN s.tax_included THEN 0 ELSE s.tax END
  FROM (SELECT u.*, coalesce(sum(u.quantity) OVER (PARTITION BY u.order_line_id ORDER BY u.fo_id, u.f_id NULLS LAST ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0)::bigint AS before
        FROM (SELECT w.fulfillment_order_id AS fo_id, f.id AS f_id, w.id AS line_id, w.order_line_id,
                     x.quantity - (SELECT coalesce(sum(b.quantity), 0) FROM refund_line b JOIN return_line t ON t.id = b.return_line_id
                                   WHERE t.fulfillment_id = f.id AND t.fulfillment_order_line_id = w.id) AS quantity
              FROM fulfillment f JOIN fulfillment_line x ON x.fulfillment_id = f.id JOIN fulfillment_order_line w ON w.id = x.fulfillment_order_line_id
              WHERE f.order_id = p_order_id
              UNION ALL
              SELECT o.id, NULL, w.id, w.order_line_id, w.remaining_quantity
              FROM fulfillment_order o JOIN fulfillment_order_line w ON w.fulfillment_order_id = o.id
              WHERE o.order_id = p_order_id AND w.remaining_quantity > 0) u) x
  CROSS JOIN LATERAL line_share(x.order_line_id, x.quantity, x.before) s;
$$;
-- +goose StatementEnd

-- The parcels of an order, those that wait to be sent included, and what the customer still pays for each: due. They never
-- add up to more than the customer owes, whichever arrives first.
--   * Each costs what is in it. Delivery, and whatever else isn't the price of something in a parcel, goes with the first
--     one that the customer didn't refuse, whether or not it ships first.
--   * Money that came before, such as a deposit, is taken off the first ones.
--   * A waybill says what its courier really collects. What that leaves open goes to the next parcel that ships.
--   * Nobody notes for which parcel a payment is. Money from couriers is for the parcels that arrived, the earliest first.
-- number counts them in an order that stays the same when one of them ships. What needs no shipping has no number, and no
-- parcel of its own, unless there is nothing else.
-- +goose StatementBegin
CREATE FUNCTION order_parcels(p_order_id bigint)
RETURNS TABLE (fulfillment_order_id bigint, fulfillment_id bigint, number bigint, status text, due bigint)
LANGUAGE sql STABLE AS $$
  WITH part AS (
    SELECT l.fulfillment_order_id AS fo_id, l.fulfillment_id AS f_id, o.delivery_method = 'none' AS unsent, coalesce(f.delivery_status, 'waiting') AS status, f.delivery_changed_at AS changed_at,
           (SELECT w.cod FROM waybill w WHERE w.fulfillment_id = f.id AND w.cancelled_at IS NULL) AS cod, sum(l.quantity) AS quantity, sum(l.worth) AS goods
    FROM parcel_lines(p_order_id) l JOIN fulfillment_order o ON o.id = l.fulfillment_order_id LEFT JOIN fulfillment f ON f.id = l.fulfillment_id
    GROUP BY l.fulfillment_order_id, l.fulfillment_id, o.delivery_method, f.id
  ), parcel AS (
    SELECT *, row_number() OVER (ORDER BY fo_id, f_id NULLS LAST) AS number, status <> 'refused' AND quantity > 0 AS counts
    FROM part WHERE NOT unsent OR NOT EXISTS (SELECT 1 FROM part WHERE NOT unsent)
  ), priced AS (
    -- "kind" is what is known about its money: what a courier brought or brings (1, 2), what arrived without a waybill (3),
    -- and what the customer pays when it arrives (4).
    SELECT p.*, greatest(0, CASE WHEN p.status IN ('in_transit', 'delivered') AND p.cod IS NOT NULL THEN p.cod ELSE p.goods + CASE WHEN p.number = e.first THEN e.extra ELSE 0 END END) AS worth,
           CASE WHEN p.status = 'refused' THEN 5 WHEN p.status = 'delivered' THEN CASE WHEN p.cod IS NULL THEN 3 ELSE 1 END WHEN p.cod IS NULL THEN 4 ELSE 2 END AS kind
    FROM parcel p
    CROSS JOIN (SELECT min(number) FILTER (WHERE counts) AS first, (SELECT current_total FROM order_balance WHERE order_id = p_order_id) - sum(goods) AS extra FROM parcel) e
  ), total AS (
    SELECT coalesce(sum(worth) FILTER (WHERE kind = 1), 0) AS brought, coalesce(sum(worth) FILTER (WHERE kind = 2), 0) AS bringing, coalesce(sum(worth) FILTER (WHERE kind = 3), 0) AS arrived,
           coalesce(sum(worth) FILTER (WHERE kind = 4), 0) AS coming, coalesce(sum(worth) FILTER (WHERE kind = 5), 0) AS refused,
           (SELECT greatest(0, -balance) FROM order_balance WHERE order_id = p_order_id) AS owed,
           (SELECT coalesce(sum(amount), 0) FROM payment_transaction WHERE order_id = p_order_id AND kind = 'sale' AND status = 'success' AND gateway = 'cod') AS recorded
    FROM priced
  ), known AS (
    SELECT *, least(brought + bringing, greatest(least(recorded, brought) + greatest(0, recorded - brought - arrived), brought + bringing - owed)) AS settled FROM total
  ), rest AS (
    SELECT *, greatest(0, owed - brought - bringing + settled) AS left FROM known
  ), share AS (
    SELECT p.*, CASE WHEN p.kind <= 2 THEN 1 ELSE p.kind END AS pool,
           CASE WHEN p.kind <= 2 THEN r.settled WHEN p.kind = 3 THEN r.arrived - greatest(0, r.left - r.coming) WHEN p.kind = 4 THEN r.coming - r.left ELSE r.refused END AS paid,
           CASE WHEN p.number = (SELECT min(number) FROM priced WHERE status = 'waiting') THEN greatest(0, r.left - r.coming - r.arrived - r.refused) ELSE 0 END AS open
    FROM priced p CROSS JOIN rest r
  )
  SELECT fo_id, f_id, number, status,
         (greatest(0, sum(worth) OVER w - greatest(0, paid)) - greatest(0, sum(worth) OVER w - worth - greatest(0, paid)) + open)::bigint
  FROM share WINDOW w AS (PARTITION BY pool ORDER BY kind, CASE WHEN status = 'delivered' THEN changed_at END, number) ORDER BY number;
$$;
-- +goose StatementEnd

-- How much of p_owed, what the customer still owes, is for the parcels that arrived: all of it, unless something hasn't
-- arrived. Most orders don't need order_parcels for that, which lists and reports of many orders are glad of.
-- +goose StatementBegin
CREATE FUNCTION arrived_due(p_order_id bigint, p_owed numeric)
RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN p_owed <= 0 OR NOT EXISTS (SELECT 1 FROM fulfillment WHERE order_id = p_order_id AND delivery_status = 'delivered') THEN 0
    WHEN EXISTS (SELECT 1 FROM fulfillment WHERE order_id = p_order_id AND delivery_status <> 'delivered')
      OR EXISTS (SELECT 1 FROM fulfillment_order o JOIN fulfillment_order_line l ON l.fulfillment_order_id = o.id WHERE o.order_id = p_order_id AND l.remaining_quantity > 0)
      THEN (SELECT coalesce(sum(due), 0) FROM order_parcels(p_order_id) WHERE status = 'delivered')
    ELSE p_owed END;
$$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION arrived_due;
DROP FUNCTION order_parcels;
DROP FUNCTION parcel_lines;
