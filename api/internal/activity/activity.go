// Package activity keeps a record of who did what in the panel, for what has no
// history of its own: orders and stock keep theirs.
package activity

import (
	"context"

	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Entry is one thing that the logged-in user did.
type Entry struct {
	Action  string // Such as "export".
	Subject string // What it was done to: a collection of the API, such as "orders".
	// Details say more, for example how many rows were exported.
	Details map[string]any
}

// Log records an entry. Pass the transaction of the change, so that neither is
// saved without the other.
func Log(ctx context.Context, db rest.DB, e Entry) error {
	who := auth.User(ctx)
	if e.Details == nil {
		e.Details = map[string]any{}
	}
	_, err := db.Exec(ctx, `INSERT INTO activity (actor_id, actor, action, subject, details) VALUES ($1, $2, $3, $4, $5)`,
		who.ID, who.Name, e.Action, e.Subject, e.Details)
	return err
}
