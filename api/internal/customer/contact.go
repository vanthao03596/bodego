package customer

import (
	"context"
	"crypto/sha256"
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
)

// Without auth.ContactsView people see 09••••4567 in place of a phone number.
// Whoever may edit contact details has that permission, so what they save is
// never a masked value.

const dots = "••••"

// HidePhone masks the number in place when the logged-in user may not see it.
func HidePhone(ctx context.Context, phone *string) {
	if phone != nil && *phone != "" && !auth.Can(ctx, auth.ContactsView) {
		*phone = maskPhone(*phone)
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

// HideAddress leaves the names, the ward and the city.
func HideAddress(ctx context.Context, address *Address) {
	if address == nil || auth.Can(ctx, auth.ContactsView) {
		return
	}
	HidePhone(ctx, &address.Phone)
	if address.Address1 != "" {
		address.Address1 = dots
	}
}

func maskPhone(phone string) string {
	digits := PhoneSearch(strings.Replace(phone, "+84", "0", 1))
	if !strings.HasPrefix(digits, "+") {
		digits = "0" + digits
	}
	r := []rune(digits)
	if len(r) < 9 {
		return dots
	}
	return string(r[:2]) + dots + string(r[len(r)-4:])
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

var contactPattern = regexp.MustCompile(`(?:\+?84|0)(?:[ .()-]*[0-9]){8,10}|[^\s@]+@[^\s@]+\.[^\s@]+`)

// HideContacts takes the phone numbers and email addresses out of a text about
// a product, such as why it came back. The rest is needed to handle it.
func HideContacts(ctx context.Context, text *string) {
	if text != nil && !auth.Can(ctx, auth.ContactsView) {
		*text = contactPattern.ReplaceAllString(*text, dots)
	}
}

// CheckAddresses refuses a phone number that can't be one, and masked values that
// were loaded by a page that was open while the person's role changed.
func CheckAddresses(addresses ...*Address) error {
	for _, a := range addresses {
		if a == nil {
			continue
		}
		if strings.Contains(a.Phone, dots) || strings.Contains(a.Address1, dots) {
			return huma.Error422UnprocessableEntity("Địa chỉ này đang bị che bớt nên không lưu được. Tải lại trang rồi thử lại.")
		}
		if _, err := NormalizePhone(a.Phone); err != nil {
			return huma.Error422UnprocessableEntity("Số điện thoại trong địa chỉ không đúng. Nhập ví dụ 0901 234 567.")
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
		return huma.Error429TooManyRequests("Bạn đã tìm quá nhiều số điện thoại và email hôm nay. Hãy tìm theo tên hoặc mã đơn, hoặc thử lại ngày mai.")
	}
	return nil
}

// ContactSearch makes the arguments that ContactMatches uses.
func ContactSearch(ctx context.Context, pool *pgxpool.Pool, q string) (pgx.NamedArgs, error) {
	q = strings.TrimSpace(q)
	args := pgx.NamedArgs{"contacts": auth.Can(ctx, auth.ContactsView), "phone": PhoneSearch(q), "full_phone": "", "full_email": ""}
	if phone, err := NormalizePhone(q); err == nil && phone != "" {
		args["full_phone"] = strings.TrimPrefix(phone, "+84")
	}
	if ValidEmail(q) {
		args["full_email"] = strings.ToLower(q)
	}
	if contact := fmt.Sprint(args["full_phone"], args["full_email"]); contact != "" && !auth.Can(ctx, auth.ContactsView) {
		return args, countLookup(ctx, pool, contact)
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
		digits := `translate(` + phone + `, ' .-', '')`
		or = append(or, `(@contacts AND @phone <> '' AND strpos(`+digits+`, @phone) > 0) OR (@full_phone <> '' AND regexp_replace(`+digits+`, '^(\+84|0)', '') = @full_phone)`)
	}
	return `coalesce(` + strings.Join(or, " OR ") + `, false)`
}
