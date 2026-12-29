package text

import (
	"cmp"
	"context"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
)

type key struct{}

// With remembers the language of the person who is asking.
func With(ctx context.Context, l Language) context.Context { return context.WithValue(ctx, key{}, l) }

// Asked is their language, or empty if nobody has said it.
func Asked(ctx context.Context) Language {
	l, _ := ctx.Value(key{}).(Language)
	return l
}

// Of is their language. Without anyone it's Vietnamese.
func Of(ctx context.Context) Language { return cmp.Or(Asked(ctx), Vietnamese) }

// Translate is for messages that were made before the language was known, such as errors. It finds the words of
// finished sentences too: "Chỉ còn 3 chiếc." is "Chỉ còn %d chiếc." with a 3. What it doesn't know stays as it is.
func (l Language) Translate(said string) string {
	if said == "" || others[l] == nil {
		return said
	}
	if own, ok := others[l][said]; ok {
		return own
	}
	for _, s := range sentences()[l] {
		if match := s.vietnamese.FindStringSubmatchIndex(said); match != nil {
			return string(s.vietnamese.ExpandString(nil, s.own, said, match))
		}
	}
	return said
}

// sentence finds one with verbs, and has the words of another language with $1 for the first of them.
type sentence struct {
	vietnamese *regexp.Regexp
	own        string
	letters    int // Without the verbs.
}

var verb = regexp.MustCompile(`%(?:\[(\d+)\])?([a-z])`)

// sentences has those with the most words of their own first, since several can fit.
var sentences = sync.OnceValue(func() map[Language][]sentence {
	all := map[Language][]sentence{}
	for language, words := range others {
		for vietnamese, own := range words {
			if !verb.MatchString(vietnamese) {
				continue
			}
			var pattern strings.Builder
			rest, letters := vietnamese, 0
			for at := verb.FindStringSubmatchIndex(rest); at != nil; at = verb.FindStringSubmatchIndex(rest) {
				pattern.WriteString(regexp.QuoteMeta(unescape(rest[:at[0]])))
				if rest[at[4]:at[5]] == "d" {
					pattern.WriteString(`(-?\d+)`)
				} else {
					pattern.WriteString(`(.+?)`)
				}
				letters += at[0]
				rest = rest[at[1]:]
			}
			pattern.WriteString(regexp.QuoteMeta(unescape(rest)))
			all[language] = append(all[language], sentence{
				regexp.MustCompile(`(?s)^` + pattern.String() + `$`), numbered(own), letters + len(rest),
			})
		}
		slices.SortFunc(all[language], func(a, b sentence) int {
			return cmp.Or(cmp.Compare(b.letters, a.letters), cmp.Compare(a.own, b.own))
		})
	}
	return all
})

func unescape(words string) string { return strings.ReplaceAll(words, "%%", "%") }

// numbered writes the verbs as Expand wants them.
func numbered(words string) string {
	next := 0
	return unescape(verb.ReplaceAllStringFunc(strings.ReplaceAll(words, "$", "$$"), func(v string) string {
		if which := verb.FindStringSubmatch(v)[1]; which != "" {
			return "${" + which + "}"
		}
		next++
		return "${" + strconv.Itoa(next) + "}"
	}))
}
