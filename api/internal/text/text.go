//go:generate go run ./generate

// Package text has what people read: customers in the language of the page or of the shop, and staff in the one
// that they chose. Every message has a name and a text in each language, in messages/*.json. The code says it
// through a function of package msg, which is made from those files: msg.OnlyLeft(3).In(text.English).
package text

import (
	"cmp"
	"context"
	"fmt"
	"maps"
	"math"
	"regexp"
	"slices"
	"strconv"

	"github.com/danielgtaylor/huma/v2"
	"golang.org/x/text/language"
	"golang.org/x/text/language/display"
	"golang.org/x/text/message"
)

// Language is an ISO 639-1 code.
type Language string

// The website and the panel have a file for each of them too: storefront/messages and messages.
const (
	Vietnamese Language = "vi"
	English    Language = "en"
)

// Known says whether there are messages in it.
func (l Language) Known() bool { return catalogs[l] != nil }

// Schema has Huma take only the known ones.
func (Language) Schema(huma.Registry) *huma.Schema {
	known := []any{string(Vietnamese)}
	for _, l := range slices.Sorted(maps.Keys(catalogs)) {
		if l != Vietnamese {
			known = append(known, string(l))
		}
	}
	return &huma.Schema{Type: huma.TypeString, Enum: known}
}

// Name is what the language calls itself, such as "Tiếng Việt".
func (l Language) Name() string { return display.Self.Name(language.Make(string(l))) }

// Say is for templates: {{.Say "email_tax" "name" .TaxName}}. Go code has package msg.
func (l Language) Say(name string, values ...any) string { return New(name, values...).In(l) }

// Page is the address on the website of a page that is at path in this language. "" is the first one. Another
// language than the shop's stands in front of it.
func (l Language) Page(shop Language, path string) string {
	if l == shop {
		return path
	}
	return "/" + string(l) + path
}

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

// Message is something to say once the language is known. It's an error, for what someone did wrong. As one it's in
// Vietnamese.
type Message struct {
	name   string
	values map[string]any
}

// New makes the message with this name. The values follow, each one after its own name. Package msg calls it.
func New(name string, values ...any) *Message {
	m := &Message{name, map[string]any{}}
	for i := 0; i+1 < len(values); i += 2 {
		m.values[fmt.Sprint(values[i])] = values[i+1]
	}
	return m
}

var written = regexp.MustCompile(`(?s)^(\w+)(?: (\w+)=(.*))?$`)

// Parse finds the message behind a string such as "enter_up_to_characters max=50", for a library that only takes
// strings. It's nil if there is none.
func Parse(s string) *Message {
	parts := written.FindStringSubmatch(s)
	if parts == nil || !catalogs[Vietnamese].has(parts[1]) {
		return nil
	}
	if parts[2] == "" {
		return New(parts[1])
	}
	if n, err := strconv.ParseFloat(parts[3], 64); err == nil && n == math.Trunc(n) {
		return New(parts[1], parts[2], Count(n))
	}
	return New(parts[1], parts[2], parts[3])
}

// Name is the same in every language, so that programs can tell messages apart.
func (m *Message) Name() string { return m.name }

// In says it in a language. A value can be a message too.
func (m *Message) In(l Language) string {
	c := catalogs[l]
	if !c.has(m.name) {
		c = catalogs[Vietnamese]
	}
	return slot.ReplaceAllStringFunc(c.find(m), func(s string) string {
		switch value := m.values[s[1:len(s)-1]].(type) {
		case *Message:
			return value.In(l)
		case Count:
			return message.NewPrinter(c.language).Sprint(int64(value))
		default:
			return fmt.Sprint(value)
		}
	})
}

func (m *Message) Error() string { return m.In(Vietnamese) }

// Count is a number that a language can have different words for: "1 character", "2 characters". It's written as in
// the language, too: 1.200 in Vietnamese, 1,200 in English.
type Count int64
