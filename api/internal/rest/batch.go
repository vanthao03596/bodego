package rest

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// Explain says why one part of a batch failed. What the user can't do anything about is logged.
func Explain(ctx context.Context, kind string, id int64, err error) string {
	var status huma.StatusError
	if errors.As(Translate(err), &status) {
		return text.Of(ctx).Translate(status.Error())
	}
	slog.ErrorContext(ctx, "change in batch", kind, id, "err", err)
	return text.Of(ctx).Say("Có lỗi xảy ra. Thử lại lần nữa.")
}

// PartKey makes the key of one part of a batch, the same one each time the batch is sent.
func PartKey(key string, part int64) string {
	sum := sha256.Sum256(fmt.Appendf(nil, "%s/%d", strings.ToLower(key), part))
	return uuid.UUID(sum[:16]).String()
}
