-- +goose Up
-- Who did what in the panel. Orders and stock have a history of their own.
CREATE TABLE activity (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  actor_id   bigint REFERENCES users ON DELETE SET NULL,
  -- Their name then: the entry stays when they are removed.
  actor      text NOT NULL,
  action     text NOT NULL,
  subject    text NOT NULL,
  details    jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX activity_actor_idx ON activity (actor_id);

-- Costs, contact details and exports used to be open to everyone who saw the page.
-- Whoever works with them keeps them; only admins and accounting export.
UPDATE staff_role SET permissions = ARRAY(
  SELECT p FROM unnest(permissions) p
  UNION SELECT 'contacts.view' WHERE permissions && '{orders.edit,orders.ship,customers.edit}'
  UNION SELECT 'costs.view' WHERE 'products.edit' = ANY (permissions) OR name = 'Kế toán'
  UNION SELECT 'export' WHERE name = 'Kế toán'
  ORDER BY 1)
WHERE NOT is_admin;

-- +goose Down
UPDATE staff_role SET permissions = ARRAY(SELECT p FROM unnest(permissions) p WHERE p NOT IN ('contacts.view', 'costs.view', 'export') ORDER BY 1);
DROP TABLE activity;
