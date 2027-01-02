-- +goose Up
-- What customers say about what they bought. Nothing shows on the website until staff publish it.
CREATE TABLE product_review (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id bigint NOT NULL REFERENCES product ON DELETE CASCADE,
  order_id   bigint NOT NULL REFERENCES orders ON DELETE CASCADE,
  rating     smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  fit        text CHECK (fit IN ('tight', 'right', 'loose')),  -- only for what comes in sizes
  body       text NOT NULL DEFAULT '',
  author     text NOT NULL DEFAULT '',                          -- what the customer wants to be called there
  status     text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'published', 'declined')),
  -- Why it isn't published. There is none for few stars: the law only lets shops leave out what breaks it.
  reason     text CHECK (reason IN ('spam', 'rude', 'obscene', 'private', 'illegal')),
  reply      text NOT NULL DEFAULT '',                          -- of the shop, below it
  written_at timestamptz NOT NULL DEFAULT now(),                -- when the customer last changed it
  CHECK ((status = 'declined') = (reason IS NOT NULL)),
  -- One for each time that someone buys it, however many sizes they took.
  UNIQUE (order_id, product_id)
);
CREATE INDEX product_review_published ON product_review (product_id, written_at DESC, id DESC) INCLUDE (rating, fit) WHERE status = 'published';
CREATE INDEX product_review_product ON product_review (product_id);
CREATE INDEX product_review_waiting ON product_review (written_at) WHERE status = 'waiting';

-- The photos of customers are images like the others, but the library doesn't have them: staff can't put them on a product.
ALTER TABLE image ADD COLUMN from_customer boolean NOT NULL DEFAULT false;
CREATE INDEX image_from_customer ON image (created_at) WHERE from_customer;
CREATE TABLE review_image (
  review_id bigint NOT NULL REFERENCES product_review ON DELETE CASCADE,
  position  smallint NOT NULL,
  image_id  uuid NOT NULL UNIQUE REFERENCES image,
  PRIMARY KEY (review_id, position)
);

-- Whoever looks after the products or the customers answers them.
UPDATE staff_role SET permissions = ARRAY(SELECT p FROM unnest(permissions) p UNION SELECT 'reviews.edit' ORDER BY 1)
WHERE NOT is_admin AND permissions @> '{products.view}' AND permissions && '{products.edit,customers.edit}';

-- +goose Down
UPDATE staff_role SET permissions = array_remove(permissions, 'reviews.edit');
DROP TABLE review_image, product_review;
-- Their files stay behind if they are in a folder or in S3.
DELETE FROM image WHERE from_customer;
ALTER TABLE image DROP COLUMN from_customer;
