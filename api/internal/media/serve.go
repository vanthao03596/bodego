package media

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/httpapi"
)

// How long browsers keep an answer.
const (
	forAMoment = "public, max-age=60"
	forAnHour  = "public, max-age=3600"
	forADay    = "public, max-age=86400"
	forever    = "public, max-age=31536000, immutable"
)

// serve is public, because the shop's customers see images too. The random ID is
// the only way to find one, and its content never changes. A small copy is only
// given when PreviewsWorker has made one: never made here, because anyone can ask.
func (f *Files) serve(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(r.PathValue("id"))
	if err != nil {
		httpapi.WriteProblem(w, http.StatusNotFound, "")
		return
	}
	size := r.URL.Query().Get("size")
	kind, data, cache, err := f.sized(r.Context(), id, size)
	if errors.Is(err, pgx.ErrNoRows) {
		var now uuid.UUID
		if err = f.pool.QueryRow(r.Context(), `SELECT image_id FROM image_link WHERE old_id = $1`, id).Scan(&now); err == nil {
			to := "/images/" + now.String()
			if size == "thumb" || size == "preview" {
				to += "?size=" + size
			}
			w.Header().Set("Cache-Control", forAnHour) // Another may take the place of that one too.
			http.Redirect(w, r, to, http.StatusFound)  //nolint:gosec // Another image, on this server.
			return
		}
	}
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		httpapi.WriteProblem(w, http.StatusNotFound, "")
		return
	case r.Context().Err() != nil: // The client has left.
		return
	case errors.Is(err, fs.ErrNotExist):
		slog.ErrorContext(r.Context(), "the file of this image is gone", "id", id, "err", err)
		httpapi.WriteProblem(w, http.StatusNotFound, "")
		return
	case err != nil:
		slog.ErrorContext(r.Context(), "read image", "id", id, "err", err)
		httpapi.WriteProblem(w, http.StatusInternalServerError, "")
		return
	}
	h := w.Header()
	h.Set("Content-Type", kind)
	h.Set("Cache-Control", cache)
	h.Set("Content-Security-Policy", "default-src 'none'")
	_, _ = w.Write(data) //nolint:gosec // Only imageTypes are stored, and these headers stop scripts.
}

// sized returns the image itself for a small copy that isn't there.
func (f *Files) sized(ctx context.Context, id uuid.UUID, size string) (kind string, data []byte, cache string, err error) {
	cache = forever
	switch size {
	case "thumb":
		// An empty one means that the image itself has to do.
		if err := f.pool.QueryRow(ctx, `SELECT thumb FROM image WHERE id = $1`, id).Scan(&data); err != nil {
			return "", nil, "", err
		}
		if len(data) > 0 {
			return http.DetectContentType(data), data, forever, nil
		}
		if cache = forADay; data == nil { // Not made yet. The image itself stands in for a moment.
			cache = forAMoment
		}
	case "preview":
		var has *bool
		if err := f.pool.QueryRow(ctx, `SELECT has_preview FROM image WHERE id = $1`, id).Scan(&has); err != nil {
			return "", nil, "", err
		}
		if has != nil && *has {
			if _, data, err = f.read(ctx, id, "preview", previewOf(id)); err == nil && len(data) > 0 {
				return http.DetectContentType(data), data, forever, nil
			}
			slog.WarnContext(ctx, "the preview of this image is gone", "id", id, "err", err)
		}
		if cache = forADay; has == nil {
			cache = forAMoment
		}
	}
	kind, data, err = f.read(ctx, id, "data", id.String())
	return kind, data, cache, err
}
