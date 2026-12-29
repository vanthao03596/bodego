package catalog

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// Spec is something that customers can read about products but don't choose,
// such as the material. All products share its name, type and values.
type Spec struct {
	ID           int64       `json:"id"`
	Name         string      `json:"name"`
	Type         string      `json:"type" enum:"text,number,choice,choices,boolean" doc:"choices: any number of the values; choice: one."`
	Unit         *string     `json:"unit" doc:"Of a number, such as GB."`
	Filter       bool        `json:"filter" doc:"Whether customers can filter products by it. Not for texts and numbers."`
	Values       []SpecValue `json:"values" nullable:"false" doc:"What there is to choose from, in order."`
	ProductCount int64       `json:"productCount"`
}

// SpecValue is one of the values to choose from.
type SpecValue struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// SpecValueFields is a value to keep, with its ID, or to add.
type SpecValueFields struct {
	ID   int64  `json:"id,omitempty" minimum:"0" doc:"Leave out for a new value."`
	Name string `json:"name" minLength:"1" maxLength:"300"`
}

// SpecFields are the parts of a spec that can be edited.
type SpecFields struct {
	Name   rest.Field[string] `json:"name,omitzero" minLength:"1" maxLength:"100"`
	Type   rest.Field[string] `json:"type,omitzero" enum:"text,number,choice,choices,boolean" doc:"Can't change to one that what products have doesn't fit."`
	Unit   rest.Field[string] `json:"unit,omitzero" maxLength:"20"`
	Filter rest.Field[bool]   `json:"filter,omitzero"`
	Values *[]SpecValueFields `json:"values,omitempty" maxItems:"500" doc:"All of them, in order. One that a product has can't be left out."`
	Seen   rest.Seen          `json:"seen,omitempty"`
}

// SpecGroup is a part of a category's template, such as "Chất liệu & Kiểu dáng".
type SpecGroup struct {
	Name  string         `json:"name" minLength:"1" maxLength:"100"`
	Specs []TemplateSpec `json:"specs" minItems:"1" maxItems:"100" nullable:"false"`
}

// TemplateSpec is a spec that the products of a category have.
type TemplateSpec struct {
	ID        int64 `json:"id" minimum:"1"`
	Needed    bool  `json:"needed" doc:"Staff are reminded to fill it in. Saving works without it."`
	Highlight bool  `json:"highlight" doc:"Customers see it first."`
}

// ProductSpec is what a spec of a product is. Which field has it depends on the
// type of the spec.
type ProductSpec struct {
	ID     int64       `json:"id" doc:"Of the spec."`
	Name   string      `json:"name"`
	Values []SpecValue `json:"values" nullable:"false" doc:"Of a choice."`
	Text   *string     `json:"text"`
	Number *float64    `json:"number"`
	Yes    *bool       `json:"yes"`
}

// ProductSpecFields fills in a spec of a product.
type ProductSpecFields struct {
	ID       int64    `json:"id" minimum:"1" doc:"Of the spec."`
	ValueIDs []int64  `json:"valueIds,omitempty" maxItems:"100"`
	Text     string   `json:"text,omitempty" maxLength:"2000"`
	Number   *float64 `json:"number,omitempty" minimum:"0" maximum:"1000000000000000"`
	Yes      *bool    `json:"yes,omitempty"`
}

// productSpecs are the specs of product "p", as JSON.
const productSpecs = `(SELECT coalesce(json_agg(json_build_object('id', x.id, 'name', x.name, 'values', x.values, 'text', x.text, 'number', x.number, 'yes', x.yes) ORDER BY x.id), '[]') FROM (
	SELECT s.id, s.name, min(x.text) AS text, min(x.number) AS number, bool_and(x.yes) AS yes,
	       coalesce(json_agg(json_build_object('id', v.id, 'name', v.name) ORDER BY v.position, v.id) FILTER (WHERE v.id IS NOT NULL), '[]') AS values
	FROM product_spec x JOIN spec s ON s.id = x.spec_id LEFT JOIN spec_value v ON v.id = x.value_id WHERE x.product_id = p.id GROUP BY s.id) x)`

// categoryGroups is the template of category "c", as JSON.
const categoryGroups = `(SELECT coalesce(json_agg(json_build_object('name', g.name, 'specs', g.specs) ORDER BY g.position), '[]') FROM (
	SELECT x.group_name AS name, min(x.position) AS position,
	       json_agg(json_build_object('id', x.spec_id, 'needed', x.needed, 'highlight', x.highlight) ORDER BY x.position) AS specs
	FROM category_spec x WHERE x.category_id = c.id GROUP BY x.group_name) g)`

// selectSpec has every spec "s" with its values.
const selectSpec = `SELECT s.id, s.name, s.type, s.unit, s.filter,
	(SELECT coalesce(json_agg(json_build_object('id', v.id, 'name', v.name) ORDER BY v.position, v.id), '[]') FROM spec_value v WHERE v.spec_id = s.id) AS values,
	(SELECT count(DISTINCT x.product_id) FROM product_spec x WHERE x.spec_id = s.id) AS product_count FROM spec s`

func registerSpecs(api huma.API, pool *pgxpool.Pool, refresh func(context.Context, pgx.Tx, ...int64) error) {
	read := func(ctx context.Context, db rest.DB, id int64) (Spec, error) {
		return rest.Row[Spec](ctx, db, selectSpec+` WHERE s.id = $1`, id)
	}
	columns := func(in SpecFields) *rest.Columns {
		var c rest.Columns
		c.Add("name", in.Name)
		c.Add("type", in.Type)
		c.Add("unit", in.Unit)
		c.Add("filter", in.Filter)
		return &c
	}
	rest.Handle(api, http.MethodGet, "/v1/specs", "List all specs", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[Spec]], error) {
		// The forms of products and categories need every one of them.
		in.Everything(10_000)
		return rest.Reply(rest.Find[Spec](ctx, pool, *in, rest.List{
			SQL:   selectSpec + ` WHERE strpos(search_text(s.name), search_text(@q)) > 0`,
			Sorts: map[string]string{"": rest.ByText("name"), "name": rest.ByText("name")},
		}))
	}, auth.Needs(auth.ProductsView))
	rest.Handle(api, http.MethodPost, "/v1/specs", "Add a spec", func(ctx context.Context, in *rest.Input[SpecFields]) (*rest.Output[Spec], error) {
		return activity.Save(ctx, pool, "specs", 0, func(tx pgx.Tx) (int64, error) {
			id, err := columns(in.Body).Insert(ctx, tx, "spec")
			if err != nil {
				return 0, err
			}
			return id, saveSpecValues(ctx, tx, id, in.Body.Values)
		}, read)
	}, rest.Created, auth.Needs(auth.ProductsEdit))
	rest.Handle(api, http.MethodPatch, "/v1/specs/{id}", "Change a spec, for all products", func(ctx context.Context, in *rest.Change[SpecFields]) (*rest.Output[Spec], error) {
		return activity.Update(ctx, pool, "specs", "spec", in.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			if err := columns(in.Body).Update(ctx, tx, "spec", in.ID); err != nil {
				return 0, unfit(err)
			}
			if err := saveSpecValues(ctx, tx, in.ID, in.Body.Values); err != nil {
				return 0, err
			}
			// Collections can choose products by its name and values.
			return in.ID, refresh(ctx, tx)
		}, read)
	}, auth.Needs(auth.ProductsEdit))
	rest.Handle(api, http.MethodPost, "/v1/specs/{id}/values", "Add a value to choose from, unless it's there", func(ctx context.Context, in *struct {
		rest.ID
		Body struct {
			Name string `json:"name" minLength:"1" maxLength:"300"`
		}
	}) (*rest.Output[Spec], error) {
		return activity.Update(ctx, pool, "specs", "spec", in.ID.ID, nil, func(tx pgx.Tx) (int64, error) {
			_, err := tx.Exec(ctx, `INSERT INTO spec_value (spec_id, name, position) SELECT $1, $2, coalesce(max(position), 0) + 1 FROM spec_value WHERE spec_id = $1
				ON CONFLICT DO NOTHING`, in.ID.ID, strings.TrimSpace(in.Body.Name))
			return in.ID.ID, err
		}, read)
	}, auth.Needs(auth.ProductsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/specs/{id}", "Delete a spec that no product has", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "specs", in.ID, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM spec WHERE id = $1`, in.ID))
		}, read)
	}, auth.Needs(auth.ProductsDelete))
}

// unfit explains why a spec can't get another type or lose its unit.
func unfit(err error) error {
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.TableName == "product_spec" {
		return rest.Invalid("type", "Đã có sản phẩm điền thông số này, và nội dung đó không hợp với kiểu mới.")
	}
	return err
}

func saveSpecValues(ctx context.Context, tx pgx.Tx, id int64, values *[]SpecValueFields) error {
	if values == nil {
		return nil
	}
	keep := []int64{}
	for _, v := range *values {
		if v.ID != 0 {
			keep = append(keep, v.ID)
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM spec_value WHERE spec_id = $1 AND id <> ALL ($2)`, id, keep); err != nil {
		return err
	}
	for i, v := range *values {
		var err error
		if name := strings.TrimSpace(v.Name); v.ID == 0 {
			_, err = tx.Exec(ctx, `INSERT INTO spec_value (spec_id, name, position) VALUES ($1, $2, $3)`, id, name, i+1)
		} else {
			err = rest.Changed(tx.Exec(ctx, `UPDATE spec_value SET name = $3, position = $4 WHERE spec_id = $1 AND id = $2`, id, v.ID, name, i+1))
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func saveTemplate(ctx context.Context, tx pgx.Tx, categoryID int64, groups *[]SpecGroup) error {
	if groups == nil {
		return nil
	}
	if _, err := tx.Exec(ctx, `DELETE FROM category_spec WHERE category_id = $1`, categoryID); err != nil {
		return err
	}
	position := 0
	names := map[string]bool{}
	for _, g := range *groups {
		name := strings.TrimSpace(g.Name)
		if names[name] {
			return rest.Invalid("groups", "Hai nhóm trùng tên.")
		}
		names[name] = true
		for _, s := range g.Specs {
			position++
			if _, err := tx.Exec(ctx, `INSERT INTO category_spec (category_id, spec_id, group_name, position, needed, highlight) VALUES ($1, $2, $3, $4, $5, $6)`,
				categoryID, s.ID, name, position, s.Needed, s.Highlight); err != nil {
				return err
			}
		}
	}
	return nil
}

// maxSpecValues is how many values a spec can have: what the form of a spec can send.
const maxSpecValues = 500

// saveSpecs makes the product's specs equal to the given ones. Empty ones are left out.
func saveSpecs(ctx context.Context, tx pgx.Tx, productID int64, specs []ProductSpecFields) error {
	if _, err := tx.Exec(ctx, `DELETE FROM product_spec WHERE product_id = $1`, productID); err != nil {
		return err
	}
	for _, s := range specs {
		var kind, name string
		err := tx.QueryRow(ctx, `SELECT type, name FROM spec WHERE id = $1`, s.ID).Scan(&kind, &name)
		if errors.Is(err, pgx.ErrNoRows) {
			return rest.Invalid("specs", "Một thông số không còn nữa. Tải lại trang rồi thử lại.")
		}
		if err != nil {
			return err
		}
		s.Text = strings.TrimSpace(s.Text)
		filled := map[string]bool{"choice": len(s.ValueIDs) > 0, "choices": len(s.ValueIDs) > 0, "text": s.Text != "", "number": s.Number != nil, "boolean": s.Yes != nil}
		others := 0
		for _, is := range []bool{len(s.ValueIDs) > 0, s.Text != "", s.Number != nil, s.Yes != nil} {
			if is {
				others++
			}
		}
		if others == 0 {
			continue
		}
		if !filled[kind] || others > 1 || kind == "choice" && len(s.ValueIDs) > 1 {
			return rest.Invalid("specs", fmt.Sprintf("Kiểu của thông số %s vừa thay đổi. Tải lại trang rồi thử lại.", name))
		}
		if kind != "choice" && kind != "choices" {
			if _, err := tx.Exec(ctx, `INSERT INTO product_spec (product_id, spec_id, type, text, number, yes) VALUES ($1, $2, $3, nullif($4, ''), $5, $6)`,
				productID, s.ID, kind, s.Text, s.Number, s.Yes); err != nil {
				return err
			}
			continue
		}
		added, err := tx.Exec(ctx, `INSERT INTO product_spec (product_id, spec_id, type, value_id) SELECT $1, $2, $3, id FROM spec_value WHERE spec_id = $2 AND id = ANY ($4)`,
			productID, s.ID, kind, s.ValueIDs)
		if err != nil {
			return err
		}
		if added.RowsAffected() != int64(len(s.ValueIDs)) {
			return rest.Invalid("specs", fmt.Sprintf("Một giá trị của thông số %s không còn nữa. Tải lại trang rồi thử lại.", name))
		}
	}
	return nil
}
