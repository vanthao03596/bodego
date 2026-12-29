package payment

import (
	"slices"
	"testing"
)

func TestOrderNumbers(t *testing.T) {
	for content, want := range map[string][]string{
		"DH1042":     {"#1042"},
		"Order 1042": {"#1042"}, // The website in English.
		"MBVCB.88.DH1042.CT tu 0123456789 NGUYEN VAN A": {"#1042"},
		"thanh toan don dh 1042 cam on":                 {"#1042"},
		"DH1042 va DH1043":                              {"#1042", "#1043"},
		"1042":                                          {}, // It could be anything.
		"tien nha thang 12":                             {},
		"":                                              {},
	} {
		if got := orderNumbers(content); !slices.Equal(got, want) {
			t.Errorf("%q: %v", content, got)
		}
	}
}
