-- +goose Up
-- How each person set up the lists of the panel. The panel names the lists, filters and columns.
CREATE TABLE saved_view (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  list       text NOT NULL,
  name       text NOT NULL,
  search     jsonb NOT NULL,                                                -- search params: filters and sorting
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX saved_view_name_key ON saved_view (user_id, list, lower(name));

CREATE TABLE list_columns (
  user_id bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  list    text NOT NULL,
  ordered text[] NOT NULL,                                                  -- every column there was, hidden ones too
  hidden  text[] NOT NULL,
  PRIMARY KEY (user_id, list)
);

-- +goose Down
DROP TABLE list_columns;
DROP TABLE saved_view;
