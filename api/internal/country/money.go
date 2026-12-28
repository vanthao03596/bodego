package country

import (
	"fmt"
	"strconv"
	"strings"

	"golang.org/x/text/currency"
)

// Digits is how many decimals amounts in a currency have: 2 for SGD, 0 for VND.
func Digits(code string) int {
	unit, err := currency.ParseISO(code)
	if err != nil {
		return 0
	}
	digits, _ := currency.Standard.Rounding(unit)
	return digits
}

// Money writes an amount the way people in a country do: 250000 VND is "250.000 ₫" in Vietnam, and
// 123450 SGD "$1,234.50" in Singapore. The panel and the website do the same with the locale, except that the
// website has "250.000đ" on its price tags.
func Money(amount int64, code, country string) string {
	c, _ := Get(country)
	before, rest, _ := strings.Cut(c.amount, "1")
	group, rest, _ := strings.Cut(rest, "234")
	decimal, after, _ := strings.Cut(rest, "5")

	sign := ""
	if amount < 0 {
		sign, amount = "-", -amount
	}
	digits := Digits(code)
	text := strconv.FormatInt(amount, 10)
	text = strings.Repeat("0", max(0, digits+1-len(text))) + text
	whole, cents := text[:len(text)-digits], text[len(text)-digits:]
	for i := len(whole) - 3; i > 0; i -= 3 {
		whole = whole[:i] + group + whole[i:]
	}
	if cents != "" {
		whole += decimal + cents
	}
	return sign + strings.NewReplacer("¤", symbol(code), "_", "\u00a0").Replace(before+whole+after)
}

// symbol is the short one, "$" also for a dollar that isn't American: a shop has one currency.
func symbol(code string) string {
	unit, err := currency.ParseISO(code)
	if err != nil {
		return code
	}
	return fmt.Sprint(currency.NarrowSymbol(unit))
}
