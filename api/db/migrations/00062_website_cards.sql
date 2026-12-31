-- Lists on the website used to work out the price, the stock and the sales of every product for each visitor. What they
-- sort and choose by is here now, one row for each product on the website. A job of package storefront works it out
-- again every minute, so it can be a little late. What customers read of a product comes from the product itself.

-- +goose Up
CREATE TABLE website_card (
  product_id   bigint PRIMARY KEY,   -- no foreign key: the job and who deletes a product don't wait for each other
  category_id  bigint,
  since        timestamptz NOT NULL, -- when it's published
  price        bigint  NOT NULL,     -- of the cheapest variant
  sold_out     boolean NOT NULL,
  sold         bigint  NOT NULL,     -- in the last 60 days
  search       text    NOT NULL,     -- the title, as search_text() has it
  translations jsonb   NOT NULL      -- the same in other languages, such as {"en": "linen shirt"}
);
-- For what else to show on the page of a product.
CREATE INDEX website_card_best ON website_card (category_id, sold DESC, product_id) WHERE NOT sold_out;

-- +goose Down
DROP TABLE website_card;
