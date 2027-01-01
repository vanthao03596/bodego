package phone

import (
	"testing"

	"github.com/vanthao03596/bodego/api/internal/country"
)

func TestNormalize(t *testing.T) {
	for _, test := range []struct{ text, country, stored, shown string }{
		{"0901 234 567", "VN", "+84901234567", "0901 234 567"},
		{"+84 901.234.567", "VN", "+84901234567", "0901 234 567"},
		{"0084901234567", "VN", "+84901234567", "0901 234 567"},
		{"(024) 3825-1234", "VN", "+842438251234", "024 3825 1234"},
		{"8123 4567", "SG", "+6581234567", "8123 4567"},
		{"+84 901 234 567", "SG", "+84901234567", "+84 901 234 567"},
		{"(415) 555-2671", "US", "+14155552671", "(415) 555-2671"},
		{"1 415 555 2671", "US", "+14155552671", "(415) 555-2671"},
		{"030/123456", "DE", "+4930123456", "030 123456"},
		{"07400 123456", "GB", "+447400123456", "07400 123456"},
		{"06 1234 5678", "IT", "+390612345678", "06 1234 5678"}, // Keeps its zero.
		{"06 30 123 4567", "HU", "+36301234567", "06 30 123 4567"},
		{"０９０-１２３４-５６７８", "JP", "+819012345678", "090-1234-5678"},
		{"", "SG", "", ""},
		{"8123 456", "SG", "invalid", ""},
		{"8123 45678", "SG", "invalid", ""},
		{"0901 234 567", "SG", "invalid", ""},
		{"12", "VN", "invalid", ""},
		{"0901 234 5678", "VN", "invalid", ""},
		{"0901 2345", "VN", "invalid", ""},
		{"+84 901 234 5678", "SG", "invalid", ""},
		{"abcxyz", "VN", "invalid", ""},
		{"1-800-FLOWERS", "US", "invalid", ""},
		{"81+234567", "SG", "invalid", ""},
		{"09••••4567", "VN", "invalid", ""},
	} {
		stored, err := Normalize(test.text, test.country)
		if err != nil {
			stored = "invalid"
		}
		if stored != test.stored {
			t.Errorf("Normalize(%q, %s) = %q, %v, want %q", test.text, test.country, stored, err, test.stored)
			continue
		}
		if shown := Format(stored, test.country); err == nil && shown != test.shown {
			t.Errorf("Format(%q, %s) = %q, want %q", stored, test.country, shown, test.shown)
		}
	}
}

// What a message gives as an example has to be a number that is taken.
func TestExamples(t *testing.T) {
	for _, c := range country.All {
		if _, err := Normalize(example(c.Code), c.Code); err != nil {
			t.Errorf("%s: %q isn't a number", c.Code, example(c.Code))
		}
	}
}

func TestMask(t *testing.T) {
	for stored, want := range map[string]string{
		"+84901234567": "09••••4567", "0901234567": "09••••4567", "+842438251234": "02••••1234",
		"+6581234567": "+65 ••••4567", "+14155552671": "+1 ••••2671",
		"+3581234567": Dots, "12": Dots, "": Dots, // Too short to show any of it.
	} {
		if got := Mask(stored); got != want {
			t.Errorf("Mask(%q) = %q, want %q", stored, got, want)
		}
	}
}

func TestFind(t *testing.T) {
	for _, test := range []struct {
		text, country, part string
		whole               bool
	}{
		{"0901 234 567", "VN", "901234567", true}, {"+84901234567", "VN", "901234567", true}, {"0901", "VN", "901", false}, {"4567", "VN", "4567", false},
		{"8123 4567", "SG", "81234567", true}, {"8123", "SG", "8123", false}, {"06 30 123 4567", "HU", "301234567", true},
		{"Nam", "VN", "", false}, {"", "VN", "", false}, {"0", "VN", "", false}, {"#1001", "VN", "", false},
	} {
		got := Find(test.text, test.country)
		if got.Part != test.part || (got.Whole != "") != test.whole {
			t.Errorf("Find(%q, %s) = %+v", test.text, test.country, got)
		}
	}
}
