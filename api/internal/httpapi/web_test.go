package httpapi

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestWeb(t *testing.T) {
	dir := t.TempDir()
	if err := os.Mkdir(filepath.Join(dir, "assets"), 0o755); err != nil {
		t.Fatal(err)
	}
	for name, body := range map[string]string{"index.html": "<title>panel</title>", "assets/a.js": "js"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for path, want := range map[string]struct {
		status      int
		body, cache string
	}{
		"/":            {200, "panel", "no-cache"},
		"/orders/12":   {200, "panel", "no-cache"},
		"/assets/a.js": {200, "js", "public, max-age=31536000, immutable"},
		"/assets/b.js": {404, "", ""},
		"/assets/":     {200, "panel", "no-cache"},
		"/v1/nothing":  {404, "", ""},
		"/../web.go":   {400, "", ""},
	} {
		w := get(http.HandlerFunc(Web(dir).ServeHTTP), path)
		if w.Code != want.status || !strings.Contains(w.Body.String(), want.body) || w.Header().Get("Cache-Control") != want.cache {
			t.Errorf("%s: %d %q %q", path, w.Code, w.Body, w.Header().Get("Cache-Control"))
		}
	}
}
