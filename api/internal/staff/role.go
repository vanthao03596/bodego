package staff

import (
	"context"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/activity"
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

// RoleFields are the parts of a Role that can be edited.
type RoleFields struct {
	Name        rest.Field[string]   `json:"name,omitzero" minLength:"1" maxLength:"80"`
	Description rest.Field[string]   `json:"description,omitzero" maxLength:"300"`
	Permissions rest.Field[[]string] `json:"permissions,omitzero" doc:"What they need as well is added."`
	Seen        rest.Seen            `json:"seen,omitempty"`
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

	rest.Handle(api, http.MethodGet, "/v1/roles/{id}", "Get a role", func(ctx context.Context, in *rest.ID) (*rest.Output[Role], error) {
		return rest.Reply(readRole(ctx, pool, in.ID))
	}, auth.AdminOnly)

	rest.Handle(api, http.MethodPost, "/v1/roles", "Add a role", func(ctx context.Context, in *rest.Input[RoleFields]) (*rest.Output[Role], error) {
		return activity.Save(ctx, pool, "roles", 0, func(tx pgx.Tx) (int64, error) {
			c, err := roleColumns(in.Body)
			if err != nil {
				return 0, err
			}
			return c.Insert(ctx, tx, "staff_role")
		}, readRole)
	}, auth.AdminOnly, rest.Created)

	rest.Handle(api, http.MethodPatch, "/v1/roles/{id}", "Change a role; it counts from everyone's next request", func(ctx context.Context, in *rest.Change[RoleFields]) (*rest.Output[Role], error) {
		return activity.Update(ctx, pool, "roles", "staff_role", in.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			if err := notAdmin(ctx, tx, in.ID); err != nil {
				return 0, err
			}
			c, err := roleColumns(in.Body)
			if err != nil {
				return 0, err
			}
			return in.ID, c.Update(ctx, tx, "staff_role", in.ID)
		}, readRole)
	}, auth.AdminOnly)

	rest.Handle(api, http.MethodDelete, "/v1/roles/{id}", "Delete a role that nobody has", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "roles", in.ID, func(tx pgx.Tx) error {
			if err := notAdmin(ctx, tx, in.ID); err != nil {
				return err
			}
			return rest.Changed(tx.Exec(ctx, `DELETE FROM staff_role WHERE id = $1`, in.ID))
		}, readRole)
	}, auth.AdminOnly)
}

func readRole(ctx context.Context, db rest.DB, id int64) (Role, error) {
	return rest.Row[Role](ctx, db, selectRole+` WHERE r.id = $1`, id)
}

func roleColumns(in RoleFields) (*rest.Columns, error) {
	if in.Permissions.Sent && !in.Permissions.Null {
		var err error
		if in.Permissions.Value, err = auth.Complete(in.Permissions.Value); err != nil {
			return nil, rest.Invalid("permissions", "Có quyền không tồn tại. Tải lại trang rồi thử lại.")
		}
	}
	var c rest.Columns
	c.Add("name", in.Name)
	c.Add("description", in.Description)
	c.Add("permissions", in.Permissions)
	return &c, nil
}

// notAdmin keeps the admin role as it is: it may always do everything.
func notAdmin(ctx context.Context, tx pgx.Tx, id int64) error {
	var admin bool
	if err := tx.QueryRow(ctx, `SELECT is_admin FROM staff_role WHERE id = $1`, id).Scan(&admin); err != nil {
		return err
	}
	if admin {
		return rest.Conflict("Vai trò quản trị viên là cố định, không sửa hay xóa được.")
	}
	return nil
}
