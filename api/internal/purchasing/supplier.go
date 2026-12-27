// Package purchasing manages suppliers and what is ordered from them. The goods
// themselves come in through a transfer, see package inventory.
package purchasing

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/activity"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/customer"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
)

// Supplier is a company that the shop buys from.
type Supplier struct {
	ID           int64     `json:"id"`
	Name         string    `json:"name"`
	ContactName  string    `json:"contactName"`
	Phone        string    `json:"phone"`
	Email        string    `json:"email"`
	Address      string    `json:"address"`
	Note         string    `json:"note"`
	PaymentTerms *string   `json:"paymentTerms" enum:"cod,on_receipt,in_advance,net7,net15,net30,net45,net60" doc:"For new orders. Null: not agreed."`
	Active       bool      `json:"active" doc:"New orders can only be from active ones."`
	OrderCount   int64     `json:"orderCount" doc:"Without drafts."`
	CreatedAt    time.Time `json:"createdAt"`
}

// SupplierFields are the parts of a Supplier that can be edited.
type SupplierFields struct {
	Name         rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"200"`
	ContactName  rest.Field[string] `json:"contactName,omitzero" maxLength:"100"`
	Phone        rest.Field[string] `json:"phone,omitzero" maxLength:"30"`
	Email        rest.Field[string] `json:"email,omitzero" maxLength:"200"`
	Address      rest.Field[string] `json:"address,omitzero" maxLength:"500"`
	Note         rest.Field[string] `json:"note,omitzero" maxLength:"2000"`
	PaymentTerms rest.Field[string] `json:"paymentTerms,omitzero" enum:"cod,on_receipt,in_advance,net7,net15,net30,net45,net60"`
	Active       rest.Field[bool]   `json:"active,omitzero"`
	Seen         rest.Seen          `json:"seen,omitempty"`
}

const selectSupplier = `SELECT s.id, s.name, s.contact_name, s.phone, s.email, s.address, s.note, s.payment_terms, s.active, s.created_at,
	(SELECT count(*) FROM purchase_order o WHERE o.supplier_id = s.id AND o.ordered_at IS NOT NULL) AS order_count FROM supplier s`

func readSupplier(ctx context.Context, db rest.DB, id int64) (Supplier, error) {
	return rest.Row[Supplier](ctx, db, selectSupplier+` WHERE s.id = $1`, id)
}

func supplierColumns(in SupplierFields) (*rest.Columns, error) {
	var c rest.Columns
	for _, f := range []struct {
		column string
		field  rest.Field[string]
	}{
		{"name", in.Name}, {"contact_name", in.ContactName}, {"phone", in.Phone}, {"email", in.Email}, {"address", in.Address}, {"note", in.Note},
	} {
		f.field.Value = strings.TrimSpace(f.field.Value)
		if f.column == "name" && f.field.Sent && f.field.Value == "" {
			return nil, rest.Invalid("name", "Nhập tên nhà cung cấp.")
		}
		f.field.Null = false // An empty box is an empty text here.
		c.Add(f.column, f.field)
	}
	if email := strings.TrimSpace(in.Email.Value); email != "" && !customer.ValidEmail(email) {
		return nil, rest.Invalid("email", "Nhập địa chỉ email hợp lệ.")
	}
	c.Add("payment_terms", in.PaymentTerms)
	c.Add("active", in.Active)
	return &c, nil
}

func registerSuppliers(api huma.API, pool *pgxpool.Pool) {
	type listInput struct {
		rest.ListQuery
		Active string `query:"active" enum:"true,false"`
	}
	activity.List(api, pool, "/v1/suppliers", "List suppliers", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[Supplier]], error) {
		return rest.Reply(rest.Find[Supplier](ctx, pool, in.ListQuery, rest.List{
			SQL: selectSupplier + ` WHERE strpos(search_text(concat_ws(' ', s.name, s.contact_name, s.phone, s.email)), search_text(@q)) > 0
				AND (@active = '' OR s.active = (@active = 'true'))`,
			Args:  pgx.NamedArgs{"active": in.Active},
			Sorts: map[string]string{"": rest.ByText("name"), "name": rest.ByText("name"), "orderCount": "order_count", "createdAt": "created_at"},
		}))
	}, auth.Needs(auth.PurchasesView))
	rest.Handle(api, http.MethodGet, "/v1/suppliers/{id}", "Get a supplier", func(ctx context.Context, in *rest.ID) (*rest.Output[Supplier], error) {
		return rest.Reply(readSupplier(ctx, pool, in.ID))
	}, auth.Needs(auth.PurchasesView))
	rest.Handle(api, http.MethodPost, "/v1/suppliers", "Add a supplier", func(ctx context.Context, in *rest.Input[SupplierFields]) (*rest.Output[Supplier], error) {
		return activity.Save(ctx, pool, "suppliers", 0, func(tx pgx.Tx) (int64, error) {
			c, err := supplierColumns(in.Body)
			if err != nil {
				return 0, err
			}
			return c.Insert(ctx, tx, "supplier")
		}, readSupplier)
	}, rest.Created, auth.Needs(auth.PurchasesEdit))
	rest.Handle(api, http.MethodPatch, "/v1/suppliers/{id}", "Change a supplier", func(ctx context.Context, in *rest.Change[SupplierFields]) (*rest.Output[Supplier], error) {
		return activity.Update(ctx, pool, "suppliers", "supplier", in.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			c, err := supplierColumns(in.Body)
			if err != nil {
				return 0, err
			}
			return in.ID, c.Update(ctx, tx, "supplier", in.ID)
		}, readSupplier)
	}, auth.Needs(auth.PurchasesEdit))
	rest.Handle(api, http.MethodDelete, "/v1/suppliers/{id}", "Delete a supplier that nothing was ordered from", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "suppliers", in.ID, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM supplier WHERE id = $1`, in.ID))
		}, readSupplier)
	}, auth.Needs(auth.PurchasesEdit))
}
