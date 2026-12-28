-- The country the shop is in and the currency it sells in. SHOP_CURRENCY said the currency before:
-- a shop that has orders, price lists or carts keeps the one that they are in.

-- +goose Up
ALTER TABLE regional_setting
  ADD COLUMN country  text NOT NULL DEFAULT 'VN',      -- ISO 3166-1, one that the API knows
  ADD COLUMN currency char(3) NOT NULL DEFAULT 'VND';  -- of every price; it can't change once there are orders
UPDATE regional_setting SET currency = coalesce(
  (SELECT currency FROM orders ORDER BY id DESC LIMIT 1), (SELECT currency FROM price_list ORDER BY id DESC LIMIT 1),
  (SELECT currency FROM cart ORDER BY created_at DESC LIMIT 1), currency);

-- The United States and much of Europe write theirs in another way.
ALTER TABLE regional_setting DROP CONSTRAINT regional_setting_date_format_check,
  ADD CHECK (date_format IN ('dd/MM/yyyy', 'MM/dd/yyyy', 'dd.MM.yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd'));

-- What the amounts of an entry are in, when it's no longer the shop's currency.
ALTER TABLE activity ADD COLUMN currency char(3);

-- With another currency every step changes at once. Now they are compared when all of them have.
ALTER TABLE shipping_rate DROP CONSTRAINT shipping_rate_pkey, ADD PRIMARY KEY (method_id, from_value) DEFERRABLE;

-- +goose Down
ALTER TABLE activity DROP COLUMN currency;
ALTER TABLE shipping_rate DROP CONSTRAINT shipping_rate_pkey, ADD PRIMARY KEY (method_id, from_value);
UPDATE regional_setting SET date_format = 'dd/MM/yyyy' WHERE date_format IN ('MM/dd/yyyy', 'dd.MM.yyyy');
ALTER TABLE regional_setting DROP COLUMN country, DROP COLUMN currency, DROP CONSTRAINT regional_setting_date_format_check,
  ADD CHECK (date_format IN ('dd/MM/yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd'));
