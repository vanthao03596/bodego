-- The website has pages about delivery, returns and so on that say what the settings say. A page of the shop's own can take the place of one.

-- +goose Up
ALTER TABLE website_page ADD COLUMN policy text NOT NULL DEFAULT '' CHECK (policy IN ('', 'delivery', 'returns', 'payment', 'privacy', 'terms')); -- '': it's a page like any other
CREATE UNIQUE INDEX website_page_policy_key ON website_page (policy) WHERE visible AND policy <> '';

-- +goose Down
ALTER TABLE website_page DROP COLUMN policy;
