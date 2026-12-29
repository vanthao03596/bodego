// Package text has what people read: customers in the language of the page or of the shop, and staff in the one
// that they chose. The code says it in Vietnamese. Every other language has a file, which finds its words by the
// Vietnamese ones.
package text

import (
	_ "embed"
	"encoding/json"
	"fmt"

	"golang.org/x/text/language"
	"golang.org/x/text/language/display"
)

// Language is an ISO 639-1 code.
type Language string

// The website and the panel have a file for each of them too: storefront/messages and src/lib/text.
const (
	Vietnamese Language = "vi"
	English    Language = "en"
)

//go:embed en.json
var english []byte

var others = map[Language]map[string]string{English: read(english)}

// Known says whether there are words in it.
func (l Language) Known() bool { return l == Vietnamese || others[l] != nil }

// Name is what the language calls itself, such as "Tiếng Việt".
func (l Language) Name() string { return display.Self.Name(language.Make(string(l))) }

func read(file []byte) (words map[string]string) {
	if err := json.Unmarshal(file, &words); err != nil {
		panic(err) // It's a part of the program.
	}
	return words
}

// Say translates words with verbs for args, as in fmt.
func (l Language) Say(vietnamese string, args ...any) string {
	words := vietnamese
	if own, ok := others[l][vietnamese]; ok {
		words = own
	}
	if len(args) == 0 {
		return words
	}
	return fmt.Sprintf(words, args...)
}

// Page is the address on the website of a page that is at vietnamese in Vietnamese. "" is the first one. Another
// language than the shop's stands in front of it.
func (l Language) Page(shop Language, vietnamese string) string {
	if l == shop {
		return l.Say(vietnamese)
	}
	return "/" + string(l) + l.Say(vietnamese)
}

// Message is something to say once the language is known. It's an error, for what a customer did wrong. As one
// it's in Vietnamese, which staff read.
type Message struct {
	words string
	args  []any
}

// New makes a Message of Vietnamese words with verbs for args, as in fmt.
func New(vietnamese string, args ...any) *Message { return &Message{vietnamese, args} }

// In says it in a language.
func (m *Message) In(l Language) string { return l.Say(m.words, m.args...) }

func (m *Message) Error() string { return m.In(Vietnamese) }
