package country

import (
	"strings"
	"testing"
	"time"
)

// The same as Intl.NumberFormat writes in the panel and on the website.
func TestMoney(t *testing.T) {
	for _, c := range []struct {
		amount                  int64
		currency, country, want string
	}{
		{1234567, "VND", "VN", "1.234.567 ₫"},
		{0, "VND", "VN", "0 ₫"},
		{-100000, "VND", "VN", "-100.000 ₫"},
		{123450, "SGD", "SG", "$1,234.50"},
		{5, "SGD", "SG", "$0.05"},
		{-123450, "USD", "US", "-$1,234.50"},
		{123450, "EUR", "DE", "1.234,50 €"},
		{123450, "EUR", "FR", "1 234,50 €"},
		{123450, "EUR", "IE", "€1,234.50"},
		{123450, "CHF", "CH", "CHF 1'234.50"},
		{1234, "JPY", "JP", "¥1,234"},
		{123450, "USD", "VN", "1.234,50 $"}, // A shop in Vietnam that sells in dollars.
	} {
		want := strings.ReplaceAll(c.want, " ", "\u00a0")
		if got := Money(c.amount, c.currency, c.country); got != want {
			t.Errorf("%d %s in %s: %q, want %q", c.amount, c.currency, c.country, got, c.want)
		}
	}
}

func TestCountries(t *testing.T) {
	seen := map[string]bool{}
	for _, c := range All {
		if seen[c.Code] || len(c.Code) != 2 {
			t.Errorf("code %q", c.Code)
		}
		seen[c.Code] = true
		if _, err := time.LoadLocation(c.Timezone); err != nil {
			t.Errorf("%s: %v", c.Code, err)
		}
		if symbol(c.Currency) == "" || len([]rune(c.amount)) < 7 {
			t.Errorf("%s: %q", c.Code, Money(123456, c.Currency, c.Code))
		}
		// The panel offers it to a shop there, or says nothing.
		if known := c.TaxName != "" || c.TaxRateBps != nil; known != (c.Code != "BR") || c.TaxRateBps != nil && (*c.TaxRateBps > 0) != (c.TaxName != "") {
			t.Errorf("%s: %q", c.Code, c.TaxName)
		}
	}
}
