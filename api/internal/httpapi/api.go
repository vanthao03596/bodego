// Package httpapi holds what every route shares: the OpenAPI setup, error
// format, middleware and graceful shutdown.
package httpapi

import (
	"context"
	"net/http"
	"reflect"
	"regexp"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humago"
)

// requestTimeout bounds the work done for one API operation. Handlers see it as
// a context deadline, so database calls stop when it passes.
const requestTimeout = 10 * time.Second

// Middleware runs around every API operation.
type Middleware func(huma.API) func(huma.Context, func(huma.Context))

// Huma's error format is a global. It is replaced in init so that no error can be
// built with the default one, not even in a package-level variable.
func init() {
	huma.NewErrorWithContext = newError
	huma.NewError = func(status int, msg string, errs ...error) huma.StatusError {
		return newError(nil, status, msg, errs...)
	}
}

// NewAPI registers the OpenAPI document at /openapi.json and docs at /docs.
// Middleware is passed here, not added later, because Huma only applies it to
// operations registered afterwards.
func NewAPI(mux *http.ServeMux, title, version string, components *huma.Components, middleware ...Middleware) huma.API {
	cfg := huma.DefaultConfig(title, version)
	cfg.CreateHooks = nil // Don't add a "$schema" field to every response.
	cfg.Transformers = []huma.Transformer{translate}
	cfg.Components.Schemas = huma.NewMapRegistry("#/components/schemas/", schemaName)
	cfg.Components.SecuritySchemes = components.SecuritySchemes
	api := humago.New(mux, cfg)
	api.UseMiddleware(withTimeout)
	for _, m := range middleware {
		api.UseMiddleware(m(api))
	}
	return api
}

func withTimeout(ctx huma.Context, next func(huma.Context)) {
	c, cancel := context.WithTimeout(ctx.Context(), requestTimeout)
	defer cancel()
	next(huma.WithContext(ctx, c))
}

var packagePath = regexp.MustCompile(`[\w.\-]+(?:/[\w.\-]+)*/(\w+)\.(\w+)`)

// schemaName puts the package in front of the type, so that order.Row and
// customer.Row can both be in the OpenAPI document. By default Huma only uses
// the name of the type, and two of the same name stop the program.
func schemaName(t reflect.Type, hint string) string {
	name := huma.DefaultSchemaNamer(t, hint)
	for t.Kind() == reflect.Pointer {
		t = t.Elem()
	}
	if t.Name() == "" || !strings.Contains(t.PkgPath(), "/internal/") {
		return name
	}
	name = ""
	full := t.PkgPath() + "." + t.Name() // For example ".../rest.Page[.../order.Row]".
	for _, m := range packagePath.FindAllStringSubmatch(full, -1) {
		pkg := strings.ToUpper(m[1][:1]) + m[1][1:]
		name += pkg + strings.TrimPrefix(m[2], pkg)
	}
	return name
}
