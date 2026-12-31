-- Lists on the website used to work out the price, the stock and the sales of every product for each visitor. Now
-- they are here, one row per product, and package storefront works them out again for those that changed.

-- +goose Up
CREATE TABLE website_card (
  product_id       bigint PRIMARY KEY, -- No foreign key: deleting a product and refreshing its card would wait for each other.
  category_id      bigint,
  since            timestamptz,        -- when it's published on the website. null: it isn't on sale there
  price            bigint,             -- of the cheapest variant, as are the others
  compare_at_price bigint,
  ranges           boolean NOT NULL,   -- other variants cost more
  sold_out         boolean NOT NULL,
  sold             bigint  NOT NULL,   -- in the last 60 days
  search           text    NOT NULL,   -- the title, as search_text() has it
  translations     jsonb   NOT NULL    -- the same in other languages, such as {"en": "linen shirt"}
);
-- For what else to show on the page of a product.
CREATE INDEX website_card_best ON website_card (category_id, sold DESC, product_id) WHERE NOT sold_out;

-- What the prices in it are for. No row: it has to be filled first.
CREATE TABLE website_card_basis (
  id         bigint PRIMARY KEY DEFAULT 1 CHECK (id = 1), -- there's only one
  channel_id bigint  NOT NULL,
  currency   char(3) NOT NULL
);

-- Products whose card is out of date. Triggers only ever add to it, so that nobody who changes a product or orders one
-- waits for someone else. product_id null: all of them.
CREATE TABLE website_card_change (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id bigint,
  sold       bigint NOT NULL DEFAULT 0 -- to add to what it sold
);

-- For tables with a product_id.
-- +goose StatementBegin
CREATE FUNCTION website_card_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO website_card_change (product_id) VALUES (CASE TG_OP WHEN 'DELETE' THEN OLD.product_id ELSE NEW.product_id END);
  RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER website_card_added   AFTER INSERT ON product_variant FOR EACH ROW EXECUTE FUNCTION website_card_changed();
CREATE TRIGGER website_card_removed AFTER DELETE ON product_variant FOR EACH ROW EXECUTE FUNCTION website_card_changed();
CREATE TRIGGER website_card_changed AFTER UPDATE ON product_variant FOR EACH ROW
  WHEN ((OLD.price, OLD.compare_at_price, OLD.position, OLD.oversell) IS DISTINCT FROM (NEW.price, NEW.compare_at_price, NEW.position, NEW.oversell))
  EXECUTE FUNCTION website_card_changed();
CREATE TRIGGER website_card_changed AFTER INSERT OR UPDATE OR DELETE ON product_publication FOR EACH ROW EXECUTE FUNCTION website_card_changed();
CREATE TRIGGER website_card_changed AFTER INSERT OR UPDATE OR DELETE ON product_translation FOR EACH ROW EXECUTE FUNCTION website_card_changed();

-- +goose StatementBegin
CREATE FUNCTION website_card_product_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO website_card_change (product_id) VALUES (NEW.id);
  RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER website_card_changed AFTER UPDATE ON product FOR EACH ROW
  WHEN ((OLD.title, OLD.status, OLD.category_id) IS DISTINCT FROM (NEW.title, NEW.status, NEW.category_id))
  EXECUTE FUNCTION website_card_product_changed();

-- Only whether there is any stock counts, so most orders change nothing here.
-- +goose StatementBegin
CREATE FUNCTION website_card_stock_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO website_card_change (product_id) SELECT product_id FROM product_variant
  WHERE inventory_item_id = CASE TG_OP WHEN 'DELETE' THEN OLD.inventory_item_id ELSE NEW.inventory_item_id END;
  RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER website_card_added   AFTER INSERT ON stock_level FOR EACH ROW WHEN (NEW.available > 0) EXECUTE FUNCTION website_card_stock_changed();
CREATE TRIGGER website_card_removed AFTER DELETE ON stock_level FOR EACH ROW WHEN (OLD.available > 0) EXECUTE FUNCTION website_card_stock_changed();
CREATE TRIGGER website_card_changed AFTER UPDATE ON stock_level FOR EACH ROW WHEN ((OLD.available > 0) <> (NEW.available > 0)) EXECUTE FUNCTION website_card_stock_changed();

-- +goose StatementBegin
CREATE FUNCTION website_card_tracking_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO website_card_change (product_id) SELECT product_id FROM product_variant WHERE inventory_item_id = NEW.id;
  RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER website_card_changed AFTER UPDATE ON inventory_item FOR EACH ROW WHEN (OLD.tracked <> NEW.tracked) EXECUTE FUNCTION website_card_tracking_changed();

-- +goose StatementBegin
CREATE FUNCTION website_card_price_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO website_card_change (product_id) SELECT product_id FROM product_variant
  WHERE id = CASE TG_OP WHEN 'DELETE' THEN OLD.variant_id ELSE NEW.variant_id END;
  RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER website_card_changed AFTER INSERT OR UPDATE OR DELETE ON price_list_price FOR EACH ROW EXECUTE FUNCTION website_card_price_changed();

-- +goose StatementBegin
CREATE FUNCTION website_cards_changed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO website_card_change (product_id) VALUES (NULL);
  RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER website_cards_changed AFTER UPDATE ON price_list FOR EACH ROW
  WHEN ((OLD.currency, OLD.adjustment_bps) IS DISTINCT FROM (NEW.currency, NEW.adjustment_bps)) EXECUTE FUNCTION website_cards_changed();
CREATE TRIGGER website_cards_changed AFTER INSERT OR UPDATE OR DELETE ON price_list_assignment FOR EACH ROW EXECUTE FUNCTION website_cards_changed();

-- +goose StatementBegin
CREATE FUNCTION website_card_sold() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO website_card_change (product_id, sold) SELECT NEW.product_id, NEW.quantity FROM orders
  WHERE id = NEW.order_id AND cancelled_at IS NULL AND created_at > now() - interval '60 days';
  RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER website_card_sold AFTER INSERT ON order_line FOR EACH ROW WHEN (NEW.product_id IS NOT NULL) EXECUTE FUNCTION website_card_sold();

-- +goose StatementBegin
CREATE FUNCTION website_card_order_changed() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_before int := (OLD.cancelled_at IS NULL AND OLD.created_at > now() - interval '60 days')::int;
  v_after  int := (NEW.cancelled_at IS NULL AND NEW.created_at > now() - interval '60 days')::int;
BEGIN
  INSERT INTO website_card_change (product_id, sold) SELECT product_id, quantity * (v_after - v_before) FROM order_line
  WHERE order_id = NEW.id AND product_id IS NOT NULL AND v_after <> v_before;
  RETURN NULL;
END $$;
-- +goose StatementEnd
CREATE TRIGGER website_card_changed AFTER UPDATE ON orders FOR EACH ROW
  WHEN ((OLD.cancelled_at, OLD.created_at) IS DISTINCT FROM (NEW.cancelled_at, NEW.created_at)) EXECUTE FUNCTION website_card_order_changed();

-- +goose Down
DROP TRIGGER website_card_changed ON orders;
DROP TRIGGER website_card_sold ON order_line;
DROP TRIGGER website_cards_changed ON price_list_assignment;
DROP TRIGGER website_cards_changed ON price_list;
DROP TRIGGER website_card_changed ON price_list_price;
DROP TRIGGER website_card_changed ON inventory_item;
DROP TRIGGER website_card_changed ON stock_level;
DROP TRIGGER website_card_removed ON stock_level;
DROP TRIGGER website_card_added ON stock_level;
DROP TRIGGER website_card_changed ON product;
DROP TRIGGER website_card_changed ON product_translation;
DROP TRIGGER website_card_changed ON product_publication;
DROP TRIGGER website_card_changed ON product_variant;
DROP TRIGGER website_card_removed ON product_variant;
DROP TRIGGER website_card_added ON product_variant;
DROP FUNCTION website_card_changed, website_card_product_changed, website_card_stock_changed, website_card_tracking_changed,
  website_card_price_changed, website_cards_changed, website_card_sold, website_card_order_changed;
DROP TABLE website_card_change, website_card_basis, website_card;
