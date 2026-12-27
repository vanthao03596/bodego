-- +goose Up
-- What customers can read about a product but don't choose, such as its material. Each spec is
-- defined once for the whole shop.
CREATE TABLE spec (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  type text NOT NULL CHECK (type IN ('text', 'number', 'choice', 'choices', 'boolean')),
  unit text,                                    -- such as GB
  UNIQUE (id, type),
  CHECK (unit IS NULL OR type = 'number')
);
CREATE UNIQUE INDEX spec_name_key ON spec (color_key(name));

-- What there is to choose from.
CREATE TABLE spec_value (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  spec_id  bigint NOT NULL REFERENCES spec ON DELETE CASCADE,
  name     text NOT NULL,
  position integer NOT NULL,
  UNIQUE (id, spec_id)
);
CREATE UNIQUE INDEX spec_value_name_key ON spec_value (spec_id, color_key(name));

-- The template of a category: which specs its products have, in groups. A group comes where its
-- first spec is.
CREATE TABLE category_spec (
  category_id bigint NOT NULL REFERENCES category ON DELETE CASCADE,
  spec_id     bigint NOT NULL REFERENCES spec ON DELETE CASCADE,
  group_name  text NOT NULL,
  position    integer NOT NULL,
  needed      boolean NOT NULL DEFAULT false,   -- the panel reminds staff to fill it in
  highlight   boolean NOT NULL DEFAULT false,   -- customers see it first
  PRIMARY KEY (category_id, spec_id)
);
CREATE INDEX ON category_spec (spec_id);

-- What the specs of a product are, whatever its category. One row for each value of 'choices'.
CREATE TABLE product_spec (
  product_id bigint NOT NULL REFERENCES product ON DELETE CASCADE,
  spec_id    bigint NOT NULL,
  type       text NOT NULL,
  value_id   bigint,
  text       text,
  number     numeric,
  yes        boolean,
  -- A spec or value that is in use can't be deleted, nor get a type that its values don't fit.
  CONSTRAINT product_spec_spec_fkey FOREIGN KEY (spec_id, type) REFERENCES spec (id, type) ON UPDATE CASCADE,
  CONSTRAINT product_spec_value_fkey FOREIGN KEY (value_id, spec_id) REFERENCES spec_value (id, spec_id),
  CONSTRAINT product_spec_type_check CHECK (
    num_nonnulls(value_id, text, number, yes) = 1 AND
    CASE type WHEN 'text' THEN text WHEN 'number' THEN number::text WHEN 'boolean' THEN yes::text ELSE value_id::text END IS NOT NULL)
);
CREATE UNIQUE INDEX product_spec_one_key ON product_spec (product_id, spec_id) WHERE type <> 'choices';
CREATE UNIQUE INDEX product_spec_value_key ON product_spec (product_id, spec_id, value_id);
CREATE INDEX ON product_spec (spec_id, value_id);

-- For clothes, which the panel also has templates for.
INSERT INTO spec (name, type) VALUES
  ('Chất liệu', 'choices'), ('Kiểu dáng', 'choice'), ('Kiểu cổ', 'choice'), ('Kiểu tay', 'choice'), ('Kiểu cạp', 'choice'), ('Độ dài', 'choice'),
  ('Thành phần', 'text'), ('Hướng dẫn sử dụng và bảo quản', 'text'), ('Cảnh báo', 'text'), ('Xuất xứ', 'choice'),
  ('Đơn vị chịu trách nhiệm', 'choice'), ('Năm sản xuất', 'text');
INSERT INTO spec_value (spec_id, name, position)
  SELECT s.id, v.name, v.n FROM (VALUES
    ('Chất liệu', ARRAY['Cotton', 'Polyester', 'Spandex', 'Linen', 'Denim', 'Kaki', 'Len', 'Lụa', 'Viscose', 'Nylon', 'Nỉ', 'Da']),
    ('Kiểu dáng', ARRAY['Ôm', 'Vừa', 'Suông', 'Rộng']),
    ('Kiểu cổ', ARRAY['Cổ tròn', 'Cổ tim', 'Cổ bẻ', 'Cổ sơ mi', 'Cổ trụ', 'Cổ lọ', 'Có mũ']),
    ('Kiểu tay', ARRAY['Sát nách', 'Ngắn tay', 'Tay lỡ', 'Dài tay']),
    ('Kiểu cạp', ARRAY['Cạp thấp', 'Cạp vừa', 'Cạp cao', 'Cạp chun']),
    ('Độ dài', ARRAY['Trên gối', 'Ngang gối', 'Qua gối', 'Dài tới mắt cá']),
    ('Xuất xứ', ARRAY['Việt Nam', 'Trung Quốc', 'Hàn Quốc', 'Thái Lan'])
  ) AS l(spec, names) JOIN spec s ON s.name = l.spec, unnest(l.names) WITH ORDINALITY v(name, n);

-- As before, and a condition on an attribute also looks at the spec with that name.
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
       ELSE CASE k.relation WHEN 'eq' THEN lower(t.txt) = lower(k.value) ELSE strpos(lower(t.txt), lower(k.value)) > 0 END
     END, false) AS ok
     FROM (SELECT CASE k.field WHEN 'title' THEN p.title ELSE p.attributes->>k.attribute_key END AS txt) t) m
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
DROP TABLE product_spec;
DROP TABLE category_spec;
DROP TABLE spec_value;
DROP TABLE spec;
