package staff

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Role is what a group of staff may do.
type Role struct {
	ID          int64    `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description"`
	Admin       bool     `json:"admin" doc:"May do everything. There is one such role, and it can't be changed."`
	Permissions []string `json:"permissions" nullable:"false" doc:"Empty for the admin role."`
	MemberCount int64    `json:"memberCount"`
}

const selectRole = `SELECT r.id, r.name, r.description, r.is_admin AS admin, r.permissions,
	(SELECT count(*) FROM users u WHERE u.role_id = r.id) AS member_count FROM staff_role r`

func registerRoles(api huma.API, pool *pgxpool.Pool) {
	rest.Handle(api, http.MethodGet, "/v1/roles", "List roles", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[Role]], error) {
		return rest.Reply(rest.Find[Role](ctx, pool, *in, rest.List{
			SQL:   selectRole + ` WHERE strpos(search_text(r.name), search_text(@q)) > 0`,
			Sorts: map[string]string{"": "id", "name": rest.ByText("name")},
		}))
	}, auth.AdminOnly)
}
