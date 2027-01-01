-- +goose Up
-- Which company watches the bank account: so far it was always ApiPay. Which ones there are is up to the packages in
-- cmd/api/main.go, so that a new one needs no migration.
ALTER TABLE bank_connection ADD watcher text NOT NULL DEFAULT 'apipay';
ALTER TABLE bank_connection ALTER watcher DROP DEFAULT;

-- The log calls the connection by its name, as it does with everything else.
UPDATE activity SET title = 'ApiPay' WHERE subject = 'bank-connection';

-- +goose Down
UPDATE activity SET title = '' WHERE subject = 'bank-connection';

DELETE FROM bank_connection WHERE watcher <> 'apipay';
ALTER TABLE bank_connection DROP watcher;
