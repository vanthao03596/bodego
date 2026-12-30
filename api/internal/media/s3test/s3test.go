// Package s3test is a small copy of S3 for tests: one bucket that takes, gives and deletes files.
package s3test

import (
	"bufio"
	"encoding/xml"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
)

// What a client has to know.
const (
	Bucket = "shop"
	KeyID  = "test-key"
	Secret = "test-secret"
)

// Server is the service.
type Server struct {
	URL string

	mu    sync.Mutex
	files map[string][]byte
	kinds map[string]string
	down  bool
}

// New starts one for a test.
func New(t *testing.T) *Server {
	t.Helper()
	s := &Server{files: map[string][]byte{}, kinds: map[string]string{}}
	srv := httptest.NewServer(s)
	t.Cleanup(srv.Close)
	s.URL = srv.URL
	return s
}

// SetDown makes every request fail, or work again.
func (s *Server) SetDown(down bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.down = down
}

// Files are the names of what is there, in alphabetical order.
func (s *Server) Files() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Sorted(maps.Keys(s.files))
}

// Kind is the type that a file was given.
func (s *Server) Kind(name string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.kinds[name]
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	defer s.mu.Unlock()
	name, found := strings.CutPrefix(r.URL.Path, "/"+Bucket+"/")
	switch {
	case s.down:
		refuse(w, http.StatusForbidden, "AccessDenied")
	case !found || !strings.Contains(r.Header.Get("Authorization"), "Credential="+KeyID+"/"):
		refuse(w, http.StatusForbidden, "InvalidAccessKeyId")
	case r.Method == http.MethodPut:
		data, err := body(r)
		if err != nil {
			refuse(w, http.StatusBadRequest, "IncompleteBody")
			return
		}
		s.files[name], s.kinds[name] = data, r.Header.Get("Content-Type")
		w.Header().Set("ETag", `"x"`)
	case r.Method == http.MethodDelete:
		delete(s.files, name)
		w.WriteHeader(http.StatusNoContent)
	case s.files[name] == nil:
		refuse(w, http.StatusNotFound, "NoSuchKey")
	default:
		w.Header().Set("ETag", `"x"`)
		w.Header().Set("Last-Modified", "Wed, 30 Dec 2026 00:00:00 GMT")
		w.Header().Set("Content-Length", strconv.Itoa(len(s.files[name])))
		_, _ = w.Write(s.files[name])
	}
}

func refuse(w http.ResponseWriter, status int, code string) {
	w.Header().Set("Content-Type", "application/xml")
	w.WriteHeader(status)
	_ = xml.NewEncoder(w).Encode(struct {
		XMLName xml.Name `xml:"Error"`
		Code    string
	}{Code: code})
}

// body takes out the signatures that clients put between the parts of a file when the connection isn't encrypted.
func body(r *http.Request) ([]byte, error) {
	if !strings.HasPrefix(r.Header.Get("X-Amz-Content-Sha256"), "STREAMING-") {
		return io.ReadAll(r.Body)
	}
	from := bufio.NewReader(r.Body)
	data := []byte{}
	for {
		line, err := from.ReadString('\n')
		if err != nil {
			return nil, err
		}
		size, err := strconv.ParseInt(strings.SplitN(strings.TrimSpace(line), ";", 2)[0], 16, 32)
		if err != nil || size == 0 {
			return data, err
		}
		part := make([]byte, size+2) // With the end of its line.
		if _, err := io.ReadFull(from, part); err != nil {
			return nil, err
		}
		data = append(data, part[:size]...)
	}
}
