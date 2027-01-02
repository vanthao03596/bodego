package order

import (
	"context"
	"encoding/json"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/pricing"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// ManualDiscount is money that staff take off an order while they enter it, without a code.
type ManualDiscount struct {
	Type   string `json:"type" enum:"percentage,fixed"`
	Value  int64  `json:"value" minimum:"1" maximum:"1000000000000000" doc:"An amount, or hundredths of a percent."`
	Reason string `json:"reason" maxLength:"200" required:"false" doc:"For staff only."`
}

// discountJSON reads the ManualDiscount of a cart or a line of one.
func discountJSON(table string) string {
	return strings.ReplaceAll(`CASE WHEN t.discount_value IS NOT NULL THEN
		json_build_object('type', t.discount_type, 'value', t.discount_value, 'reason', coalesce(t.discount_reason, '')) END`, "t.", table+".")
}

// columns are discount_type, discount_value, discount_reason and discount_staff_id.
func (d *ManualDiscount) columns(giver int64) []any {
	if d == nil {
		return []any{nil, nil, nil, nil}
	}
	var reason *string
	if d.Reason != "" {
		reason = &d.Reason
	}
	return []any{d.Type, d.Value, reason, giver}
}

// tidyDiscounts refuses more than 100%.
func (in *Draft) tidyDiscounts() error {
	tidy := func(d *ManualDiscount) error {
		if d == nil {
			return nil
		}
		d.Reason = strings.TrimSpace(d.Reason)
		if d.Type == string(pricing.Percentage) && d.Value > 10_000 {
			return rest.Invalid("discount", msg.EnterDiscount())
		}
		return nil
	}
	for _, line := range in.Lines {
		if err := tidy(line.Discount); err != nil {
			return err
		}
	}
	return tidy(in.Discount)
}

// givers says who gave each discount of a draft.
type givers struct {
	order int64
	lines []int64
}

// discountGivers compares a draft with how it was saved before. A discount that was there already stays from whoever gave
// it, and the others are from who saves the draft now. Someone who may not give any can still go on with a draft that has
// one, as long as it doesn't take off more than it did.
func discountGivers(ctx context.Context, tx pgx.Tx, id string, in Draft) (givers, error) {
	// Lines are the same when only their quantities differ.
	type line struct {
		variant    int64
		properties string
		discount   ManualDiscount
	}
	type saved struct{ quantity, giver int64 }
	me, may := auth.User(ctx).ID, auth.Can(ctx, auth.OrdersDiscount)
	out := givers{order: me, lines: make([]int64, len(in.Lines))}

	var onOrder *ManualDiscount
	var giver int64
	// Two people can have the same draft open.
	err := tx.QueryRow(ctx, `SELECT `+discountJSON("cart")+`, coalesce(discount_staff_id, 0) FROM cart WHERE id = $1 FOR UPDATE`, id).Scan(&onOrder, &giver)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return out, err
	}
	same := onOrder != nil && in.Discount != nil && *onOrder == *in.Discount
	if same {
		out.order = giver
	}
	before := map[line]saved{}
	rows, err := tx.Query(ctx, `SELECT variant_id, properties, quantity, `+discountJSON("cart_line")+`, coalesce(discount_staff_id, 0) FROM cart_line WHERE cart_id = $1`, id)
	if err != nil {
		return out, err
	}
	key := func(variant int64, properties map[string]any, discount *ManualDiscount) line {
		l := line{variant: variant}
		if len(properties) > 0 {
			text, _ := json.Marshal(properties)
			l.properties = string(text)
		}
		if discount != nil {
			l.discount = *discount
		}
		return l
	}
	var variant, quantity int64
	var properties map[string]any
	var discount *ManualDiscount
	if _, err := pgx.ForEachRow(rows, []any{&variant, &properties, &quantity, &discount, &giver}, func() error {
		before[key(variant, properties, discount)] = saved{quantity, giver}
		properties, discount = nil, nil
		return nil
	}); err != nil {
		return out, err
	}

	refused := rest.Forbidden(msg.RoleCantDiscount())
	now := map[line]int64{}
	more := false
	for i, l := range in.Lines {
		k := key(l.VariantID, l.Properties, l.Discount)
		now[k] += int64(l.Quantity)
		old := before[k]
		grew := now[k] > old.quantity
		more = more || grew
		if l.Discount == nil {
			continue
		}
		if grew && !may {
			return out, refused
		}
		if out.lines[i] = old.giver; old.giver == 0 {
			out.lines[i] = me
		}
	}
	if in.Discount != nil && !may && (!same || more && in.Discount.Type == string(pricing.Percentage)) {
		return out, refused
	}
	return out, nil
}
