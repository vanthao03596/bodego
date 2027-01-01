-- An article that leaves its page can come back: when a scheduled version ends, or with an older version that staff restore.
-- Its translations went away with it. Now they wait for it, until no version or draft has the article anymore (forgetTranslations).

-- +goose Up
ALTER TABLE article_translation DROP CONSTRAINT article_translation_block_id_fkey;

-- +goose Down
DELETE FROM article_translation t WHERE NOT EXISTS (SELECT 1 FROM website_block b WHERE b.id = t.block_id);
ALTER TABLE article_translation ADD FOREIGN KEY (block_id) REFERENCES website_block ON DELETE CASCADE;
