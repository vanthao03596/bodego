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

// readers are the packages whose words customers read.
var readers = []string{"address", "email", "payment", "phone", "storefront"}

// staffOnly are in them too, but only the panel shows them.
var staffOnly = []string{
	"Thanh toán trực tuyến đang tắt.",
	"Đơn hàng này không còn khoản nào phải thu.",
	"Cổng thanh toán không biết khoản tiền này. Hãy trả lại bằng cách khác.",
	"Cổng thanh toán không hoàn được tiền: “",
	"” Chưa có gì được ghi lại.",
	"Chưa hoàn được tiền vì cổng thanh toán không trả lời. Hãy thử lại với đúng số tiền này sau ít phút.",
	"Bật ít nhất một cách thanh toán, nếu không khách không đặt hàng được.",
	"Chưa nối cổng thanh toán nên chưa bật được.",
	"Viết cho khách biết chuyển tiền vào đâu.",
	"Chọn ngân hàng nhận tiền.",
	"Nhập số tài khoản nhận tiền.",
	"Số tài khoản chỉ có chữ số hoặc chữ không dấu, tối đa 19 ký tự.",
}

var (
	accents = regexp.MustCompile(`[À-ỹ]`)
	said    = regexp.MustCompile(`Say "([^"]+)"`)
	verbs   = regexp.MustCompile(`%(\[\d+\])?[a-z]`)
)

// words finds what the code says: every literal with Vietnamese letters, and the ones without that are in known.
func words(t *testing.T, known map[string]string) map[string]string {
	t.Helper()
	found := map[string]string{}
	for _, name := range readers {
		files, err := filepath.Glob("../" + name + "/*")
		if err != nil || len(files) == 0 {
			t.Fatal(name, err)
		}
		for _, file := range files {
			add := func(text string) {
				if _, ok := known[text]; (ok || accents.MatchString(text)) && !slices.Contains(staffOnly, text) {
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

// Nothing that customers read may stay in Vietnamese in a shop that speaks another language.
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
