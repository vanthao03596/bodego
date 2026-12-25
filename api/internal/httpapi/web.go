package httpapi

import (
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"
)

// Web serves the built admin panel from dir. Paths without a file get
// index.html, because the panel does its own routing.
func Web(dir string) http.Handler {
	files := os.DirFS(dir)
	server := http.FileServerFS(files)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		name := strings.TrimPrefix(path.Clean(r.URL.Path), "/")
		info, err := fs.Stat(files, name)
		switch {
		case err == nil && !info.IsDir():
			if strings.HasPrefix(name, "assets/") { // Their names change with their contents.
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else {
				w.Header().Set("Cache-Control", "no-cache")
			}
			server.ServeHTTP(w, r)
		case strings.HasPrefix(name, "assets/"), strings.HasPrefix(name, "v1/"), strings.HasPrefix(name, "auth/"):
			WriteProblem(w, http.StatusNotFound, "")
		default:
			w.Header().Set("Cache-Control", "no-cache")
			w.Header().Set("X-Frame-Options", "DENY")
			http.ServeFileFS(w, r, files, "index.html")
		}
	})
}
