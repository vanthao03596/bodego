// Package phone reads and writes phone numbers the way people in each country do.
package phone

import (
	"regexp"
	"strings"

	"github.com/nyaruka/phonenumbers"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
	"golang.org/x/text/width"
)

// Normalize turns 0901 234 567 into +84901234567, the form the database stores, so that one person
// doesn't become two customers. The country is where a number without a country code is from. It only
// refuses what can't be a number there, such as one with a digit too many: new ranges come into use
// all the time. A zero in front that isn't dialed there is of a number from another country, except in
// Italy. The problem says what to do.
func Normalize(typed, country string) (stored string, problem *text.Message) {
	digits, ok := compact(typed)
	if digits == "" && ok {
		return "", nil
	}
	if after, abroad := strings.CutPrefix(digits, "00"); abroad {
		digits = "+" + after
	}
	number, err := phonenumbers.Parse(digits, country)
	if !ok || err != nil || phonenumbers.IsPossibleNumberWithReason(number) != phonenumbers.IS_POSSIBLE ||
		number.GetItalianLeadingZero() && !phonenumbers.IsValidNumber(number) {
		return "", msg.EnterPhoneSuchAs(example(country))
	}
	stored = phonenumbers.Format(number, phonenumbers.E164)
	if number.GetCountryCode() == 84 && !vietnamese.MatchString(stored) {
		return "", msg.PhoneHasWrongLength()
	}
	return stored, nil
}

// vietnamese is a mobile number, or a landline with its area code. Others of these lengths are possible to
// phonenumbers, but a courier can't call one with a digit too many.
var vietnamese = regexp.MustCompile(`^\+84([35789]\d{8}|2\d{9})$`)

// compact leaves the digits and a plus in front. It isn't ok when there's anything but the usual separators.
func compact(typed string) (digits string, ok bool) {
	ok = true
	digits = strings.Map(func(r rune) rune {
		switch {
		case r >= '0' && r <= '9' || r == '+':
			return r
		case !strings.ContainsRune(" .-()/\u00a0", r):
			ok = false
		}
		return -1
	}, width.Narrow.String(typed))
	return digits, ok && strings.LastIndex(digits, "+") <= 0
}

func example(country string) string {
	if country == "VN" {
		return "0901 234 567" // Everyone knows this one.
	}
	if number := phonenumbers.GetExampleNumberForType(country, phonenumbers.MOBILE); number != nil {
		return phonenumbers.Format(number, phonenumbers.NATIONAL)
	}
	return "+84 901 234 567"
}

// Format writes a stored number the way people dial it in a country: 0901 234 567 in Vietnam, and
// +84 901 234 567 anywhere else.
func Format(stored, country string) string {
	number, err := phonenumbers.Parse(stored, country)
	if err != nil {
		return stored
	}
	if int(number.GetCountryCode()) == phonenumbers.GetCountryCodeForRegion(country) {
		return phonenumbers.Format(number, phonenumbers.NATIONAL)
	}
	return phonenumbers.Format(number, phonenumbers.INTERNATIONAL)
}

// Dots stand for what someone may not see.
const Dots = "••••"

// Mask leaves the end of a stored number, to recognize it by, and hides at least four digits: 09••••4567,
// or +65 ••••4567 for one from another country than Vietnam.
func Mask(stored string) string {
	number, err := phonenumbers.Parse(stored, "VN")
	if err != nil {
		return Dots
	}
	digits := phonenumbers.GetNationalSignificantNumber(number)
	if len(digits) < 8 {
		return Dots
	}
	end := Dots + digits[len(digits)-4:]
	if number.GetCountryCode() == 84 {
		return "0" + digits[:1] + end
	}
	country, _, _ := strings.Cut(phonenumbers.Format(number, phonenumbers.INTERNATIONAL), " ")
	return country + " " + end
}

// Search has what a search for a number has to find in the stored ones.
type Search struct {
	// Part is in the number: 901234567 when someone looks for 0901 234 567, without the zero that stands
	// for +84. Empty if what they typed is no part of a number.
	Part string
	// Whole is the stored number, if they typed all of it.
	Whole string
}

// Find makes a Search of what someone typed.
func Find(typed, country string) Search {
	digits, ok := compact(typed)
	if !ok || digits == "" {
		return Search{}
	}
	stored, problem := Normalize(typed, country)
	if problem != nil {
		return Search{Part: strings.TrimLeft(digits, "0")}
	}
	number, _ := phonenumbers.Parse(stored, country)
	return Search{Part: phonenumbers.GetNationalSignificantNumber(number), Whole: stored}
}
