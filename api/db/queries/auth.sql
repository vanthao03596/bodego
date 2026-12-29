-- name: SignInKnownUser :one
-- Someone who has logged in before, matched by the identity provider's stable ID. Their name stays the one that the
-- shop gave them. An admin who lets someone back in may have invited them again.
UPDATE users SET status = CASE status WHEN 'invited' THEN 'active' ELSE status END
WHERE issuer = @issuer::text AND subject = @subject::text
RETURNING id, status;

-- name: AcceptInvitation :one
-- First login of someone an admin added. Only for a verified email.
UPDATE users SET issuer = @issuer::text, subject = @subject::text,
    status = CASE status WHEN 'invited' THEN 'active' ELSE status END
WHERE lower(email) = lower(@email::text) AND issuer IS NULL
RETURNING id, status;

-- name: CreateFirstAdmin :one
-- Does nothing once anyone is in the table.
INSERT INTO users (email, name, role_id, status, issuer, subject)
SELECT @email::text, @name::text, (SELECT id FROM staff_role WHERE is_admin), 'active', @issuer::text, @subject::text
WHERE NOT EXISTS (SELECT 1 FROM users WHERE issuer IS NOT NULL)
ON CONFLICT DO NOTHING
RETURNING id, status;

-- name: CreateSession :exec
INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3);

-- name: GetSessionUser :one
SELECT users.id, users.email, users.name, staff_role.name AS role, staff_role.is_admin, staff_role.permissions,
    COALESCE(users.language, regional_setting.language) AS language FROM sessions
JOIN users ON users.id = sessions.user_id
JOIN staff_role ON staff_role.id = users.role_id
CROSS JOIN regional_setting
WHERE sessions.token_hash = $1 AND sessions.expires_at > now() AND users.status = 'active';

-- name: SetUserLanguage :exec
UPDATE users SET language = @language::text WHERE id = @id;

-- name: DeleteSession :exec
DELETE FROM sessions WHERE token_hash = $1;

-- name: DeleteExpiredSessions :execrows
DELETE FROM sessions WHERE expires_at <= now();
