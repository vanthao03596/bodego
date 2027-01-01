-- +goose Up
-- The words of a search, as search_text writes them: "Áo thun, Đen/M" is ao, den, m and thun.
-- NULL when there are none, as in "%", so that a condition on all of them isn't true for everything.
CREATE FUNCTION search_words(p_text text) RETURNS text[] LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS
$$ SELECT array_agg(DISTINCT w) FROM regexp_split_to_table(search_text(p_text), '[^[:alnum:]]+') w WHERE w <> '' $$;

-- +goose Down
DROP FUNCTION search_words(text);
