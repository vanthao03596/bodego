-- After a product is saved, only that product is matched again, not the whole shop.

-- +goose Up
-- As before, but with p_products it only looks at those, and the others stay as they are. NULL is all of them.
-- Returns how many of the products it looked at are in the collection.
-- +goose StatementBegin
CREATE FUNCTION rebuild_collection(p_collection_id bigint, p_products bigint[]) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  v_match text;
  v_ids   bigint[];
BEGIN
  SELECT match_type INTO v_match FROM collection WHERE id = p_collection_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'COLLECTION_NOT_FOUND'; END IF;

  -- By ID, so that adding them locks products in the same order as a change of several products does.
  SELECT coalesce(array_agg(w.id ORDER BY w.id), '{}') INTO v_ids FROM (
    (SELECT p.id
     -- One of the two is always empty. With OR instead, Postgres reads every product to find a few.
     FROM (SELECT id, title, category_id, attributes FROM product WHERE p_products IS NULL
           UNION ALL
           SELECT id, title, category_id, attributes FROM product WHERE id = ANY (p_products)) p
     JOIN collection_condition k ON k.collection_id = p_collection_id
     CROSS JOIN LATERAL (SELECT coalesce(CASE k.field
       WHEN 'price'    THEN EXISTS (SELECT 1 FROM product_variant v WHERE v.product_id = p.id AND
                              CASE k.relation WHEN 'gt' THEN v.price > k.value::bigint WHEN 'lt' THEN v.price < k.value::bigint ELSE v.price = k.value::bigint END)
       WHEN 'category' THEN p.category_id = k.value::bigint
       ELSE EXISTS (
         SELECT 1 FROM (
           SELECT CASE k.field WHEN 'title' THEN p.title ELSE p.attributes->>k.attribute_key END
           UNION ALL
           SELECT coalesce(v.name, x.text, x.number::text) FROM product_spec x JOIN spec s ON s.id = x.spec_id LEFT JOIN spec_value v ON v.id = x.value_id
            WHERE k.field = 'attribute' AND x.product_id = p.id AND color_key(s.name) = color_key(k.attribute_key)) t(txt)
          WHERE CASE k.relation WHEN 'eq' THEN lower(t.txt) = lower(k.value) ELSE strpos(lower(t.txt), lower(k.value)) > 0 END)
     END, false) AS ok) m
     GROUP BY p.id
     HAVING CASE v_match WHEN 'all' THEN bool_and(m.ok) ELSE bool_or(m.ok) END
     UNION
     SELECT product_id FROM collection_pick WHERE collection_id = p_collection_id AND mode = 'include'
       AND (p_products IS NULL OR product_id = ANY (p_products)))
    EXCEPT
    SELECT product_id FROM collection_pick WHERE collection_id = p_collection_id AND mode = 'exclude') w;

  DELETE FROM collection_product WHERE collection_id = p_collection_id AND product_id <> ALL (v_ids)
    AND (p_products IS NULL OR product_id = ANY (p_products));
  INSERT INTO collection_product (collection_id, product_id) SELECT p_collection_id, unnest(v_ids) ON CONFLICT DO NOTHING;
  UPDATE collection SET rebuilt_at = now() WHERE id = p_collection_id;
  RETURN cardinality(v_ids);
END $$;
-- +goose StatementEnd
-- Every product, by the same rules.
CREATE OR REPLACE FUNCTION rebuild_collection(p_collection_id bigint) RETURNS integer
LANGUAGE sql AS $$ SELECT rebuild_collection(p_collection_id, NULL) $$;

-- +goose Down
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION rebuild_collection(p_collection_id bigint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  v_match text;
  v_ids   bigint[];
BEGIN
  SELECT match_type INTO v_match FROM collection WHERE id = p_collection_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'COLLECTION_NOT_FOUND'; END IF;

  SELECT coalesce(array_agg(w.id), '{}') INTO v_ids FROM (
    (SELECT p.id
     FROM product p
     JOIN collection_condition k ON k.collection_id = p_collection_id
     CROSS JOIN LATERAL (SELECT coalesce(CASE k.field
       WHEN 'price'    THEN EXISTS (SELECT 1 FROM product_variant v WHERE v.product_id = p.id AND
                              CASE k.relation WHEN 'gt' THEN v.price > k.value::bigint WHEN 'lt' THEN v.price < k.value::bigint ELSE v.price = k.value::bigint END)
       WHEN 'category' THEN p.category_id = k.value::bigint
       ELSE EXISTS (
         SELECT 1 FROM (
           SELECT CASE k.field WHEN 'title' THEN p.title ELSE p.attributes->>k.attribute_key END
           UNION ALL
           SELECT coalesce(v.name, x.text, x.number::text) FROM product_spec x JOIN spec s ON s.id = x.spec_id LEFT JOIN spec_value v ON v.id = x.value_id
            WHERE k.field = 'attribute' AND x.product_id = p.id AND color_key(s.name) = color_key(k.attribute_key)) t(txt)
          WHERE CASE k.relation WHEN 'eq' THEN lower(t.txt) = lower(k.value) ELSE strpos(lower(t.txt), lower(k.value)) > 0 END)
     END, false) AS ok) m
     GROUP BY p.id
     HAVING CASE v_match WHEN 'all' THEN bool_and(m.ok) ELSE bool_or(m.ok) END
     UNION
     SELECT product_id FROM collection_pick WHERE collection_id = p_collection_id AND mode = 'include')
    EXCEPT
    SELECT product_id FROM collection_pick WHERE collection_id = p_collection_id AND mode = 'exclude') w;

  DELETE FROM collection_product WHERE collection_id = p_collection_id AND product_id <> ALL (v_ids);
  INSERT INTO collection_product (collection_id, product_id) SELECT p_collection_id, unnest(v_ids) ON CONFLICT DO NOTHING;
  UPDATE collection SET rebuilt_at = now() WHERE id = p_collection_id;
  RETURN cardinality(v_ids);
END $$;
-- +goose StatementEnd
DROP FUNCTION rebuild_collection(bigint, bigint[]);
