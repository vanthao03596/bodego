-- +goose Up
-- How customers choose a value of an option. A color or an image that is missing shows as its name.
ALTER TABLE product_option ADD COLUMN display text NOT NULL DEFAULT 'buttons'
  CHECK (display IN ('buttons', 'dropdown', 'color', 'image'));

-- Names that people see as the same: "Đen" and "đen ", also typed with separate accents.
CREATE FUNCTION color_key(p_name text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT lower(normalize(btrim(p_name), NFC)) $$;

-- What the option values of all products look like, found by their name.
CREATE TABLE color (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  hex  text NOT NULL CHECK (hex ~ '^#[0-9a-f]{6}$'),
  hex2 text CHECK (hex2 ~ '^#[0-9a-f]{6}$')   -- the other half of a two-colored one
);
CREATE UNIQUE INDEX color_name_key ON color (color_key(name));

INSERT INTO color (name, hex) VALUES
  ('Đen', '#1a1a1a'), ('Trắng', '#ffffff'), ('Xám', '#8c8c8c'), ('Ghi', '#a8a8a3'), ('Bạc', '#c0c0c0'),
  ('Kem', '#f5ecd7'), ('Be', '#d9c4a0'), ('Nâu', '#7a4b2a'), ('Đỏ', '#d02424'), ('Đỏ đô', '#7b1e2b'),
  ('Hồng', '#f29ab8'), ('Cam', '#f07d1a'), ('Vàng', '#f5c518'), ('Xanh lá', '#3a9a45'), ('Xanh rêu', '#5b6236'),
  ('Rêu', '#5b6236'), ('Xanh dương', '#2563c9'), ('Xanh da trời', '#7fc4ec'), ('Xanh đậm', '#1f3a68'),
  ('Xanh navy', '#1b2a4a'), ('Navy', '#1b2a4a'), ('Tím', '#7d3fa8');

UPDATE product_option SET display = 'color' WHERE color_key(name) IN ('màu', 'màu sắc', 'color', 'colour');

-- The color of a variant: {"hex", "hex2"}, or null without an option shown as colors.
CREATE FUNCTION variant_color(p_variant_id bigint) RETURNS jsonb LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT jsonb_build_object('hex', c.hex, 'hex2', c.hex2)
    FROM variant_option_value x
    JOIN product_option o ON o.id = x.option_id AND o.display = 'color'
    JOIN product_option_value v ON v.id = x.option_value_id
    JOIN color c ON color_key(c.name) = color_key(v.name)
   WHERE x.variant_id = p_variant_id ORDER BY o.position, o.id LIMIT 1
$$;

-- +goose Down
DROP FUNCTION variant_color(bigint);
DROP TABLE color;
DROP FUNCTION color_key(text);
ALTER TABLE product_option DROP COLUMN display;
