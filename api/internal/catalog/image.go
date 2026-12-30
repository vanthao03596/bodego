package catalog

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"time"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/microcosm-cc/bluemonday"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/httpapi"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// maxImageBytes is far above what the panel sends: it makes photos smaller first.
const maxImageBytes = 5 << 20

// imageTypes are what browsers show. SVG is left out because it can hold scripts.
var imageTypes = []string{"image/jpeg", "image/png", "image/webp", "image/gif"}

// ProductImage is an image of a product. Its file is at /images/{id}, and a small
// square of it for lists at /images/{id}?size=thumb.
type ProductImage struct {
	ID  uuid.UUID `json:"id"`
	Alt string    `json:"alt" maxLength:"200" required:"false" doc:"What the image shows, for people who can't see it."`
}

func registerImages(mux *http.ServeMux, api huma.API, pool *pgxpool.Pool, jobs *river.Client[pgx.Tx]) {
	type upload struct {
		RawBody []byte `contentType:"application/octet-stream"`
	}
	type stored struct {
		ID uuid.UUID `json:"id"`
	}
	save := func(ctx context.Context, in *upload) (*rest.Output[stored], error) {
		// What the bytes are counts, not what the request says they are.
		kind := http.DetectContentType(in.RawBody)
		if !slices.Contains(imageTypes, kind) {
			return nil, rest.Refuse(http.StatusUnsupportedMediaType, msg.WrongImageType())
		}
		var out stored
		width, height := measure(in.RawBody)
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			if err := tx.QueryRow(ctx, `INSERT INTO image (content_type, data, width, height) VALUES ($1, $2, nullif($3, 0), nullif($4, 0)) RETURNING id`, kind, in.RawBody, width, height).Scan(&out.ID); err != nil {
				return err
			}
			_, err := jobs.InsertTx(ctx, tx, ThumbsArgs{}, nil)
			return err
		})
		return rest.Reply(out, err)
	}
	limits := func(op *huma.Operation) {
		op.MaxBodyBytes = maxImageBytes
		op.BodyReadTimeout = 14 * time.Second // Just under the server's own limit.
	}
	rest.Handle(api, http.MethodPost, "/v1/images", "Upload an image", save, rest.Created, limits, auth.Needs(auth.ProductsEdit))
	// The same, for who may change the website but not the products.
	rest.Handle(api, http.MethodPost, "/v1/website/images", "Upload an image for the website", save, rest.Created, limits, auth.Needs(auth.SettingsEdit))

	// Public, because the shop's customers see these too. The random ID is the
	// only way to find one, and its content never changes. With ?size=thumb it's
	// a small square for lists, if ThumbsWorker has made one: never here, because
	// anyone can ask.
	mux.HandleFunc("GET /images/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, err := uuid.Parse(r.PathValue("id"))
		if err != nil {
			httpapi.WriteProblem(w, http.StatusNotFound, "")
			return
		}
		cache := "public, max-age=31536000, immutable"
		var kind string
		var data []byte
		if r.URL.Query().Get("size") == "thumb" {
			// An empty one means that the image itself has to do.
			err = pool.QueryRow(r.Context(), `SELECT thumb FROM image WHERE id = $1`, id).Scan(&data)
			switch {
			case len(data) > 0:
				kind = http.DetectContentType(data)
			case data == nil: // Not made yet. The image itself stands in for a moment.
				cache = "public, max-age=60"
			default:
				cache = "public, max-age=86400"
			}
		}
		if err == nil && len(data) == 0 {
			err = pool.QueryRow(r.Context(), `SELECT content_type, data FROM image WHERE id = $1`, id).Scan(&kind, &data)
		}
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			httpapi.WriteProblem(w, http.StatusNotFound, "")
			return
		case r.Context().Err() != nil: // The client has left.
			return
		case err != nil:
			slog.ErrorContext(r.Context(), "read image", "err", err)
			httpapi.WriteProblem(w, http.StatusInternalServerError, "")
			return
		}
		h := w.Header()
		h.Set("Content-Type", kind)
		h.Set("Cache-Control", cache)
		h.Set("Content-Security-Policy", "default-src 'none'")
		_, _ = w.Write(data) //nolint:gosec // Only imageTypes are stored, and these headers stop scripts.
	})
}

func saveImages(ctx context.Context, tx pgx.Tx, productID int64, images []ProductImage) error {
	if _, err := tx.Exec(ctx, `DELETE FROM product_image WHERE product_id = $1`, productID); err != nil {
		return err
	}
	batch := &pgx.Batch{}
	for i, image := range images {
		batch.Queue(`INSERT INTO product_image (product_id, image_id, alt, position) VALUES ($1, $2, $3, $4)`,
			productID, image.ID, image.Alt, i+1)
	}
	if err := tx.SendBatch(ctx, batch).Close(); err != nil {
		return err
	}
	// A variant can't keep an image that its product no longer has.
	_, err := tx.Exec(ctx, `UPDATE product_variant SET image_ids = ARRAY(SELECT x FROM unnest(image_ids) WITH ORDINALITY u (x, place)
		WHERE x IN (SELECT image_id FROM product_image WHERE product_id = $1) ORDER BY place) WHERE product_id = $1 AND image_ids <> '{}'`, productID)
	return err
}

var descriptionPolicy = func() *bluemonday.Policy {
	p := bluemonday.NewPolicy()
	p.AllowElements("p", "br", "strong", "em", "u", "s", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "hr")
	p.AllowAttrs("href").OnElements("a")
	p.AllowURLSchemes("http", "https", "mailto", "tel")
	p.RequireNoFollowOnLinks(true)
	return p
}()

// cleanHTML takes out everything but simple formatting: this text ends up on
// the shop's website.
func cleanHTML(html string) string { return descriptionPolicy.Sanitize(html) }

// ImageCleanupArgs is the job that deletes images that nothing uses.
type ImageCleanupArgs struct{}

// Kind names the job in the queue.
func (ImageCleanupArgs) Kind() string { return "image_cleanup" }

// ImageCleanupWorker runs ImageCleanupArgs jobs.
type ImageCleanupWorker struct {
	river.WorkerDefaults[ImageCleanupArgs]
	pool *pgxpool.Pool
}

// NewImageCleanupWorker returns a worker that uses pool.
func NewImageCleanupWorker(pool *pgxpool.Pool) *ImageCleanupWorker {
	return &ImageCleanupWorker{pool: pool}
}

// Work deletes unused images. Those of the last day stay: they may belong to a
// form that someone is still filling in.
func (w *ImageCleanupWorker) Work(ctx context.Context, _ *river.Job[ImageCleanupArgs]) error {
	tag, err := w.pool.Exec(ctx, `DELETE FROM image i WHERE created_at < now() - interval '1 day'
		AND NOT EXISTS (SELECT 1 FROM product_image p WHERE p.image_id = i.id)
		AND NOT EXISTS (SELECT 1 FROM website_setting w WHERE w.logo_image_id = i.id)
		AND NOT EXISTS (SELECT 1 FROM website_banner b WHERE i.id IN (b.image_id, b.phone_image_id))`)
	if err == nil && tag.RowsAffected() > 0 {
		slog.InfoContext(ctx, "deleted unused images", "count", tag.RowsAffected())
	}
	return err
}
