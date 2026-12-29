package text

import (
	"embed"
	"encoding/json"
	"fmt"
	"path"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/text/feature/plural"
	"golang.org/x/text/language"
)

// The files are in the format of inlang, like those of the website and the panel, and `inlang check` compares the
// languages. A message is a string, or has one for each plural form.
//
//go:embed messages/*.json
var files embed.FS

var catalogs = func() map[Language]*catalog {
	all := map[Language]*catalog{}
	entries, err := files.ReadDir("messages")
	if err != nil {
		panic(err) // They're a part of the program.
	}
	for _, entry := range entries {
		file, err := files.ReadFile(path.Join("messages", entry.Name()))
		if err != nil {
			panic(err)
		}
		l := strings.TrimSuffix(entry.Name(), ".json")
		if all[Language(l)], err = read(language.Make(l), file); err != nil {
			panic(fmt.Errorf("%s: %w", entry.Name(), err))
		}
	}
	return all
}()

type catalog struct {
	language language.Tag
	messages map[string][]form
}

// form is what a message says when each of the counts in plurals has that plural form.
type form struct {
	plurals map[string]string
	text    string
}

var (
	slot        = regexp.MustCompile(`\{\w+\}`)
	declaration = regexp.MustCompile(`^input \w+$|^local (\w+) = (\w+): plural$`)
	formNames   = map[plural.Form]string{
		plural.Other: "other", plural.Zero: "zero", plural.One: "one", plural.Two: "two", plural.Few: "few", plural.Many: "many",
	}
)

func read(l language.Tag, file []byte) (*catalog, error) {
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(file, &raw); err != nil {
		return nil, err
	}
	delete(raw, "$schema")
	c := &catalog{l, map[string][]form{}}
	for name, message := range raw {
		var words string
		if json.Unmarshal(message, &words) == nil {
			c.messages[name] = []form{{text: words}}
			continue
		}
		var variants [1]struct {
			Declarations []string
			Match        map[string]string
		}
		if err := json.Unmarshal(message, &variants); err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		counts := map[string]string{} // What `countPlural` is the form of.
		for _, d := range variants[0].Declarations {
			found := declaration.FindStringSubmatch(d)
			if found == nil {
				return nil, fmt.Errorf("%s: package text doesn't know %q", name, d)
			}
			counts[found[1]] = found[2]
		}
		for conditions, words := range variants[0].Match {
			f := form{map[string]string{}, words}
			for condition := range strings.SplitSeq(conditions, ",") {
				selector, want, _ := strings.Cut(strings.TrimSpace(condition), "=")
				f.plurals[counts[selector]] = want
			}
			c.messages[name] = append(c.messages[name], f)
		}
	}
	return c, nil
}

func (c *catalog) has(name string) bool { return c != nil && c.messages[name] != nil }

// find is the text for the counts in m. Without one it's the name of the message.
func (c *catalog) find(m *Message) string {
	for _, f := range c.messages[m.name] {
		fits := true
		for value, want := range f.plurals {
			n, _ := m.values[value].(Count)
			fits = fits && formNames[plural.Cardinal.MatchPlural(c.language, int(max(n, -n)), 0, 0, 0, 0)] == want
		}
		if fits {
			return f.text
		}
	}
	return m.name
}

// StartingWith has the messages whose names start with prefix.
func StartingWith(prefix string) []*Message {
	var found []*Message
	for name := range catalogs[Vietnamese].messages {
		if strings.HasPrefix(name, prefix) {
			found = append(found, New(name))
		}
	}
	slices.SortFunc(found, func(a, b *Message) int { return strings.Compare(a.name, b.name) })
	return found
}

// Between finds the words of one language in another, for names that a shop has in common with the ones that every
// shop starts with, such as colors. It's empty when it doesn't know them.
func Between(from, to Language, words string) string {
	for _, m := range StartingWith("start_") {
		if m.In(from) == words {
			return m.In(to)
		}
	}
	return ""
}
