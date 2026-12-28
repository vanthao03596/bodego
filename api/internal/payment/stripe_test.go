package payment

import (
	"strings"
	"testing"
	"time"

	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/payment/stripetest"
)

func TestStripeSignature(t *testing.T) {
	now := time.Unix(1_798_000_000, 0)
	body, header := stripetest.Report("refund.failed", "re_1", "failed", now)
	at, signature, _ := strings.Cut(strings.TrimSuffix(header, ",v0=ab"), ",v1=")
	for name, c := range map[string]struct {
		header, secret string
		now            time.Time
		want           bool
	}{
		"right":                     {header, stripetest.Secret, now, true},
		"four minutes later":        {header, stripetest.Secret, now.Add(4 * time.Minute), true},
		"an hour later":             {header, stripetest.Secret, now.Add(time.Hour), false},
		"an hour early":             {header, stripetest.Secret, now.Add(-time.Hour), false},
		"another secret":            {header, "whsec_other", now, false},
		"while the secret changes":  {at + ",v1=00ff,v1=" + signature, stripetest.Secret, now, true},
		"only the old kind":         {at + ",v0=" + signature, stripetest.Secret, now, false},
		"another time":              {"t=1798000001,v1=" + signature, stripetest.Secret, now, false},
		"no time":                   {"v1=" + signature, stripetest.Secret, now, false},
		"half of it":                {at + ",v1=" + signature[:32], stripetest.Secret, now, false},
		"nothing":                   {"", stripetest.Secret, now, false},
		"something else altogether": {"Bearer x", stripetest.Secret, now, false},
	} {
		if got := signedByStripe([]byte(body), c.header, c.secret, c.now); got != c.want {
			t.Errorf("%s: %t", name, got)
		}
	}
	if signedByStripe([]byte(body+" "), header, stripetest.Secret, now) {
		t.Error("a report that was changed")
	}
}

func TestStripeAmounts(t *testing.T) {
	// Ours is what people there write: 1,234 yen, 12.34 dollars, 1.234 forints.
	for currency, want := range map[string]int64{"VND": 1234, "JPY": 1234, "KRW": 1234, "USD": 1234, "EUR": 1234, "HUF": 123400, "IDR": 123400, "TWD": 123400} {
		if country.Digits(currency) == 2 {
			want = 1234
		}
		got, err := stripeAmount(1234, currency)
		if err != nil || got != want {
			t.Errorf("%s: %d, want %d, %v", currency, got, want, err)
		}
		if back, err := amountFromStripe(got, currency); err != nil || back != 1234 {
			t.Errorf("%s comes back as %d, %v", currency, back, err)
		}
	}
	for _, c := range country.All { // Every shop can use it.
		if n, err := stripeAmount(990, c.Currency); err != nil || n < 990 {
			t.Errorf("%s: %d, %v", c.Currency, n, err)
		}
	}
	if _, err := amountFromStripe(1250, "HUF"); err == nil && country.Digits("HUF") == 0 {
		t.Error("12.5 forints were rounded")
	}
	if _, err := stripeAmount(1<<62, "HUF"); err == nil && country.Digits("HUF") == 0 {
		t.Error("an amount that doesn't fit")
	}
}
