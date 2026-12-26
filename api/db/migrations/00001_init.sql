-- +goose Up
-- The people who may use the admin panel. Nobody gets in just by having an
-- account at the identity provider: an admin adds their email here first.
CREATE TABLE users (
    -- bigint, because order_event.actor_id and stock_movement.actor_id point here.
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email      text NOT NULL,
    name       text NOT NULL,
    role       text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
    status     text NOT NULL CHECK (status IN ('active', 'invited', 'disabled')),
    -- Filled in at the first login. The identity provider guarantees that
    -- (issuer, subject) is stable, which an email address is not.
    issuer     text,
    subject    text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((issuer IS NULL) = (subject IS NULL)),
    UNIQUE (issuer, subject)
);
CREATE UNIQUE INDEX users_email_key ON users (lower(email));

CREATE TABLE sessions (
    -- SHA-256 of the cookie value, so a leaked table cannot be used to log in.
    token_hash bytea PRIMARY KEY,
    user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_id_idx ON sessions (user_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

-- +goose Down
DROP TABLE sessions;
DROP TABLE users;
