-- name: SignInKnownUser :one
-- Someone who has logged in before, matched by the identity provider's stable ID.
UPDATE users SET name = CASE WHEN @name::text <> '' THEN @name ELSE name END
WHERE issuer = @issuer::text AND subject = @subject::text
RETURNING *;

-- name: AcceptInvitation :one
-- First login of someone an admin added. Only for a verified email.
UPDATE users SET issuer = @issuer::text, subject = @subject::text,
    status = CASE status WHEN 'invited' THEN 'active' ELSE status END
WHERE lower(email) = lower(@email::text) AND issuer IS NULL
RETURNING *;

-- name: CreateFirstAdmin :one
-- Does nothing once anyone is in the table.
INSERT INTO users (email, name, role, status, issuer, subject)
SELECT @email::text, @name::text, 'admin', 'active', @issuer::text, @subject::text
WHERE NOT EXISTS (SELECT 1 FROM users WHERE issuer IS NOT NULL)
ON CONFLICT DO NOTHING
RETURNING *;

-- name: CreateSession :exec
INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3);

-- name: GetSessionUser :one
SELECT users.* FROM sessions
JOIN users ON users.id = sessions.user_id
WHERE sessions.token_hash = $1 AND sessions.expires_at > now() AND users.status = 'active';

-- name: DeleteSession :exec
DELETE FROM sessions WHERE token_hash = $1;

-- name: DeleteExpiredSessions :execrows
DELETE FROM sessions WHERE expires_at <= now();
