package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"slices"

	"github.com/danielgtaylor/huma/v2"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// newError replaces Huma's default, which copies the text of unexpected errors
// into the response. Here, server errors are logged and the client only sees a
// generic message. Client errors (4xx) keep their details.
func newError(hctx huma.Context, status int, msg string, errs ...error) huma.StatusError {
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
		slog.Log(ctx, level, "request failed", "status", status, "detail", msg, "err", err)
		return problem(status, "")
	}

	p := problem(status, msg)
	for _, err := range errs {
		if err == nil {
			continue
		}
		var d huma.ErrorDetailer
		if errors.As(err, &d) {
			p.Errors = append(p.Errors, d.ErrorDetail())
		} else {
			p.Errors = append(p.Errors, &huma.ErrorDetail{Message: err.Error()})
		}
	}
	return p
}

// translate says an error in the language of the person who gets it.
func translate(ctx huma.Context, _ string, body any) (any, error) {
	p, ok := body.(*huma.ErrorModel)
	if !ok {
		return body, nil
	}
	language := text.Of(ctx.Context())
	own := *p // An error can be a variable that the next person gets too.
	own.Detail = language.Translate(p.Detail)
	own.Errors = slices.Clone(p.Errors)
	for i, e := range p.Errors {
		detail := *e
		detail.Message = language.Translate(e.Message)
		own.Errors[i] = &detail
	}
	return &own, nil
}

func problem(status int, detail string) *huma.ErrorModel {
	return &huma.ErrorModel{Status: status, Title: http.StatusText(status), Detail: detail}
}

// WriteProblem sends the API's error format from a plain http.Handler.
func WriteProblem(w http.ResponseWriter, status int, detail string) {
	w.Header().Set("Content-Type", "application/problem+json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(problem(status, detail))
}
