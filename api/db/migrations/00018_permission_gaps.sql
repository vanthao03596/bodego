-- +goose Up
-- The complete phone numbers and email addresses that someone who only sees masked ones searched for, as hashes.
-- Without a limit they could guess the hidden digits: see internal/customer/contact.go.
CREATE TABLE contact_lookup (
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  contact bytea NOT NULL,
  at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, contact)
);

-- Who was disabled got their old login back when they were enabled again.
DELETE FROM sessions s USING users u WHERE u.id = s.user_id AND u.status <> 'active';

-- The log kept the names of customers who were deleted.
UPDATE activity a SET title = '' WHERE subject = 'customers' AND NOT EXISTS (SELECT 1 FROM customer c WHERE c.id = a.subject_id);

-- +goose Down
DROP TABLE contact_lookup;
