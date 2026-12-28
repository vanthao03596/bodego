package text

import (
	"go/ast"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// unread are the packages with Vietnamese that nobody reads in another language: the example shop, which is
// one in Vietnam, and errors that others find words for.
var unread = []string{"demo", "pricing", "store"}

// understood are what staff may write in a file, not something that the code says.
var understood = []string{"có", "không", "màu", "màu sắc"}

var (
	accents = regexp.MustCompile(`[À-ỹ]`)
	said    = regexp.MustCompile(`Say "([^"]+)"`)
	verbs   = regexp.MustCompile(`%(\[\d+\])?[a-z]`)
)

// words finds what the code says: every literal with Vietnamese letters, and the ones without that are in known.
func words(t *testing.T, known map[string]string) map[string]string {
	t.Helper()
	found := map[string]string{}
	packages, err := os.ReadDir("..")
	if err != nil {
		t.Fatal(err)
	}
	for _, p := range packages {
		if slices.Contains(unread, p.Name()) {
			continue
		}
		files, err := filepath.Glob("../" + p.Name() + "/*")
		if err != nil {
			t.Fatal(err)
		}
		for _, file := range files {
			add := func(text string) {
				if _, ok := known[text]; (ok || accents.MatchString(text)) && !slices.Contains(understood, text) {
					found[text] = file
				}
			}
			switch filepath.Ext(file) {
			case ".go":
				if strings.HasSuffix(file, "_test.go") {
					continue
				}
				parsed, err := parser.ParseFile(token.NewFileSet(), file, nil, 0)
				if err != nil {
					t.Fatal(err)
				}
				ast.Inspect(parsed, func(n ast.Node) bool {
					if lit, ok := n.(*ast.BasicLit); ok && lit.Kind == token.STRING {
						text, _ := strconv.Unquote(lit.Value)
						add(text)
					}
					return true
				})
			case ".html", ".txt":
				page, err := os.ReadFile(file)
				if err != nil {
					t.Fatal(err)
				}
				for _, match := range said.FindAllStringSubmatch(string(page), -1) {
					add(match[1])
				}
				if left := said.ReplaceAllString(string(page), ""); accents.MatchString(left) {
					t.Errorf("%s says something in Vietnamese without Say", file)
				}
			}
		}
	}
	return found
}

// Nothing may stay in Vietnamese for customers or staff who read another language.
func TestEverythingIsTranslated(t *testing.T) {
	for language, translated := range others {
		found := words(t, translated)
		for vietnamese, file := range found {
			if translated[vietnamese] == "" {
				t.Errorf("%s.json lacks %q from %s", language, vietnamese, file)
			}
		}
		for vietnamese, own := range translated {
			if found[vietnamese] == "" {
				t.Errorf("%s.json has %q, which nothing says anymore", language, vietnamese)
			}
			a, b := verbs.FindAllString(vietnamese, -1), verbs.FindAllString(own, -1)
			if len(a) != len(b) {
				t.Errorf("%s.json: %q and %q don't take the same", language, vietnamese, own)
			}
		}
	}
}

func TestSay(t *testing.T) {
	m := New("Chỉ còn %d chiếc.", 3)
	if m.Error() != "Chỉ còn 3 chiếc." || m.In(Vietnamese) != m.Error() || m.In(English) != "Only 3 left." {
		t.Error(m, m.In(English))
	}
	if got := English.Say("Chưa ai dịch %s", "100%"); got != "Chưa ai dịch 100%" {
		t.Error(got)
	}
}

// Every sentence with verbs is found again once it's finished, whatever other sentences look like it.
func TestTranslate(t *testing.T) {
	for language, words := range others {
		for vietnamese := range words {
			var args []any
			for i, v := range verbs.FindAllString(vietnamese, -1) {
				switch {
				case strings.HasSuffix(v, "d"):
					args = append(args, 7*(i+1))
				case i == 0:
					args = append(args, "1.200")
				default:
					args = append(args, "Áo thun, đỏ")
				}
			}
			said, want := Vietnamese.Say(vietnamese, args...), language.Say(vietnamese, args...)
			if got := language.Translate(said); got != want {
				t.Errorf("%q is %q instead of %q", said, got, want)
			}
			if got := Vietnamese.Translate(said); got != said {
				t.Error(got)
			}
		}
	}
	if got := English.Translate("Chưa ai dịch 100%"); got != "Chưa ai dịch 100%" {
		t.Error(got)
	}
}
