package text

import (
	"encoding/json"
	"go/ast"
	"go/parser"
	"go/token"
	"maps"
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

// understood are what staff may write in a file and customers in an address, and a word that GHTK wants to read. The
// code doesn't say them to anyone.
var understood = []string{"có", "không", "màu", "màu sắc", "phường", "xã", "đặc khu", "Khác"}

var accents = regexp.MustCompile(`[À-ỹ]`)

// sources has the code and the templates of the other packages.
func sources(t *testing.T) map[string]string {
	t.Helper()
	files, err := filepath.Glob("../*/*")
	if err != nil {
		t.Fatal(err)
	}
	found := map[string]string{}
	for _, file := range files {
		if strings.HasSuffix(file, "_test.go") || !slices.Contains([]string{".go", ".html", ".txt"}, filepath.Ext(file)) {
			continue
		}
		code, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		found[file] = string(code)
	}
	return found
}

// What people read has to be a message. The compiler sees to that for errors, but not for everything.
func TestNoCodeHasATextOfItsOwn(t *testing.T) {
	for file, code := range sources(t) {
		if slices.Contains(unread, filepath.Base(filepath.Dir(file))) {
			continue
		}
		if filepath.Ext(file) != ".go" {
			if accents.MatchString(code) {
				t.Errorf("%s says something in Vietnamese by itself", file)
			}
			continue
		}
		parsed, err := parser.ParseFile(token.NewFileSet(), file, code, 0)
		if err != nil {
			t.Fatal(err)
		}
		ast.Inspect(parsed, func(n ast.Node) bool {
			if lit, ok := n.(*ast.BasicLit); ok && lit.Kind == token.STRING {
				if words, _ := strconv.Unquote(lit.Value); accents.MatchString(words) && !slices.Contains(understood, words) {
					t.Errorf("%s says %q by itself", file, words)
				}
			}
			return true
		})
	}
}

// `inlang check` finds what a language lacks. These two it can't see: messages that nothing says, and templates
// that say one that doesn't exist, or without one of its values.
func TestMessagesAreUsed(t *testing.T) {
	used := map[string]bool{}
	says := regexp.MustCompile(`Say "(\w+)"((?: "\w+" [$.\w]+)*)`)
	name := regexp.MustCompile(` "(\w+)"`)
	names := regexp.MustCompile(`\bmsg\.(\w+)|"(\w+)[" ]`)
	for file, code := range sources(t) {
		for _, name := range names.FindAllStringSubmatch(code, -1) {
			used[name[1]+name[2]] = true
		}
		if filepath.Ext(file) == ".go" {
			continue
		}
		for _, said := range says.FindAllStringSubmatch(code, -1) {
			m := New(said[1])
			for _, value := range name.FindAllStringSubmatch(said[2], -1) {
				m.values[value[1]] = "x"
			}
			if got := m.In(Vietnamese); got == m.name || strings.Contains(got, "nil") {
				t.Errorf("%s: %q says %s", file, said[0], got)
			}
		}
	}
	functions, err := os.ReadFile("msg/msg.go")
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range regexp.MustCompile(`func (\w+)\([^{]*\{\s*return text\.New\("(\w+)"`).FindAllStringSubmatch(string(functions), -1) {
		if !used[f[1]] && !used[f[2]] {
			t.Errorf("nothing says %s", f[2])
		}
	}
}

// `inlang check` only compares the languages in its settings.
func TestInlangKnowsEveryLanguage(t *testing.T) {
	file, err := os.ReadFile("../../project.inlang/settings.json")
	if err != nil {
		t.Fatal(err)
	}
	var settings struct{ Locales []Language }
	if err := json.Unmarshal(file, &settings); err != nil {
		t.Fatal(err)
	}
	if ours, theirs := slices.Sorted(maps.Keys(catalogs)), slices.Sorted(slices.Values(settings.Locales)); !slices.Equal(ours, theirs) {
		t.Errorf("there are messages in %v, but project.inlang/settings.json has %v", ours, theirs)
	}
}

func TestIn(t *testing.T) {
	for _, c := range []struct {
		message             *Message
		vietnamese, english string
	}{
		{New("only_left", "count", 3), "Chỉ còn 3 chiếc.", "Only 3 left."},
		{New("location_has_only", "count", Count(1)), "Ở đó chỉ còn 1.", "There is only 1 left there."},
		{New("location_has_only", "count", Count(1200)), "Ở đó chỉ còn 1.200.", "There are only 1,200 left there."},
		{New("code_removed", "code", "{code}$1"), "Đã bỏ mã {code}$1.", "The code {code}$1 was removed."},
		{New("address_is_wrong", "problem", New("enter_city")), "Địa chỉ chưa đúng. Nhập thành phố.", "The address isn't right. Enter the city."},
		{New("nope"), "nope", "nope"},
	} {
		if got := c.message.In(Vietnamese); got != c.vietnamese || c.message.Error() != got || c.message.In("xx") != got {
			t.Errorf("%q instead of %q", got, c.vietnamese)
		}
		if got := c.message.In(English); got != c.english {
			t.Errorf("%q instead of %q", got, c.english)
		}
	}
}

func TestParse(t *testing.T) {
	for written, want := range map[string]string{
		"cart_is_empty":                       "Your cart is empty.",
		"enter_at_least_characters min=1":     "Enter at least 1 character.",
		"must_be_at_most max=1e+06":           "This can't be more than 1,000,000.",
		"must_be_at_least min=0.5":            "This has to be 0.5 or more.",
		"must_be_one_of values=a, b=c":        `This has to be one of "a, b=c".`,
		"request body is required":            "",
		"nope":                                "",
		"expected string to be RFC 3339 date": "",
	} {
		m := Parse(written)
		if m == nil && want == "" {
			continue
		}
		if m == nil || m.In(English) != want {
			t.Errorf("%q is %v instead of %q", written, m, want)
		}
	}
}

func TestBetween(t *testing.T) {
	if got := Between(Vietnamese, English, "Đỏ") + Between(English, Vietnamese, "Red") + Between(Vietnamese, English, "Đỏ tía"); got != "RedĐỏ" {
		t.Error(got)
	}
}
