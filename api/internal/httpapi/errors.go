package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// newError replaces Huma's default, which copies the text of unexpected errors
// into the response. Here, server errors are logged and the client only sees a
// generic message. Client errors (4xx) keep their details.
func newError(hctx huma.Context, status int, detail string, errs ...error) huma.StatusError {
	if status >= http.StatusInternalServerError {
		ctx := context.Background()
		if hctx != nil {
			ctx = hctx.Context()
		}
		err := errors.Join(errs...)
		level := slog.LevelError
		switch {
		case errors.Is(err, context.DeadlineExceeded):
			status = http.StatusGatewayTimeout
		case errors.Is(err, context.Canceled):
			level = slog.LevelInfo // The client went away.
		}
		slog.Log(ctx, level, "request failed", "status", status, "detail", detail, "err", err)
		return problem(status, "")
	}

	p := problem(status, detail)
	for _, err := range errs {
		var ours *rest.Problem
		var theirs huma.ErrorDetailer
		switch {
		case err == nil:
		case errors.As(err, &ours):
			return ours
		case errors.As(err, &theirs):
			p.Errors = append(p.Errors, wrong(theirs.ErrorDetail()))
		default:
			p.Errors = append(p.Errors, &rest.Wrong{Message: err.Error()})
		}
	}
	return p
}

// wrong is what one of Huma's checks found, with our message if there is one for it (messages.go).
func wrong(d *huma.ErrorDetail) *rest.Wrong {
	w := &rest.Wrong{Location: d.Location, Message: d.Message}
	if m := text.Parse(d.Message); m != nil {
		w = rest.NewWrong(d.Location, m)
	}
	w.Value = d.Value
	return w
}

// translate says an error in the language of the person who gets it.
func translate(ctx huma.Context, _ string, body any) (any, error) {
	if p, ok := body.(*rest.Problem); ok {
		return p.In(text.Of(ctx.Context())), nil
	}
	return body, nil
}

func problem(status int, detail string) *rest.Problem {
	return &rest.Problem{Status: status, Title: http.StatusText(status), Detail: detail}
}

// WriteProblem sends the API's error format from a plain http.Handler.
func WriteProblem(w http.ResponseWriter, status int, detail string) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(problem(status, detail))
}
