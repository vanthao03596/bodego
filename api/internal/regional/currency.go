package regional

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// inUse is whether another currency would make what happened wrong, as SQL.
const inUse = `(EXISTS (SELECT 1 FROM orders) OR EXISTS (SELECT 1 FROM purchase_order) OR EXISTS (SELECT 1 FROM bank_transfer))`

// amounts are the columns that can have an amount before the currency is inUse. TestAmountsAreComplete fails when
// one is missing.
var amounts = []struct{ table, column, where string }{
	{"cart", "discount_value", "discount_type = 'fixed'"},
	{"cart_line", "discount_value", "discount_type = 'fixed'"},
	{"collection_condition", "value", "field = 'price'"}, // As text.
	{"discount", "value", "value_type = 'fixed'"},
	{"discount", "min_subtotal", "true"},
	{"discount", "max_shipping_price", "true"},
	{"discount", "max_discount", "true"},
	{"inventory_cost_change", "cost_before", "true"},
	{"inventory_item", "unit_cost", "true"},
	{"price_list_price", "price", "true"},
	{"product_variant", "price", "true"},
	{"product_variant", "compare_at_price", "true"},
	{"shipping_method", "free_from", "true"},
	{"shipping_rate", "price", "true"},
	{"shipping_rate", "from_value", "method_id IN (SELECT id FROM shipping_method WHERE rate_basis = 'subtotal')"}, // Or it's a weight.
	{"transfer_receipt_line", "cost_before", "true"},
	{"transfer_receipt_line", "cost_after", "true"},
}

// changeCurrency makes every price one in another currency, with the number that people typed: 150000 VND
// becomes 150000.00 SGD, not 1500.00. Nothing is converted, since the shop decides on its prices.
func changeCurrency(ctx context.Context, tx pgx.Tx, to string) error {
	// No order or money may come in between.
	if _, err := tx.Exec(ctx, `LOCK TABLE cart, orders, purchase_order, bank_transfer IN EXCLUSIVE MODE`); err != nil {
		return err
	}
	var from string
	var fixed bool
	if err := tx.QueryRow(ctx, `SELECT currency, `+inUse+` FROM regional_setting`).Scan(&from, &fixed); err != nil || from == to {
		return err
	}
	if fixed {
		return rest.Invalid("currency", msg.CurrencyIsFixed())
	}
	if !country.Uses(to) {
		return rest.Invalid("currency", msg.CurrencyNotSupported())
	}
	if more := country.Digits(to) - country.Digits(from); more != 0 {
		for _, a := range amounts {
			if _, err := tx.Exec(ctx, fmt.Sprintf(`UPDATE %s SET %s = round(%[2]s::numeric * 10::numeric ^ $1) WHERE %[3]s`, a.table, a.column, a.where), more); err != nil {
				// Steps from $10.20 and from $10.40 would both be from ¥10.
				var pg *pgconn.PgError
				if errors.As(err, &pg) && pg.ConstraintName == "shipping_rate_pkey" {
					return rest.Invalid("currency", msg.CurrencyBreaksShippingRates())
				}
				return err
			}
		}
		// A trigger noted that every product costs something else now. It doesn't.
		if _, err := tx.Exec(ctx, `DELETE FROM inventory_cost_change WHERE created_at = now()`); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE activity SET currency = $1 WHERE currency IS NULL`, from); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE price_list SET currency = $1`, to); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE cart SET currency = $1`, to)
	return err
}
