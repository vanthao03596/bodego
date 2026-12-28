-- How the shop writes dates and times, and where its days begin. Times themselves are stored
-- as moments (timestamptz), so another zone changes none of them.

-- +goose Up
CREATE TABLE regional_setting (
  id           bigint PRIMARY KEY DEFAULT 1 CHECK (id = 1), -- there's only one
  timezone     text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh',    -- an IANA name, checked by the API
  date_format  text NOT NULL DEFAULT 'dd/MM/yyyy' CHECK (date_format IN ('dd/MM/yyyy', 'dd-MM-yyyy', 'yyyy-MM-dd')),
  time_format  text NOT NULL DEFAULT '24h' CHECK (time_format IN ('24h', '12h'))
);
INSERT INTO regional_setting DEFAULT VALUES;

-- +goose Down
DROP TABLE regional_setting;
