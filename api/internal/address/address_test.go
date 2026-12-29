package address

import (
	"slices"
	"strings"
	"testing"

	"github.com/vanthao03596/bodego/api/internal/country"
)

func TestLines(t *testing.T) {
	for _, test := range []struct {
		address Address
		want    string
	}{
		{Address{Address1: "12 Trần Phú", Ward: "Phường Ba Đình", City: "Hà Nội", Country: "VN"}, "12 Trần Phú|Phường Ba Đình, Hà Nội"},
		{Address{Address1: "12 Trần Phú", City: "Hà Nội", Country: "VN"}, "12 Trần Phú|Hà Nội"},
		{Address{Address1: "1 Raffles Place", Address2: "#20-01", Postcode: "048616", Country: "SG"}, "1 Raffles Place|#20-01|Singapore 048616"},
		{Address{Address1: "1 Raffles Place", Country: "SG"}, "1 Raffles Place"},
		{Address{Address1: "1 Market St", City: "San Francisco", State: "CA", Postcode: "94105", Country: "US"}, "1 Market St|San Francisco, CA 94105"},
		{Address{City: "San Francisco", Postcode: "94105", Country: "US"}, "San Francisco 94105"},
		{Address{State: "CA", Postcode: "94105", Country: "US"}, "CA 94105"},
		{Address{Address1: "Torstraße 1", City: "Berlin", Postcode: "10119", Country: "DE"}, "Torstraße 1|10119 Berlin"},
		{Address{Address1: "1 rue X", City: "Luxembourg", Postcode: "4750", Country: "LU"}, "1 rue X|L-4750 Luxembourg"},
		{Address{Address1: "1 rue X", City: "Luxembourg", Country: "LU"}, "1 rue X|Luxembourg"},
		{Address{Address1: "丸の内1-9-1", City: "千代田区", State: "東京都", Postcode: "100-0005", Country: "JP"}, "〒100-0005|東京都千代田区|丸の内1-9-1"},
		{Address{Address1: "Fő u. 1", City: "Budapest", Postcode: "1011", Country: "HU"}, "Budapest|Fő u. 1|1011"},
		{Address{Address1: "1 MG Road", City: "Bengaluru", State: "Karnataka", Postcode: "560001", Country: "IN"}, "1 MG Road|Bengaluru|Karnataka 560001"},
	} {
		if got := strings.Join(test.address.Lines(), "|"); got != test.want {
			t.Errorf("%+v: %q, want %q", test.address, got, test.want)
		}
	}
}

func TestTidy(t *testing.T) {
	for _, test := range []struct {
		country, state, postcode   string
		wantState, want, problemIn string
	}{
		{country: "SG", postcode: " 048 616 ", want: "048616"},
		{country: "SG", postcode: "4861", want: "4861", problemIn: "postcode"},
		{country: "SG", state: "CA", postcode: "048616", want: "048616"}, // Singapore has no states.
		{country: "US", state: "california", postcode: "94105-1234", wantState: "CA", want: "94105-1234"},
		{country: "US", state: "ca", postcode: "94105 1234", wantState: "CA", want: "94105-1234"},
		{country: "US", state: "Bavaria", postcode: "94105", wantState: "Bavaria", want: "94105", problemIn: "state"},
		{country: "GB", postcode: "ec1y8sy", want: "EC1Y 8SY"},
		{country: "GB", postcode: "m25bq", want: "M2 5BQ"},
		{country: "GB", postcode: "bfpo61", want: "BFPO 61"},
		{country: "CA", state: "Ontario", postcode: "h3z2y7", wantState: "ON", want: "H3Z 2Y7"},
		{country: "NL", postcode: "1234ab", want: "1234 AB"},
		{country: "DE", postcode: "D-10119", want: "10119"},
		{country: "SE", postcode: "SE-11455", want: "114 55"},
		{country: "LV", postcode: "LV-1073", want: "1073"},
		{country: "PL", postcode: "00950", want: "00-950"},
		{country: "JP", state: "Tokyo", postcode: "１０００００５", wantState: "東京都", want: "100-0005"},
		{country: "MT", postcode: "vct1753", want: "VCT 1753"},
		{country: "VN", postcode: "100000", want: ""}, // Nobody there writes one.
		{country: "IN", state: "Karnataka", postcode: "560 001", wantState: "Karnataka", want: "560 001"},
	} {
		a := Address{Address1: "x", City: "y", State: test.state, Postcode: test.postcode, Country: test.country}
		var where string
		for _, problem := range a.Tidy("VN") {
			where += problem.Field
		}
		if a.State != test.wantState || a.Postcode != test.want || where != test.problemIn {
			t.Errorf("%+v: %q, %q, %q", test, a.State, a.Postcode, where)
		}
	}

	a := Address{LastName: " Lê ", Address1: " "}
	if a.Tidy("SG"); a != (Address{LastName: "Lê", Country: "SG"}) {
		t.Errorf("without a country: %+v", a)
	}
	if a = (Address{Address1: " "}); a.Tidy("SG") != nil || a != (Address{}) {
		t.Errorf("an empty one: %+v", a)
	}
	a = Address{Phone: "8123 456", Country: "SG"}
	if problems := a.Tidy("VN"); len(problems) != 1 || !strings.Contains(problems[0].Error(), "8123 4567") {
		t.Errorf("a phone number that is too short: %+v", problems)
	}
}

func TestNames(t *testing.T) {
	for _, test := range []struct{ typed, country, first, last string }{
		{"Nguyễn Thị An", "VN", "An", "Nguyễn Thị"}, {"An", "VN", "An", ""}, {"Mary Ann Smith", "US", "Mary Ann", "Smith"}, {"Cher", "US", "Cher", ""}, {" Tan Ah Kow", "SG", "Tan Ah", "Kow"}, {"", "US", "", ""},
	} {
		a := Address{Country: test.country}
		a.SetFullName(test.typed)
		if a.FirstName != test.first || a.LastName != test.last || a.FullName() != strings.TrimSpace(test.typed) {
			t.Errorf("%+v: %+v, %q", test, a, a.FullName())
		}
	}
}

// Every country that a shop can be in needs rules, and an address made of their examples has to pass them.
func TestCountries(t *testing.T) {
	if len(known)-1 != len(country.All) { // And *.
		t.Errorf("%d countries have rules, a shop can be in %d", len(known)-1, len(country.All))
	}
	for _, c := range country.All {
		r, ok := known[c.Code]
		if !ok {
			t.Errorf("%s has no rules", c.Code)
			continue
		}
		a := Address{Address1: "1 Street", Ward: "Ward", City: "City", Country: c.Code}
		if r.States != nil {
			a.State = r.States[len(r.States)-1][0]
		}
		if r.Postcode != nil {
			a.Postcode = r.Postcode.Example
		}
		before := a
		if problems := a.Tidy("VN"); problems != nil || len(a.Missing()) > 0 || !a.Complete() {
			t.Errorf("%s: %+v, missing %v", c.Code, problems, a.Missing())
		}
		if a.State != before.State || a.Postcode != before.Postcode {
			t.Errorf("%s: %+v became %+v", c.Code, before, a)
		}
		written := strings.Join(a.Lines(), " ")
		for _, name := range append([]string{"address1"}, r.Required...) {
			if !strings.Contains(written, *a.part(name)) {
				t.Errorf("%s: %q lacks the %s", c.Code, written, name)
			}
		}
		if strings.Contains(r.Format, "{state}") != (r.States != nil) || strings.Contains(r.Format, "{postcode}") != (r.Postcode != nil) {
			t.Errorf("%s: states or a postal code that no address has", c.Code)
		}
		if incomplete := (Address{Address1: "1 Street", Country: c.Code}); incomplete.Complete() {
			t.Errorf("%s: a street alone is enough", c.Code)
		}
		slices.SortFunc(r.States, func(one, other []string) int { return strings.Compare(one[0], other[0]) })
		for i := 1; i < len(r.States); i++ {
			if r.States[i][0] == r.States[i-1][0] {
				t.Errorf("%s has %s twice", c.Code, r.States[i][0])
			}
		}
	}
}
