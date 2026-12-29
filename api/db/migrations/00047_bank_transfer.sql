-- Money that arrived on the shop's bank account, as a service such as ApiPay reports it, and which payment it is.

-- +goose Up
CREATE TABLE bank_transfer (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reference      text NOT NULL UNIQUE,                         -- the service's: it reports the same transfer more than once
  bank_reference text NOT NULL,                                -- the bank's, as on the statement
  amount         bigint NOT NULL CHECK (amount > 0),           -- in đồng
  content        text NOT NULL,                                -- what the customer wrote, with what the banks added
  sent_at        timestamptz NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  transaction_id bigint UNIQUE REFERENCES payment_transaction, -- NULL while nobody knows the order
  ignored        boolean NOT NULL DEFAULT false,               -- staff said that it isn't for an order
  CHECK (transaction_id IS NULL OR NOT ignored)
);
CREATE INDEX bank_transfer_waiting ON bank_transfer (sent_at) WHERE transaction_id IS NULL AND NOT ignored;

-- The shop's account at ApiPay, which reports them. Without a row staff record transfers by hand.
CREATE TABLE bank_connection (
  id         bigint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  keys       bytea NOT NULL,            -- encrypted with SECRETS_KEY
  key_hint   text NOT NULL,             -- enough of the key to recognize it
  test       boolean NOT NULL,          -- no real money
  bank_id    text NOT NULL,             -- what ApiPay calls the bank account below
  bank       text NOT NULL,
  account    text NOT NULL,
  holder     text NOT NULL,
  webhook_id text,                      -- NULL: ApiPay can't report to this server, so the server asks more often
  since      timestamptz,               -- NULL while it's off. Staff recorded what came in before.
  checked_at timestamptz,               -- when the server last got an answer about what wasn't reported
  problem    text NOT NULL DEFAULT ''   -- why it doesn't work
);

-- Makes a transfer the payment of an order, and returns the payment. Unlike with mark_as_paid the money is there, so it
-- counts even when it's too much or the order was cancelled: then the shop owes it to the customer.
-- Raises BANK_TRANSFER_NOT_FOUND, BANK_TRANSFER_MATCHED, ORDER_NOT_FOUND.
-- +goose StatementBegin
CREATE FUNCTION match_bank_transfer(p_transfer_id bigint, p_order_id bigint, p_actor_id bigint DEFAULT NULL) RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  b         bank_transfer;
  v_payment bigint;
BEGIN
  SELECT * INTO b FROM bank_transfer WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BANK_TRANSFER_NOT_FOUND'; END IF;
  IF b.transaction_id IS NOT NULL THEN RAISE EXCEPTION 'BANK_TRANSFER_MATCHED'; END IF;
  PERFORM lock_order(p_order_id);

  -- Staff who saw the money at the bank may have recorded it before the report came. It's the same money then.
  SELECT min(id) INTO v_payment FROM payment_transaction p
   WHERE order_id = p_order_id AND kind = 'sale' AND status = 'success' AND gateway = 'bank_transfer' AND gateway_reference IS NULL
     AND amount = b.amount AND created_at >= b.sent_at AND NOT EXISTS (SELECT 1 FROM bank_transfer WHERE transaction_id = p.id);
  IF v_payment IS NULL THEN
    v_payment := record_gateway_payment(p_order_id, 'bank_transfer', b.reference, b.amount);
    UPDATE order_event SET actor_id = p_actor_id WHERE order_id = p_order_id AND type = 'order_sale_success' AND (payload->>'transaction_id')::bigint = v_payment;
  END IF;
  UPDATE bank_transfer SET transaction_id = v_payment, ignored = false WHERE id = b.id;
  RETURN v_payment;
END $$;
-- +goose StatementEnd

-- +goose Down
DROP FUNCTION match_bank_transfer(bigint, bigint, bigint);
DROP TABLE bank_connection;
DROP TABLE bank_transfer;
