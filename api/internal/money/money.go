// Package money writes amounts for customers.
package money

import (
	"strconv"

	"golang.org/x/text/currency"
)

// Format writes 250000 VND as "250.000 ₫", the way the customer is used to.
func Format(amount int64, code string) string {
	digits := 0
	if unit, err := currency.ParseISO(code); err == nil {
		digits, _ = currency.Standard.Rounding(unit)
	}
	text := strconv.FormatInt(amount, 10)
	for len(text) <= digits {
		text = "0" + text
	}
	whole, rest := text[:len(text)-digits], text[len(text)-digits:]
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + "." + whole[i:]
	}
	if rest != "" {
		whole += "," + rest
	}
	if code == "VND" {
		return whole + " ₫"
	}
	return whole + " " + code
}
