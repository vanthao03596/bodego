package httpapi

import (
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/danielgtaylor/huma/v2"
)

func testAPI(op func(context.Context) error) http.Handler {
	mux := http.NewServeMux()
	api := NewAPI(mux, "test", "1", &huma.Components{})
	huma.Get(api, "/op", func(ctx context.Context, _ *struct{}) (*struct{}, error) { return nil, op(ctx) })
	mux.HandleFunc("GET /panic", func(http.ResponseWriter, *http.Request) { panic("password=hunter2") })
	return Wrap(mux)
}

func get(h http.Handler, path string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
	return w
}

func TestServerErrorsDoNotLeak(t *testing.T) {
	secret := errors.New("password=hunter2")
	for name, tc := range map[string]struct {
		path string
		err  error
	}{
		"plain error":   {"/op", secret},
		"huma 500":      {"/op", huma.Error500InternalServerError("password=hunter2", secret)},
		"huma 503":      {"/op", huma.Error503ServiceUnavailable("down", secret)},
		"handler panic": {"/panic", nil},
	} {
		t.Run(name, func(t *testing.T) {
			w := get(testAPI(func(context.Context) error { return tc.err }), tc.path)
			if w.Code < 500 || strings.Contains(w.Body.String(), "hunter2") {
				t.Errorf("%d %s", w.Code, w.Body)
			}
			if ct := w.Header().Get("Content-Type"); ct != "application/problem+json" {
				t.Errorf("Content-Type = %q", ct)
			}
		})
	}
}

func TestClientErrorsKeepDetails(t *testing.T) {
	w := get(testAPI(func(context.Context) error {
		return huma.Error409Conflict("already shipped", &huma.ErrorDetail{Location: "path.id", Message: "too late"})
	}), "/op")
	if w.Code != 409 || !strings.Contains(w.Body.String(), "already shipped") || !strings.Contains(w.Body.String(), "too late") {
		t.Errorf("%d %s", w.Code, w.Body)
	}
}

// synctest runs this on a fake clock, so the 10-second timeout takes no real time.
func TestSlowOperationsTimeOut(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := testAPI(func(ctx context.Context) error {
			<-ctx.Done()
			return ctx.Err()
		})
		start := time.Now()
		w := get(h, "/op")
		if w.Code != http.StatusGatewayTimeout {
			t.Errorf("%d %s", w.Code, w.Body)
		}
		if took := time.Since(start); took != requestTimeout {
			t.Errorf("took %s", took)
		}
	})
}

func TestShutdownFinishesRequestsInProgress(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	started, release := make(chan struct{}), make(chan struct{})
	h := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		close(started)
		<-release
		_, _ = io.WriteString(w, "done")
	})
	ctx, shutdown := context.WithCancel(t.Context())
	served := make(chan error, 1)
	go func() { served <- Serve(ctx, ln, h, 5*time.Second) }()

	body := make(chan string, 1)
	go func() {
		res, err := http.Get("http://" + ln.Addr().String())
		if err != nil {
			body <- err.Error()
			return
		}
		defer func() { _ = res.Body.Close() }()
		b, _ := io.ReadAll(res.Body)
		body <- string(b)
	}()
	<-started
	shutdown()
	time.Sleep(50 * time.Millisecond) // Let Shutdown begin before the handler returns.
	close(release)
	if got := <-body; got != "done" {
		t.Errorf("body = %q", got)
	}
	if err := <-served; err != nil {
		t.Errorf("Serve: %v", err)
	}
}
