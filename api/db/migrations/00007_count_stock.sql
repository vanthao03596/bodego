-- +goose Up
-- +goose StatementBegin
-- count_stock sets what is on hand to what someone counted. p_was is what the page showed before
-- the count: if the stock moved since, the count is out of date and nothing changes.
CREATE FUNCTION count_stock(p_location_id bigint, p_inventory_item_id bigint, p_key uuid, p_was integer, p_counted integer,
                            p_reason text, p_actor_id bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_on_hand integer;
BEGIN
  IF p_counted < 0 OR p_counted = p_was THEN RAISE EXCEPTION 'QUANTITY_INVALID'; END IF;
  SELECT on_hand INTO v_on_hand FROM stock_level
    WHERE location_id = p_location_id AND inventory_item_id = p_inventory_item_id FOR UPDATE;
  IF coalesce(v_on_hand, 0) <> p_was AND NOT EXISTS (SELECT 1 FROM stock_movement WHERE idempotency_key = p_key) THEN
    RAISE EXCEPTION 'STOCK_CHANGED' USING DETAIL = jsonb_build_object('on_hand', coalesce(v_on_hand, 0))::text;
  END IF;
  -- Sent again, this finds its own movement and changes nothing.
  PERFORM adjust_stock(p_location_id, p_inventory_item_id, p_key, p_counted - p_was, p_reason, p_actor_id);
END $$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION count_stock;
