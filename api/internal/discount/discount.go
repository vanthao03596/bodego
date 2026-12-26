// Package discount manages discount codes and automatic discounts. How they are
// applied to a cart is decided by the pricing package.
package discount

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
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
	"github.com/vanthao03596/tanstack-admin/api/internal/store"
)

// Row is a discount in the list.
type Row struct {
	ID        int64      `json:"id"`
	Title     string     `json:"title"`
	Method    string     `json:"method" enum:"code,automatic"`
	Kind      string     `json:"kind" enum:"amount_off_products,amount_off_order,buy_x_get_y,free_shipping"`
	ValueType string     `json:"valueType" enum:"percentage,fixed"`
	Value     int64      `json:"value"`
	Status    string     `json:"status" enum:"scheduled,active,expired"`
	CodeCount int64      `json:"codeCount"`
	UsedCount int64      `json:"usedCount"`
	StartsAt  time.Time  `json:"startsAt"`
	EndsAt    *time.Time `json:"endsAt"`
}

// Target is a product, variant or collection that a discount refers to.
type Target struct {
	Type  string `json:"type" enum:"product,variant,collection"`
	ID    int64  `json:"id" minimum:"1"`
	Label string `json:"label" required:"false" doc:"Set by the server."`
}

// Discount has everything the edit page needs.
type Discount struct {
	ID               int64      `json:"id"`
	Title            string     `json:"title"`
	Method           string     `json:"method" enum:"code,automatic"`
	Kind             string     `json:"kind" enum:"amount_off_products,amount_off_order,buy_x_get_y,free_shipping"`
	ValueType        string     `json:"valueType" enum:"percentage,fixed"`
	Value            int64      `json:"value" doc:"Basis points for a percentage (1000 = 10%), otherwise an amount."`
	PerItem          bool       `json:"perItem"`
	MaxShippingPrice *int64     `json:"maxShippingPrice"`
	MinSubtotal      *int64     `json:"minSubtotal"`
	MinQuantity      *int64     `json:"minQuantity"`
	BuysQuantity     *int64     `json:"buysQuantity"`
	GetsQuantity     *int64     `json:"getsQuantity"`
	UsesPerOrder     *int64     `json:"usesPerOrder"`
	BuysAll          bool       `json:"buysAll"`
	GetsAll          bool       `json:"getsAll"`
	UsageLimit       *int64     `json:"usageLimit"`
	OncePerCustomer  bool       `json:"oncePerCustomer"`
	CombinesProduct  bool       `json:"combinesProduct"`
	CombinesOrder    bool       `json:"combinesOrder"`
	CombinesShipping bool       `json:"combinesShipping"`
	StartsAt         time.Time  `json:"startsAt"`
	EndsAt           *time.Time `json:"endsAt"`
	Status           string     `json:"status" enum:"scheduled,active,expired"`
	UsedCount        int64      `json:"usedCount"`
	Codes            []string   `json:"codes" nullable:"false"`
	Buys             []Target   `json:"buys" nullable:"false"`
	Gets             []Target   `json:"gets" nullable:"false"`
	GroupIDs         []int64    `json:"groupIds" nullable:"false" doc:"Empty means every customer."`
}

// Fields are the parts of a discount that can be edited.
type Fields struct {
	Title            rest.Field[string]    `json:"title,omitzero" minLength:"1" maxLength:"200"`
	Method           rest.Field[string]    `json:"method,omitzero" enum:"code,automatic"`
	Kind             rest.Field[string]    `json:"kind,omitzero" enum:"amount_off_products,amount_off_order,buy_x_get_y,free_shipping"`
	ValueType        rest.Field[string]    `json:"valueType,omitzero" enum:"percentage,fixed"`
	Value            rest.Field[int64]     `json:"value,omitzero" minimum:"0"`
	PerItem          rest.Field[bool]      `json:"perItem,omitzero"`
	MaxShippingPrice rest.Field[int64]     `json:"maxShippingPrice,omitzero" minimum:"0"`
	MinSubtotal      rest.Field[int64]     `json:"minSubtotal,omitzero" minimum:"0"`
	MinQuantity      rest.Field[int64]     `json:"minQuantity,omitzero" minimum:"1"`
	BuysQuantity     rest.Field[int64]     `json:"buysQuantity,omitzero" minimum:"1"`
	GetsQuantity     rest.Field[int64]     `json:"getsQuantity,omitzero" minimum:"1"`
	UsesPerOrder     rest.Field[int64]     `json:"usesPerOrder,omitzero" minimum:"1"`
	BuysAll          rest.Field[bool]      `json:"buysAll,omitzero"`
	GetsAll          rest.Field[bool]      `json:"getsAll,omitzero"`
	UsageLimit       rest.Field[int64]     `json:"usageLimit,omitzero" minimum:"1"`
	OncePerCustomer  rest.Field[bool]      `json:"oncePerCustomer,omitzero"`
	CombinesProduct  rest.Field[bool]      `json:"combinesProduct,omitzero"`
	CombinesOrder    rest.Field[bool]      `json:"combinesOrder,omitzero"`
	CombinesShipping rest.Field[bool]      `json:"combinesShipping,omitzero"`
	StartsAt         rest.Field[time.Time] `json:"startsAt,omitzero"`
	EndsAt           rest.Field[time.Time] `json:"endsAt,omitzero"`
	Codes            *[]string             `json:"codes,omitempty" maxItems:"1000"`
	Buys             *[]Target             `json:"buys,omitempty" maxItems:"500"`
	Gets             *[]Target             `json:"gets,omitempty" maxItems:"500"`
	GroupIDs         *[]int64              `json:"groupIds,omitempty" maxItems:"100"`
}

const (
	status = `CASE WHEN d.starts_at > now() THEN 'scheduled' WHEN d.ends_at <= now() THEN 'expired' ELSE 'active' END`
	used   = `(SELECT count(*) FROM discount_redemption r WHERE r.discount_id = d.id)`
)

func read(ctx context.Context, db rest.DB, id int64) (Discount, error) {
	targets := func(role string) string {
		return `(SELECT coalesce(json_agg(json_build_object(
			'type', CASE WHEN t.product_id IS NOT NULL THEN 'product' WHEN t.variant_id IS NOT NULL THEN 'variant' ELSE 'collection' END,
			'id', coalesce(t.product_id, t.variant_id, t.collection_id),
			'label', coalesce(p.title, vp.title || ' / ' || v.title, c.title)) ORDER BY t.id), '[]')
			FROM discount_target t LEFT JOIN product p ON p.id = t.product_id LEFT JOIN product_variant v ON v.id = t.variant_id
			LEFT JOIN product vp ON vp.id = v.product_id LEFT JOIN collection c ON c.id = t.collection_id
			WHERE t.discount_id = d.id AND t.role = '` + role + `')`
	}
	return rest.Row[Discount](ctx, db, `
		SELECT d.id, d.title, d.method, d.kind, d.value_type, d.value, d.per_item, d.max_shipping_price, d.min_subtotal, d.min_quantity,
		       d.buys_quantity, d.gets_quantity, d.uses_per_order, d.buys_all, d.gets_all, d.usage_limit, d.once_per_customer,
		       d.combines_product, d.combines_order, d.combines_shipping, d.starts_at, d.ends_at,
		       `+status+` AS status, `+used+` AS used_count,
		       ARRAY(SELECT code FROM discount_code WHERE discount_id = d.id ORDER BY id) AS codes,
		       ARRAY(SELECT group_id FROM discount_customer_group WHERE discount_id = d.id ORDER BY 1) AS group_ids,
		       `+targets("buys")+` AS buys, `+targets("gets")+` AS gets
		FROM discount d WHERE d.id = $1`, id)
}

func columns(in Fields) *rest.Columns {
	var c rest.Columns
	c.Add("title", in.Title)
	c.Add("method", in.Method)
	c.Add("kind", in.Kind)
	if in.Kind.Sent { // The class follows from the kind.
		class := "product"
		switch in.Kind.Value {
		case "amount_off_order":
			class = "order"
		case "free_shipping":
			class = "shipping"
		}
		c.Put("class", class)
	}
	c.Add("value_type", in.ValueType)
	c.Add("value", in.Value)
	c.Add("per_item", in.PerItem)
	c.Add("max_shipping_price", in.MaxShippingPrice)
	c.Add("min_subtotal", in.MinSubtotal)
	c.Add("min_quantity", in.MinQuantity)
	c.Add("buys_quantity", in.BuysQuantity)
	c.Add("gets_quantity", in.GetsQuantity)
	c.Add("uses_per_order", in.UsesPerOrder)
	c.Add("buys_all", in.BuysAll)
	c.Add("gets_all", in.GetsAll)
	c.Add("usage_limit", in.UsageLimit)
	c.Add("once_per_customer", in.OncePerCustomer)
	c.Add("combines_product", in.CombinesProduct)
	c.Add("combines_order", in.CombinesOrder)
	c.Add("combines_shipping", in.CombinesShipping)
	c.Add("starts_at", in.StartsAt)
	c.Add("ends_at", in.EndsAt)
	return &c
}

func saveParts(ctx context.Context, tx pgx.Tx, id int64, in Fields) error {
	if in.Codes != nil {
		codes, seen := []string{}, map[string]bool{}
		for _, code := range *in.Codes {
			code = strings.TrimSpace(code)
			if code == "" || len(code) > 60 || strings.ContainsAny(code, " \t\n") {
				return rest.Invalid("codes", "Mã không được có khoảng trắng và dài tối đa 60 ký tự.")
			}
			if key := strings.ToLower(code); !seen[key] {
				seen[key] = true
				codes = append(codes, code)
			}
		}
		if _, err := tx.Exec(ctx, `DELETE FROM discount_code WHERE discount_id = $1 AND code <> ALL ($2)`, id, codes); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO discount_code (discount_id, code)
			SELECT $1, c FROM unnest($2::text[]) c WHERE NOT EXISTS (SELECT 1 FROM discount_code WHERE discount_id = $1 AND code = c)`, id, codes); err != nil {
			return err
		}
	}
	for role, targets := range map[string]*[]Target{"buys": in.Buys, "gets": in.Gets} {
		if targets == nil {
			continue
		}
		if _, err := tx.Exec(ctx, `DELETE FROM discount_target WHERE discount_id = $1 AND role = $2`, id, role); err != nil {
			return err
		}
		for _, t := range *targets {
			if _, err := tx.Exec(ctx, `INSERT INTO discount_target (discount_id, role, product_id, variant_id, collection_id)
				VALUES ($1, $2, CASE $3 WHEN 'product' THEN $4::bigint END, CASE $3 WHEN 'variant' THEN $4 END, CASE $3::text WHEN 'collection' THEN $4 END)`,
				id, role, t.Type, t.ID); err != nil {
				return err
			}
		}
	}
	if in.GroupIDs != nil {
		if _, err := tx.Exec(ctx, `DELETE FROM discount_customer_group WHERE discount_id = $1`, id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO discount_customer_group (discount_id, group_id) SELECT DISTINCT $1::bigint, g FROM unnest($2::bigint[]) g`, id, *in.GroupIDs); err != nil {
			return err
		}
	}
	return check(ctx, tx, id)
}

// check refuses a discount that is complete in the database but could never
// apply, or that would push another one out.
func check(ctx context.Context, tx pgx.Tx, id int64) error {
	d, err := read(ctx, tx, id)
	if err != nil {
		return err
	}
	switch {
	case d.Method == "code" && len(d.Codes) == 0:
		return rest.Invalid("codes", "Thêm ít nhất một mã.")
	case d.Method == "automatic" && len(d.Codes) > 0:
		return rest.Invalid("codes", "Khuyến mãi tự động không có mã.")
	case d.Kind != "free_shipping" && d.Value == 0:
		return rest.Invalid("value", "Nhập mức giảm.")
	case d.ValueType == "percentage" && d.Value > 10_000:
		return rest.Invalid("value", "Nhập tối đa 100%.")
	case d.Kind == "buy_x_get_y" && (d.BuysQuantity == nil || d.GetsQuantity == nil):
		return rest.Invalid("buysQuantity", "Nhập số lượng phải mua và số lượng được nhận.")
	case d.Kind == "buy_x_get_y" && !d.BuysAll && len(d.Buys) == 0:
		return rest.Invalid("buys", "Chọn sản phẩm khách phải mua.")
	case (d.Kind == "buy_x_get_y" || d.Kind == "amount_off_products") && !d.GetsAll && len(d.Gets) == 0:
		return rest.Invalid("gets", "Chọn sản phẩm được giảm giá.")
	case d.EndsAt != nil && !d.EndsAt.After(d.StartsAt):
		return rest.Invalid("endsAt", "Thời điểm kết thúc phải sau thời điểm bắt đầu.")
	}
	if d.Method == "automatic" && d.Status != "expired" {
		var others int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM discount WHERE method = 'automatic' AND id <> $1 AND (ends_at IS NULL OR ends_at > now())`, id).Scan(&others); err != nil {
			return err
		}
		if others >= store.MaxAutomatic {
			return rest.Invalid("method", "Đã có 25 khuyến mãi tự động. Hãy kết thúc bớt một khuyến mãi trước.")
		}
	}
	return nil
}

// Register adds the discount routes.
func Register(api huma.API, pool *pgxpool.Pool) {
	type listInput struct {
		rest.ListQuery
		Status []string `query:"status,explode" enum:"scheduled,active,expired"`
		Method string   `query:"method" enum:"code,automatic"`
	}
	activity.List(api, pool, "/v1/discounts", "List discounts", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[Row]], error) {
		return rest.Reply(rest.Find[Row](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT d.id, d.title, d.method, d.kind, d.value_type, d.value, d.starts_at, d.ends_at, ` + status + ` AS status, ` + used + ` AS used_count,
				(SELECT count(*) FROM discount_code k WHERE k.discount_id = d.id) AS code_count
				FROM discount d
				WHERE (strpos(search_text(d.title), search_text(@q)) > 0 OR EXISTS (SELECT 1 FROM discount_code k WHERE k.discount_id = d.id AND strpos(search_text(k.code), search_text(@q)) > 0))
				AND (@method = '' OR d.method = @method) AND (cardinality(@status::text[]) = 0 OR ` + status + ` = ANY (@status))`,
			Args:  pgx.NamedArgs{"method": in.Method, "status": append([]string{}, in.Status...)},
			Sorts: map[string]string{"": "starts_at", "title": rest.ByText("title"), "startsAt": "starts_at", "usedCount": "used_count"},
		}))
	}, auth.Needs(auth.DiscountsView))
	rest.Handle(api, http.MethodGet, "/v1/discounts/{id}", "Get a discount", func(ctx context.Context, in *rest.ID) (*rest.Output[Discount], error) {
		return rest.Reply(read(ctx, pool, in.ID))
	}, auth.Needs(auth.DiscountsView))
	type searchInput struct {
		Q string `query:"q" maxLength:"100"`
	}
	rest.Handle(api, http.MethodGet, "/v1/discount-targets", "Search products, variants and collections", func(ctx context.Context, in *searchInput) (*rest.Output[[]Target], error) {
		return rest.Reply(rest.Rows[Target](ctx, pool, `
			(SELECT 'collection' AS type, id, title AS label FROM collection WHERE strpos(search_text(title), search_text($1)) > 0 ORDER BY title COLLATE "vi-x-icu", id LIMIT 5)
			UNION ALL
			(SELECT 'product', id, title FROM product WHERE status <> 'archived' AND strpos(search_text(title), search_text($1)) > 0 ORDER BY title COLLATE "vi-x-icu", id LIMIT 10)
			UNION ALL
			(SELECT 'variant', v.id, p.title || ' / ' || v.title FROM product_variant v JOIN product p ON p.id = v.product_id
			 JOIN inventory_item i ON i.id = v.inventory_item_id
			 WHERE $1 <> '' AND p.status <> 'archived' AND strpos(search_text(concat_ws(' ', p.title, v.title, i.sku)), search_text($1)) > 0
			 AND EXISTS (SELECT 1 FROM product_option o WHERE o.product_id = p.id) ORDER BY p.title COLLATE "vi-x-icu", v.position, v.id LIMIT 10)`, in.Q))
	}, auth.Needs(auth.DiscountsView))
	rest.Handle(api, http.MethodPost, "/v1/discounts", "Add a discount", func(ctx context.Context, in *rest.Input[Fields]) (*rest.Output[Discount], error) {
		return activity.Save(ctx, pool, "discounts", 0, func(tx pgx.Tx) (int64, error) {
			id, err := columns(in.Body).Insert(ctx, tx, "discount")
			if err != nil {
				return 0, err
			}
			return id, saveParts(ctx, tx, id, in.Body)
		}, read)
	}, rest.Created, auth.Needs(auth.DiscountsEdit))
	rest.Handle(api, http.MethodPatch, "/v1/discounts/{id}", "Change a discount", func(ctx context.Context, in *rest.Change[Fields]) (*rest.Output[Discount], error) {
		return activity.Save(ctx, pool, "discounts", in.ID, func(tx pgx.Tx) (int64, error) {
			// Orders that are using it right now finish first, so they are counted below.
			if _, err := tx.Exec(ctx, `SELECT 1 FROM discount WHERE id = $1 FOR UPDATE`, in.ID); err != nil {
				return 0, err
			}
			if err := columns(in.Body).Update(ctx, tx, "discount", in.ID); err != nil {
				return 0, err
			}
			// Without a limit place_order doesn't keep this number, so a new limit has to count the earlier uses.
			if _, err := tx.Exec(ctx, `UPDATE discount d SET used_count = `+used+` WHERE d.id = $1`, in.ID); err != nil {
				return 0, err
			}
			return in.ID, saveParts(ctx, tx, in.ID, in.Body)
		}, read)
	}, auth.Needs(auth.DiscountsEdit))
	rest.Handle(api, http.MethodPost, "/v1/discounts/{id}/end", "End a discount now", func(ctx context.Context, in *rest.ID) (*rest.Output[Discount], error) {
		return activity.Save(ctx, pool, "discounts", in.ID, func(tx pgx.Tx) (int64, error) {
			// One that hasn't started yet would end before its start, which isn't allowed.
			tag, err := tx.Exec(ctx, `UPDATE discount SET starts_at = least(starts_at, now() - interval '1 second'), ends_at = now()
				WHERE id = $1 AND (ends_at IS NULL OR ends_at > now())`, in.ID)
			if err == nil && tag.RowsAffected() == 0 {
				_, err = read(ctx, tx, in.ID) // Already over, or a 404.
			}
			return in.ID, err
		}, read)
	}, auth.Needs(auth.DiscountsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/discounts/{id}", "Delete an unused discount", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "discounts", in.ID, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM discount WHERE id = $1`, in.ID))
		}, read)
	}, auth.Needs(auth.DiscountsEdit))
}
