-- What staff typed about products, in the other languages of the website. Without a translation customers read the
-- original.

-- +goose Up
CREATE TABLE product_translation (
  product_id       bigint NOT NULL REFERENCES product ON DELETE CASCADE,
  language         text NOT NULL,             -- ISO 639-1
  title            text NOT NULL DEFAULT '',
  description      text NOT NULL DEFAULT '',
  title_from       text NOT NULL DEFAULT '',  -- MD5 of the original then: another one now means that someone should look again
  description_from text NOT NULL DEFAULT '',
  PRIMARY KEY (product_id, language)
);

-- Names and short texts go by their words, not by their row: "Đen" is an option of many products, and is Black in
-- all of them. After a rename the name is a new one to translate.
CREATE TABLE word_translation (
  language text NOT NULL,
  kind     text NOT NULL CHECK (kind IN ('category', 'collection', 'option', 'spec', 'delivery')), -- the same word can be another one there
  name     text NOT NULL,
  text     text NOT NULL CHECK (text <> '')
);
CREATE UNIQUE INDEX word_translation_key ON word_translation (language, kind, md5(name)); -- a name can be too long for an index

-- +goose Down
DROP TABLE word_translation;
DROP TABLE product_translation;
