-- Long texts with headings, lists, links and images, as a block of the website.

-- +goose Up
ALTER TABLE website_block DROP CONSTRAINT website_block_type_check,
  ADD CONSTRAINT website_block_type_check CHECK (type IN ('banner', 'collection', 'categories', 'products', 'promises', 'picture', 'text', 'article')),
  ADD COLUMN html text NOT NULL DEFAULT ''; -- of an article, only what package richtext lets through

-- The other languages. An article is too long to go by its words, as in word_translation: any change would lose them.
CREATE TABLE article_translation (
  block_id  bigint REFERENCES website_block ON DELETE CASCADE,
  language  text NOT NULL,    -- ISO 639-1
  html      text NOT NULL,
  html_from text NOT NULL,    -- MD5 of the original then: another one now means that someone should look again
  PRIMARY KEY (block_id, language)
);

-- The images in articles, in every language, for the media library to know where an image is shown.
CREATE TABLE article_image (
  block_id bigint REFERENCES website_block ON DELETE CASCADE,
  image_id uuid REFERENCES image,
  PRIMARY KEY (block_id, image_id)
);
CREATE INDEX ON article_image (image_id);

-- +goose Down
DROP TABLE article_image;
DROP TABLE article_translation;
DELETE FROM website_block WHERE type = 'article';
ALTER TABLE website_block DROP COLUMN html,
  DROP CONSTRAINT website_block_type_check,
  ADD CONSTRAINT website_block_type_check CHECK (type IN ('banner', 'collection', 'categories', 'products', 'promises', 'picture', 'text'));
