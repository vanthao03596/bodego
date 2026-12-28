// Package address knows what a postal address has in each country: its parts and the order they are
// written in, the states to choose from, and what a postal code looks like.
package address

import (
	"cmp"
	_ "embed"
	"encoding/json"
	"regexp"
	"slices"
	"strings"

	"github.com/vanthao03596/bodego/api/internal/phone"
	"github.com/vanthao03596/bodego/api/internal/text"
	"golang.org/x/text/width"
)

// Address is a postal address. Orders keep their own copy.
type Address struct {
	FirstName string `json:"first_name,omitempty" maxLength:"100"`
	LastName  string `json:"last_name,omitempty" maxLength:"100"`
	Phone     string `json:"phone,omitempty" maxLength:"30"`
	Address1  string `json:"address1,omitempty" maxLength:"300"`
	Address2  string `json:"address2,omitempty" maxLength:"100" doc:"The apartment or the floor."`
	Ward      string `json:"ward,omitempty" maxLength:"100" doc:"A part of the city: the ward in Vietnam, the barangay in the Philippines."`
	City      string `json:"city,omitempty" maxLength:"100" doc:"In Vietnam the province."`
	State     string `json:"state,omitempty" maxLength:"100" doc:"Or the province, where there are cities below it. The way it's written on a parcel: CA for California."`
	Postcode  string `json:"postcode,omitempty" maxLength:"20"`
	Country   string `json:"country,omitempty" maxLength:"2" doc:"ISO 3166-1. The shop's when left out."`
}

// countries.json has the rules for the countries that a shop can be in. The admin panel reads it too. It
// was made from Google's address data, https://github.com/google/libaddressinput (CC BY 4.0), and then
// corrected: provinces that are new since, parts that Google leaves optional and that couriers there
// need, and states by the name people know them by.
//
//go:embed countries.json
var file []byte

// Rules say what an address has in a country.
type Rules struct {
	Format          string            `json:"format" doc:"The parts in the order that people there write them, one line per line: {address1}, {ward}, {city}, {state}, {postcode}."`
	Required        []string          `json:"required" nullable:"false" doc:"The parts that every address has, besides the street."`
	FamilyNameFirst bool              `json:"familyNameFirst"`
	Labels          map[string]string `json:"labels,omitempty" doc:"What a part is there when it isn't a city, a state or a postal code: a province, a county."`
	Postcode        *Postcode         `json:"postcode,omitempty"`
	States          [][]string        `json:"states,omitempty" doc:"What is stored and printed, and another name if there is one: CA, California."`
}

// Postcode is what a postal code looks like.
type Postcode struct {
	Pattern   string `json:"pattern" doc:"For a code without spaces. The separator goes between its groups."`
	Separator string `json:"separator,omitempty"`
	Example   string `json:"example"`
	regexp    *regexp.Regexp
}

// anywhere is for countries that aren't in the file.
var anywhere = Rules{Format: "{address1}\n{city}\n{state} {postcode}", Required: []string{"city"}}

var known = func() map[string]Rules {
	var all map[string]Rules
	if err := json.Unmarshal(file, &all); err != nil {
		panic(err)
	}
	for _, r := range all {
		if r.Postcode != nil {
			r.Postcode.regexp = regexp.MustCompile("^(?:" + r.Postcode.Pattern + ")$")
		}
	}
	return all
}()

// RulesFor are the rules of a country.
func RulesFor(country string) Rules {
	if r, ok := known[country]; ok {
		return r
	}
	return anywhere
}

func (a *Address) part(name string) *string {
	switch name {
	case "address1":
		return &a.Address1
	case "address2":
		return &a.Address2
	case "ward":
		return &a.Ward
	case "city":
		return &a.City
	case "state":
		return &a.State
	case "postcode":
		return &a.Postcode
	}
	panic("address: no part " + name)
}

// Problem says what's wrong with a part of an address.
type Problem struct {
	Field string
	*text.Message
}

// Tidy writes every part the way it's stored: "ec1y8sy" becomes "EC1Y 8SY", "California" CA. An address
// without a country is in the shop's. Parts that no address in the country has are left out. What it
// can't make sense of stays as it is, and is in the answer.
func (a *Address) Tidy(shop string) (problems []Problem) {
	for _, field := range []*string{&a.FirstName, &a.LastName, &a.Phone, &a.Address1, &a.Address2, &a.Ward, &a.City, &a.State, &a.Postcode, &a.Country} {
		*field = strings.TrimSpace(*field)
	}
	if *a == (Address{}) {
		return nil
	}
	a.Country = cmp.Or(a.Country, shop)
	if number, problem := phone.Normalize(a.Phone, a.Country); problem == nil {
		a.Phone = number
	} else {
		problems = append(problems, Problem{"phone", problem})
	}
	r := RulesFor(a.Country)
	for _, name := range []string{"ward", "city", "state", "postcode"} {
		if !strings.Contains(r.Format, "{"+name+"}") {
			*a.part(name) = ""
		}
	}
	if a.State != "" {
		if state, ok := State(a.Country, a.State); ok {
			a.State = state
		} else {
			problems = append(problems, Problem{"state", text.New("Chọn bang, tỉnh có trong danh sách.")})
		}
	}
	if a.Postcode != "" && r.Postcode != nil {
		if code, ok := r.tidyPostcode(a.Postcode); ok {
			a.Postcode = code
		} else {
			problem := text.New("Mã bưu chính chưa đúng. Nhập ví dụ %s.", r.Postcode.Example)
			if r.Labels["postcode"] == "zip" {
				problem = text.New("Mã ZIP chưa đúng. Nhập ví dụ %s.", r.Postcode.Example)
			}
			problems = append(problems, Problem{"postcode", problem})
		}
	}
	return problems
}

// State finds a state by either of its names, and says how it's stored. In a country without a list of them
// any name will do.
func State(country, name string) (string, bool) {
	states := RulesFor(country).States
	for _, names := range states {
		if slices.ContainsFunc(names, func(known string) bool { return strings.EqualFold(known, name) }) {
			return names[0], true
		}
	}
	return name, states == nil
}

var (
	separators = regexp.MustCompile(`[^0-9A-Z]+`)
	// D-10115 is how some write a German code on a letter from abroad.
	countryPrefix = regexp.MustCompile(`^[A-Z]{1,2}([0-9])`)
)

func (r Rules) tidyPostcode(text string) (string, bool) {
	code := separators.ReplaceAllString(strings.ToUpper(width.Narrow.String(text)), "")
	if !strings.Contains(r.Postcode.Pattern, "A-Z") {
		code = countryPrefix.ReplaceAllString(code, "$1")
	}
	found := r.Postcode.regexp.FindStringSubmatch(code)
	if found == nil {
		return "", false
	}
	groups := slices.DeleteFunc(found[1:], func(group string) bool { return group == "" })
	if len(groups) == 0 {
		return code, true
	}
	return strings.Join(groups, r.Postcode.Separator), true
}

// Missing are the parts that an address in this country has and this one doesn't.
func (a Address) Missing() []string {
	return slices.DeleteFunc(append([]string{"address1"}, RulesFor(a.Country).Required...), func(name string) bool { return strings.TrimSpace(*a.part(name)) != "" })
}

// Complete says whether a parcel can get there. Without the ward it still does.
func (a Address) Complete() bool {
	return !slices.ContainsFunc(a.Missing(), func(name string) bool { return name != "ward" })
}

var placeholder = regexp.MustCompile(`\{(\w+)\}`)

// Lines writes the address the way people in its country do, without the name and the country.
func (a Address) Lines() []string {
	lines := []string{}
	for line := range strings.Lines(RulesFor(a.Country).Format) {
		line = strings.TrimSuffix(line, "\n")
		written, end := "", 0
		for i, at := range placeholder.FindAllStringSubmatchIndex(line, -1) {
			before, value := line[end:at[0]], *a.part(line[at[2]:at[3]])
			end = at[1]
			switch {
			case value == "":
			case written != "" || i == 0:
				written += before + value
			default: // What the text before it would separate it from is missing.
				written = value
			}
		}
		if written != "" {
			lines = append(lines, written)
		}
		if strings.Contains(line, "{address1}") && a.Address2 != "" {
			lines = append(lines, a.Address2)
		}
	}
	return lines
}

// FullName writes the name the way people in the country of the address do.
func (a Address) FullName() string {
	if RulesFor(a.Country).FamilyNameFirst {
		return strings.TrimSpace(a.LastName + " " + a.FirstName)
	}
	return strings.TrimSpace(a.FirstName + " " + a.LastName)
}

// SetFullName splits a name that was typed in one field, so that FullName gives it back.
func (a *Address) SetFullName(name string) {
	start, end := "", strings.TrimSpace(name)
	if i := strings.LastIndex(end, " "); i >= 0 {
		start, end = strings.TrimSpace(end[:i]), end[i+1:]
	}
	// One word is what people call them, in every country.
	if RulesFor(a.Country).FamilyNameFirst || start == "" {
		a.LastName, a.FirstName = start, end
	} else {
		a.FirstName, a.LastName = start, end
	}
}

var familyNameFirst = func() string {
	var codes []string
	for code, r := range known {
		if r.FamilyNameFirst {
			codes = append(codes, "'"+code+"'")
		}
	}
	slices.Sort(codes)
	return strings.Join(codes, ", ")
}()

// FullNameSQL writes someone's name the way people in the shop's country do. The arguments are columns.
func FullNameSQL(last, first string) string {
	return `CASE WHEN (SELECT country IN (` + familyNameFirst + `) FROM regional_setting)
		THEN concat_ws(' ', ` + last + `, ` + first + `) ELSE concat_ws(' ', ` + first + `, ` + last + `) END`
}
