package customer

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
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

// ContactSearch makes the arguments that ContactMatches uses.
func ContactSearch(ctx context.Context, q string) pgx.NamedArgs {
	q = strings.TrimSpace(q)
	args := pgx.NamedArgs{"contacts": auth.Can(ctx, auth.ContactsView), "phone": PhoneSearch(q), "full_phone": "", "full_email": ""}
	if phone, err := NormalizePhone(q); err == nil && phone != "" {
		args["full_phone"] = strings.TrimPrefix(phone, "+84")
	}
	if ValidEmail(q) {
		args["full_email"] = strings.ToLower(q)
	}
	return args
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
