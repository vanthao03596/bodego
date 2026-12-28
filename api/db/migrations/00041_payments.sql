-- How customers can pay on the website, and payments through a gateway such as Stripe, refunds included.

-- +goose Up
CREATE TABLE payment_setting (
  id             bigint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  cod            boolean NOT NULL DEFAULT true,
  bank_transfer  boolean NOT NULL DEFAULT false,
  online         boolean NOT NULL DEFAULT false,
  -- The account behind VietQR codes, for a shop that sells in đồng.
  bank_bin       text NOT NULL DEFAULT '' CHECK (bank_bin ~ '^(\d{6})?$'),
  bank_name      text NOT NULL DEFAULT '',
  bank_account   text NOT NULL DEFAULT '' CHECK (bank_account ~ '^[0-9A-Za-z]*$'),
  bank_holder    text NOT NULL DEFAULT '',
  transfer_guide text NOT NULL DEFAULT ''  -- the shop's own words about where to send the money
);
INSERT INTO payment_setting DEFAULT VALUES;

ALTER TABLE payment_attempt
  ADD COLUMN state      text NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'processing', 'paid', 'closed')),
  ADD COLUMN page_id    text,         -- what the gateway calls the page where the customer pays
  ADD COLUMN page_url   text,
  ADD COLUMN return_url text NOT NULL DEFAULT '',
  ADD COLUMN payment_id text,         -- what the gateway calls the payment: refunds name it
  ADD COLUMN check_at   timestamptz NOT NULL DEFAULT now() + interval '1 hour';  -- when to ask how it went, if the gateway hasn't told
UPDATE payment_attempt a SET state = CASE WHEN EXISTS (SELECT 1 FROM payment_transaction t WHERE t.gateway = a.gateway AND t.gateway_reference = a.reference AND t.status = 'success')
  THEN 'paid' ELSE 'closed' END;
CREATE INDEX payment_attempt_unfinished ON payment_attempt (check_at) WHERE state IN ('open', 'processing');
CREATE INDEX payment_transaction_refund_reference ON payment_transaction (gateway_reference) WHERE kind = 'refund';

-- A gateway can find out days later that it can't give the money back, for example because the card is gone.
-- Then the shop owes it again. Returns the order, or null if the refund isn't known or failed before.
-- +goose StatementBegin
CREATE FUNCTION fail_refund(p_gateway text, p_reference text) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  t payment_transaction;
BEGIN
  SELECT * INTO t FROM payment_transaction WHERE kind = 'refund' AND gateway = p_gateway AND gateway_reference = p_reference;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM lock_order(t.order_id);
  UPDATE payment_transaction SET status = 'failure' WHERE id = t.id AND status <> 'failure';
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM refresh_order_status(t.order_id);
  INSERT INTO order_event (order_id, type, payload) VALUES (t.order_id, 'order_refund_failure', jsonb_build_object('refund_id', t.refund_id, 'amount', t.amount, 'gateway', t.gateway));
  RETURN t.order_id;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION fail_refund(text, text);
DROP INDEX payment_transaction_refund_reference;
DROP INDEX payment_attempt_unfinished;
ALTER TABLE payment_attempt DROP COLUMN state, DROP COLUMN page_id, DROP COLUMN page_url, DROP COLUMN return_url, DROP COLUMN payment_id, DROP COLUMN check_at;
DROP TABLE payment_setting;
UPDATE staff_role SET permissions = array_remove(permissions, 'payments.edit');
