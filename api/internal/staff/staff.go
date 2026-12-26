// Package staff manages who may use the admin panel. Only admins can.
package staff

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/activity"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Member is someone on the staff list.
type Member struct {
	ID        int64     `json:"id"`
	Name      string    `json:"name"`
	Email     string    `json:"email"`
	RoleID    int64     `json:"roleId"`
	Role      string    `json:"role" doc:"The role's name."`
	Admin     bool      `json:"admin"`
	Status    string    `json:"status" enum:"active,invited,disabled"`
	CreatedAt time.Time `json:"createdAt"`
}

// MemberFields are the parts of a Member that can be edited.
type MemberFields struct {
	Name   rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"80"`
	Email  rest.Field[string] `json:"email,omitzero" format:"email" maxLength:"200"`
	RoleID rest.Field[int64]  `json:"roleId,omitzero" minimum:"1"`
	Status rest.Field[string] `json:"status,omitzero" enum:"active,invited,disabled"`
}

const selectMember = `SELECT u.id, u.name, u.email, u.role_id, r.name AS role, r.is_admin AS admin, u.status, u.created_at FROM users u JOIN staff_role r ON r.id = u.role_id`

func read(ctx context.Context, db rest.DB, id int64) (Member, error) {
	return rest.Row[Member](ctx, db, selectMember+` WHERE u.id = $1`, id)
}

// Register adds the staff routes.
func Register(api huma.API, pool *pgxpool.Pool) {
	registerRoles(api, pool)

	type listInput struct {
		rest.ListQuery
		RoleID int64    `query:"roleId" minimum:"0"`
		Status []string `query:"status,explode" enum:"active,invited,disabled"`
	}
	activity.List(api, pool, "/v1/users", "List staff", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[Member]], error) {
		return rest.Reply(rest.Find[Member](ctx, pool, in.ListQuery, rest.List{
			SQL: selectMember + ` WHERE strpos(search_text(u.name || ' ' || u.email), search_text(@q)) > 0
				AND (@role = 0 OR u.role_id = @role) AND (cardinality(@status::text[]) = 0 OR u.status = ANY (@status))`,
			Args:  pgx.NamedArgs{"role": in.RoleID, "status": append([]string{}, in.Status...)},
			Sorts: map[string]string{"": rest.ByText("name"), "name": rest.ByText("name"), "email": "email", "createdAt": "created_at"},
		}))
	}, auth.AdminOnly)

	rest.Handle(api, http.MethodGet, "/v1/users/{id}", "Get a staff member", func(ctx context.Context, in *rest.ID) (*rest.Output[Member], error) {
		return rest.Reply(read(ctx, pool, in.ID))
	}, auth.AdminOnly)

	rest.Handle(api, http.MethodPost, "/v1/users", "Add a staff member", func(ctx context.Context, in *rest.Input[MemberFields]) (*rest.Output[Member], error) {
		return activity.Save(ctx, pool, "users", 0, func(tx pgx.Tx) (int64, error) {
			return columns(in.Body).Insert(ctx, tx, "users")
		}, read)
	}, auth.AdminOnly, rest.Created)

	rest.Handle(api, http.MethodPatch, "/v1/users/{id}", "Change a staff member", func(ctx context.Context, in *rest.Change[MemberFields]) (*rest.Output[Member], error) {
		return activity.Save(ctx, pool, "users", in.ID, func(tx pgx.Tx) (int64, error) {
			var email string
			if err := tx.QueryRow(ctx, `SELECT email FROM users WHERE id = $1 FOR UPDATE`, in.ID).Scan(&email); err != nil {
				return 0, err
			}
			if err := columns(in.Body).Update(ctx, tx, "users", in.ID); err != nil {
				return 0, err
			}
			if err := endAccess(ctx, tx, in.ID, email); err != nil {
				return 0, err
			}
			return in.ID, keepAnAdmin(ctx, tx)
		}, read)
	}, auth.AdminOnly)

	rest.Handle(api, http.MethodDelete, "/v1/users/{id}", "Remove a staff member", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		if in.ID == auth.User(ctx).ID {
			return nil, rest.Conflict("Bạn không thể tự xóa mình. Hãy nhờ quản trị viên khác.")
		}
		return activity.Delete(ctx, pool, "users", in.ID, func(tx pgx.Tx) error {
			if err := rest.Changed(tx.Exec(ctx, `DELETE FROM users WHERE id = $1`, in.ID)); err != nil {
				return err
			}
			return keepAnAdmin(ctx, tx)
		}, read)
	}, auth.AdminOnly)
}

// endAccess signs someone out for good when they may no longer log in. With
// another email address than before, the account is for whoever has that one:
// it lets go of the identity that used it, and waits for a first login.
func endAccess(ctx context.Context, tx pgx.Tx, id int64, emailBefore string) error {
	if _, err := tx.Exec(ctx, `UPDATE users SET issuer = NULL, subject = NULL, status = CASE status WHEN 'active' THEN 'invited' ELSE status END
		WHERE id = $1 AND lower(email) <> lower($2)`, id, emailBefore); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `DELETE FROM sessions s USING users u WHERE u.id = $1 AND s.user_id = u.id AND u.status <> 'active'`, id)
	return err
}

func columns(in MemberFields) *rest.Columns {
	var c rest.Columns
	c.Add("name", in.Name)
	c.Add("email", in.Email)
	c.Add("role_id", in.RoleID)
	c.Add("status", in.Status)
	return &c
}

// keepAnAdmin stops a change that would lock everyone out. The advisory lock
// makes two admins who demote each other at the same time take turns.
func keepAnAdmin(ctx context.Context, tx pgx.Tx) error {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('users.admin'))`); err != nil {
		return err
	}
	var left bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users u JOIN staff_role r ON r.id = u.role_id WHERE r.is_admin AND u.status = 'active')`).Scan(&left)
	if err == nil && !left {
		return rest.Conflict("Cần có ít nhất một quản trị viên đang hoạt động.")
	}
	return err
}
