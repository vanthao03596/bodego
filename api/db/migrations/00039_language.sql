-- The language the shop talks to its customers in: on its website, in emails and on the payment page.

-- +goose Up
ALTER TABLE regional_setting ADD COLUMN language text NOT NULL DEFAULT 'vi'; -- ISO 639-1, one that the API knows
UPDATE regional_setting SET language = 'en' WHERE country <> 'VN';

-- +goose Down
ALTER TABLE regional_setting DROP COLUMN language;
