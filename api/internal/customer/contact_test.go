package customer

import "testing"

func TestWithoutContacts(t *testing.T) {
	for _, test := range []struct{ shop, text, want string }{
		{"VN", "Khắc An 20-10-2026, gọi 0901.234.567", "Khắc An 20-10-2026, gọi ••••"},
		{"VN", "Giao 01-02-2026 10:30", "Giao 01-02-2026 10:30"},
		{"VN", "Khắc 2026-10-20 hoặc 20/10/2026", "Khắc 2026-10-20 hoặc 20/10/2026"},
		{"VN", "size 100-120-140, hoàn 15000000 hay 1.500.000.000", "size 100-120-140, hoàn 15000000 hay 1.500.000.000"},
		{"VN", "SĐT0901234567, 84901234567, +65 8123 4567", "SĐT••••, ••••, ••••"},
		{"VN", "901234567 hoàn 350000000", "•••• hoàn 350000000"},
		{"VN", "2 cái 0901 234 567, 1an@example.com", "2 cái ••••, ••••"},
		{"US", "call me at 415.555.2671 or (415) 555-2671", "call me at •••• or (••••"},
		{"US", "refund 15.000.000 on 10.20.2026", "refund 15.000.000 on 10.20.2026"},
		{"DE", "Tel. 030/123456, am 20.10.2026", "Tel. ••••, am 20.10.2026"},
		{"", "tu tk 1023456789 ngay 20/10/2026", "tu tk •••• ngay 20/10/2026"},
	} {
		if got := withoutContacts(test.shop, test.text); got != test.want {
			t.Errorf("%s: %q became %q, want %q", test.shop, test.text, got, test.want)
		}
	}
}
