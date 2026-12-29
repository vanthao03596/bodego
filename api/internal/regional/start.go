package regional

import (
	"context"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// noProducts is whether nothing depends on these names yet, as SQL: a color belongs to the products that have
// an option value with its name.
const noProducts = `NOT EXISTS (SELECT 1 FROM product)`

// started is what the migrations put into every new shop. The messages have the same words as they do in Vietnamese.
var started = []struct{ table, column, where, messages string }{
	{"staff_role", "name", "true", "start_role_"},
	{"staff_role", "description", "true", "start_description_"},
	{"color", "name", noProducts, "start_color_"},
	{"spec", "name", noProducts, "start_spec_"},
	{"spec_value", "name", noProducts, "start_value_"},
}

// startIn puts what a new shop starts with into its language, except for what the shop has changed.
func startIn(ctx context.Context, tx pgx.Tx, to text.Language) error {
	var from text.Language
	if err := tx.QueryRow(ctx, `SELECT language FROM regional_setting`).Scan(&from); err != nil || from == to {
		return err
	}
	for _, s := range started {
		var old, own []string
		for _, m := range text.StartingWith(s.messages) {
			old, own = append(old, m.In(from)), append(own, m.In(to))
		}
		if _, err := tx.Exec(ctx, fmt.Sprintf(`UPDATE %[1]s t SET %[2]s = w.own FROM unnest($1::text[], $2::text[]) w (old, own)
			WHERE t.%[2]s = w.old AND %[3]s AND NOT EXISTS (SELECT 1 FROM %[1]s o WHERE o.id <> t.id AND color_key(o.%[2]s) = color_key(w.own))`,
			s.table, s.column, s.where), old, own); err != nil {
			return err
		}
	}
	return nil
}
