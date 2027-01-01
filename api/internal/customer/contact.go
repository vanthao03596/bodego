package customer

import (
	"context"
	"crypto/sha256"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/phone"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Without auth.ContactsView people see phone.Mask in place of a phone number.
// Whoever may edit contact details has that permission, so what they save is
// never a masked value.

const dots = phone.Dots

// HidePhone masks the number in place when the logged-in user may not see it.
func HidePhone(ctx context.Context, number *string) {
	if number != nil && *number != "" && !auth.Can(ctx, auth.ContactsView) {
		*number = phone.Mask(*number)
	}
}

// HideEmail is like HidePhone.
func HideEmail(ctx context.Context, email *string) {
	if email != nil && *email != "" && !auth.Can(ctx, auth.ContactsView) {
		*email = maskEmail(*email)
	}
}

// HideName masks a name that is in fact an email address or a phone number,
// which stand in for people who gave no name.
func HideName(ctx context.Context, name *string) {
	if strings.Contains(*name, "@") {
		HideEmail(ctx, name)
	} else if !strings.ContainsFunc(*name, func(r rune) bool { return !strings.ContainsRune("+0123456789 .-()", r) }) {
		HidePhone(ctx, name)
	}
}

// HideAddress leaves the names and the parts that many people share: the ward, the city and the state.
func HideAddress(ctx context.Context, a *address.Address) {
	if a == nil || auth.Can(ctx, auth.ContactsView) {
		return
	}
	HidePhone(ctx, &a.Phone)
	// A postal code can be of a single building.
	for _, part := range []*string{&a.Address1, &a.Address2, &a.Postcode} {
		if *part != "" {
			*part = dots
		}
	}
}

func maskEmail(email string) string {
	_, first := utf8.DecodeRuneInString(email)
	_, domain, _ := strings.Cut(email, "@")
	return email[:first] + dots + "@" + domain
}

// HideNote hides a note about an order: it often has a phone number or an
// address in it, and no rule finds every address.
func HideNote(ctx context.Context, note *string) {
	if note != nil && *note != "" && !auth.Can(ctx, auth.ContactsView) {
		*note = dots
	}
}

// What contacts look like. The groups are what looks like one and isn't: a date and, in Vietnam, digits that don't start
// with 0, 84 or a plus.
const (
	datePart  = `\b([0-3]?[0-9][-/.][0-3]?[0-9][-/.](?:19|20)[0-9]{2}|(?:19|20)[0-9]{2}[-/.][01]?[0-9][-/.][0-3]?[0-9])\b`
	emailPart = `[^\s@]+@[^\s@]+\.[^\s@]+`
	localPart = `(?:\+?84|0)(?:[ .()-]*[0-9]){8,10}|0[0-9]{2,4}/ ?[0-9]{5,8}`
)

var (
	// Excel takes the zero from 0901234567. An amount of nine digits ends with zeros.
	contactInVietnam = regexp.MustCompile(datePart + `|` + emailPart + `|` + localPart + `|\+[0-9](?:[ ()-]*[0-9]){7,14}|([1-9][0-9]*000)\b|\b[35789][0-9]{8}\b|([1-9][0-9]*(?:[.,][0-9]{3}\b)*)`)
	// Numbers of other countries have a plus or at least eight digits. A point or a comma in one makes it an amount, unless it
	// ends with a group of four digits.
	contactAnywhere = regexp.MustCompile(datePart + `|` + emailPart + `|` + localPart + `|(?:\+|\b)[0-9](?:[ ()-]*[0-9]){7,14}|(?:\+|\b)(?:[0-9]{1,4}\.){2,3}[0-9]{4}\b`)
)

// HideContacts takes the phone numbers and email addresses out of a text about
// a product, such as why it came back. The rest is needed to handle it. Shop is the
// country of the shop, or empty to hide every long number.
func HideContacts(ctx context.Context, shop string, text *string) {
	if text != nil && !auth.Can(ctx, auth.ContactsView) {
		*text = withoutContacts(shop, *text)
	}
}

func withoutContacts(shop, text string) string {
	pattern := contactAnywhere
	if shop == "VN" {
		pattern = contactInVietnam
	}
	var out strings.Builder
	end := 0
	for _, at := range pattern.FindAllStringSubmatchIndex(text, -1) {
		if slices.Max(at[2:]) < 0 { // None of the groups.
			out.WriteString(text[end:at[0]])
			out.WriteString(dots)
			end = at[1]
		}
	}
	return out.String() + text[end:]
}

// TidyAddresses writes addresses the way they're stored. It refuses what can't be right in their country, and
// masked values that were loaded by a page that was open while the person's role changed.
func TidyAddresses(ctx context.Context, db rest.DB, addresses ...*address.Address) error {
	shop, err := country.OfShop(ctx, db)
	if err != nil {
		return err
	}
	for _, a := range addresses {
		if a == nil {
			continue
		}
		if strings.Contains(a.Phone+a.Address1+a.Address2+a.Postcode, dots) {
			return rest.Refuse(http.StatusUnprocessableEntity, msg.AddressIsHidden())
		}
		if problems := a.Tidy(shop); len(problems) > 0 {
			return rest.Refuse(http.StatusUnprocessableEntity, msg.AddressIsWrong(problems[0].Message))
		}
	}
	return nil
}

// maxLookups is how many different numbers and addresses someone who only sees
// masked ones can search for in a day. Four hidden digits take 5,000 tries on average.
const maxLookups = 100

// countLookup refuses a search for one more contact than maxLookups.
func countLookup(ctx context.Context, pool *pgxpool.Pool, contact string) error {
	user, hash := auth.User(ctx).ID, sha256.Sum256([]byte(contact))
	var ok bool
	if err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// One at a time, or many at once would all count the same number.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtext('contact_lookup'), $1::integer)`, user); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM contact_lookup WHERE user_id = $1 AND at < now() - interval '1 day'`, user); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO contact_lookup (user_id, contact)
			SELECT $1, $2 WHERE (SELECT count(*) FROM contact_lookup WHERE user_id = $1) < $3 ON CONFLICT DO NOTHING`, user, hash[:], maxLookups); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM contact_lookup WHERE user_id = $1 AND contact = $2)`, user, hash[:]).Scan(&ok)
	}); err != nil {
		return err
	}
	if !ok {
		return rest.Refuse(http.StatusTooManyRequests, msg.TooManyContactSearches())
	}
	return nil
}

// ContactSearch makes the arguments that ContactMatches uses.
func ContactSearch(ctx context.Context, pool *pgxpool.Pool, q string) (pgx.NamedArgs, error) {
	q = strings.TrimSpace(q)
	shop, err := country.OfShop(ctx, pool)
	if err != nil {
		return nil, err
	}
	number, email := phone.Find(q, shop), ""
	if ValidEmail(q) {
		email = strings.ToLower(q)
	}
	args := pgx.NamedArgs{"contacts": auth.Can(ctx, auth.ContactsView), "phone": number.Part, "full_phone": number.Whole, "full_email": email}
	if auth.Can(ctx, auth.ContactsView) {
		return args, nil
	}
	if number.Whole != "" {
		return args, countLookup(ctx, pool, number.Whole)
	}
	if email != "" {
		return args, countLookup(ctx, pool, email)
	}
	return args, nil
}

// ContactMatches is SQL that searches these columns for ContactSearch. Who may
// not see contact details finds only a complete number or address: with a part,
// they could guess the rest digit by digit.
func ContactMatches(emails, phones []string) string {
	var or []string
	for _, email := range emails {
		or = append(or, `(@contacts AND strpos(search_text(`+email+`), search_text(@q)) > 0) OR (@full_email <> '' AND lower(`+email+`) = @full_email)`)
	}
	for _, phone := range phones {
		or = append(or, `(@contacts AND @phone <> '' AND strpos(`+phone+`, @phone) > 0) OR (@full_phone <> '' AND `+phone+` = @full_phone)`)
	}
	return `coalesce(` + strings.Join(or, " OR ") + `, false)`
}
