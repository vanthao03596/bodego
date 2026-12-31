package regional

import (
	"slices"
	"strings"
	"testing"

	"github.com/vanthao03596/bodego/api/internal/postgres/pgtest"
	"github.com/vanthao03596/bodego/api/internal/rest"
)

// A new column with an amount has to be in amounts, or in a table that is empty until the currency is inUse or that is
// worked out again for the new one.
func TestAmountsAreComplete(t *testing.T) {
	later := []string{
		"bank_transfer", "discount_allocation", "discount_application", "exchange_line", "order_line", "order_return", "order_shipping_line", "orders",
		"payment_attempt", "payment_transaction", "purchase_order_charge", "purchase_order_line", "refund", "refund_line", "return_line", "supplier_item", "tax_line", "waybill",
	}
	again := []string{"website_card", "website_card_change"} // storefront.TestCards changes the currency.
	columns, err := rest.Rows[struct{ Name string }](t.Context(), pgtest.New(t), `
		SELECT c.table_name || '.' || c.column_name AS name FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
		WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.data_type = 'bigint' AND c.column_name !~ '(^|_)id$' AND c.table_name !~ '^(river|goose)_'`)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range columns {
		table, column, _ := strings.Cut(c.Name, ".")
		known := slices.ContainsFunc(amounts, func(a struct{ table, column, where string }) bool { return a.table == table && a.column == column })
		if known == slices.Contains(append(later, again...), table) {
			t.Errorf("%s: changed with the currency: %t", c.Name, known)
		}
	}
}
