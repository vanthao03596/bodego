package rest

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Explain says why one part of a batch failed. What the user can't do anything about is logged.
func Explain(ctx context.Context, kind string, id int64, err error) string {
	var problem *Problem
	if errors.As(Translate(err), &problem) {
		return problem.In(text.Of(ctx)).Detail
	}
	slog.ErrorContext(ctx, "change in batch", kind, id, "err", err)
	return msg.SomethingWentWrong().In(text.Of(ctx))
}

// PartKey makes the key of one part of a batch, the same one each time the batch is sent.
func PartKey(key string, part int64) string {
	sum := sha256.Sum256(fmt.Appendf(nil, "%s/%d", strings.ToLower(key), part))
	return uuid.UUID(sum[:16]).String()
}
