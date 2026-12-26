// Package staff manages who may use the admin panel. Only admins can.
package staff

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Member is someone on the staff list.
type Member struct {
	ID        int64     `json:"id"`
	Name      string    `json:"name"`
	Email     string    `json:"email"`
	Role      string    `json:"role" enum:"admin,editor,viewer"`
	Status    string    `json:"status" enum:"active,invited,disabled"`
	CreatedAt time.Time `json:"createdAt"`
}

// MemberFields are the parts of a Member that can be edited.
type MemberFields struct {
	Name   rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"80"`
	Email  rest.Field[string] `json:"email,omitzero" format:"email" maxLength:"200"`
	Role   rest.Field[string] `json:"role,omitzero" enum:"admin,editor,viewer"`
	Status rest.Field[string] `json:"status,omitzero" enum:"active,invited,disabled"`
}

const selectMember = `SELECT id, name, email, role, status, created_at FROM users`

func read(ctx context.Context, db rest.DB, id int64) (Member, error) {
	return rest.Row[Member](ctx, db, selectMember+` WHERE id = $1`, id)
}

// Register adds the staff routes.
func Register(api huma.API, pool *pgxpool.Pool) {
	type listInput struct {
		rest.ListQuery
		Role   string   `query:"role" enum:"admin,editor,viewer"`
		Status []string `query:"status,explode" enum:"active,invited,disabled"`
	}
	rest.Handle(api, http.MethodGet, "/v1/users", "List staff", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[Member]], error) {
		return rest.Reply(rest.Find[Member](ctx, pool, in.ListQuery, rest.List{
			SQL: selectMember + ` WHERE strpos(search_text(name || ' ' || email), search_text(@q)) > 0
				AND (@role = '' OR role = @role) AND (cardinality(@status::text[]) = 0 OR status = ANY (@status))`,
			Args:  pgx.NamedArgs{"role": in.Role, "status": append([]string{}, in.Status...)},
			Sorts: map[string]string{"": rest.ByText("name"), "name": rest.ByText("name"), "email": "email", "createdAt": "created_at"},
		}))
	}, auth.AdminOnly)

	rest.Handle(api, http.MethodGet, "/v1/users/{id}", "Get a staff member", func(ctx context.Context, in *rest.ID) (*rest.Output[Member], error) {
		return rest.Reply(read(ctx, pool, in.ID))
	}, auth.AdminOnly)

	rest.Handle(api, http.MethodPost, "/v1/users", "Add a staff member", func(ctx context.Context, in *rest.Input[MemberFields]) (*rest.Output[Member], error) {
		return rest.Save(ctx, pool, func(tx pgx.Tx) (int64, error) {
			return columns(in.Body).Insert(ctx, tx, "users")
		}, read)
	}, auth.AdminOnly, rest.Created)

	rest.Handle(api, http.MethodPatch, "/v1/users/{id}", "Change a staff member", func(ctx context.Context, in *rest.Change[MemberFields]) (*rest.Output[Member], error) {
		return rest.Save(ctx, pool, func(tx pgx.Tx) (int64, error) {
			if err := columns(in.Body).Update(ctx, tx, "users", in.ID); err != nil {
				return 0, err
			}
			return in.ID, keepAnAdmin(ctx, tx)
		}, read)
	}, auth.AdminOnly)

	rest.Handle(api, http.MethodDelete, "/v1/users/{id}", "Remove a staff member", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		if in.ID == auth.User(ctx).ID {
			return nil, rest.Conflict("Bạn không thể tự xóa mình. Hãy nhờ quản trị viên khác.")
		}
		return nil, pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			if err := rest.Changed(tx.Exec(ctx, `DELETE FROM users WHERE id = $1`, in.ID)); err != nil {
				return err
			}
			return keepAnAdmin(ctx, tx)
		})
	}, auth.AdminOnly)
}

func columns(in MemberFields) *rest.Columns {
	var c rest.Columns
	c.Add("name", in.Name)
	c.Add("email", in.Email)
	c.Add("role", in.Role)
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
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM users WHERE role = 'admin' AND status = 'active')`).Scan(&left)
	if err == nil && !left {
		return rest.Conflict("Cần có ít nhất một quản trị viên đang hoạt động.")
	}
	return err
}
