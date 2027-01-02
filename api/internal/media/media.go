// Package media is the library of images that products and the website use: their names and folders, their files, and
// where they are shown.
package media

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

const (
	// maxImageBytes is far above what the panel sends: it makes photos smaller first.
	maxImageBytes = 5 << 20
	// maxChosen is how many images can be chosen at once, to move or delete them.
	maxChosen = 5000
	// maxUses is how many places of one image are listed.
	maxUses = 50
)

// imageTypes are what browsers show. SVG is left out because it can hold scripts.
var imageTypes = []string{"image/jpeg", "image/png", "image/webp", "image/gif"}

// Image is one in the library. Its file is at /images/{id}, a copy at least 480 pixels wide at
// /images/{id}?width=480, and a small square of it for lists at /images/{id}?size=thumb.
type Image struct {
	ID          uuid.UUID `json:"id"`
	Name        string    `json:"name" doc:"Empty for some from before images had names."`
	FolderID    *int64    `json:"folderId" doc:"Null: in none."`
	ContentType string    `json:"contentType"`
	Size        int       `json:"size" doc:"In bytes."`
	Width       int       `json:"width" doc:"In pixels, or zero if that isn't known."`
	Height      int       `json:"height"`
	CreatedAt   time.Time `json:"createdAt"`
	Uses        int       `json:"uses" doc:"How many places show it."`
}

// ID is the input of a route about one image.
type ID struct {
	ImageID uuid.UUID `path:"id"`
}

// Use is a place that shows an image.
type Use struct {
	Kind  string `json:"kind" enum:"product,description,logo,banner,block,draft,schedule,page" doc:"description: the one of a product. banner, block: of the home page. draft, schedule: of what the website will look like. page: one of the shop's own, also as a draft or for later."`
	ID    int64  `json:"id" doc:"Of the product or page."`
	Title string `json:"title" doc:"Of the product, page, banner or block."`
}

// Detail says more about one image.
type Detail struct {
	Image
	CreatedBy string `json:"createdBy" doc:"Empty when nobody knows, or when they are gone."`
	UsedBy    []Use  `json:"usedBy" nullable:"false" doc:"The first 50."`
}

// Stored is the answer to an upload.
type Stored struct {
	Image
	Existing bool `json:"existing" doc:"The same file was there already, so this is that one."`
}

// Chosen is what the panel has to know about images that it hasn't loaded, to choose all of them.
type Chosen struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	Size      int       `json:"size"`
	Uses      int       `json:"uses"`
	CreatedAt time.Time `json:"-"` // To sort by.
}

const uses = `((SELECT count(*) FROM product_image m WHERE m.image_id = i.id) + (SELECT count(*) FROM description_image d WHERE d.image_id = i.id)
	+ (SELECT count(*) FROM website_setting w WHERE w.logo_image_id = i.id) + (SELECT count(*) FROM website_banner b WHERE i.id IN (b.image_id, b.phone_image_id))
	+ (SELECT count(*) FROM website_block b WHERE b.image_id = i.id) + (SELECT count(*) FROM website_setting w WHERE i.id = ANY (w.draft_image_ids))
	+ (SELECT count(*) FROM website_page p WHERE i.id = ANY (p.draft_image_ids)) + (SELECT count(*) FROM article_image a WHERE a.image_id = i.id)
	+ (SELECT count(*) FROM website_item x WHERE x.image_id = i.id) + (SELECT count(*) FROM website_schedule s WHERE i.id = ANY (s.image_ids)))`

const unused = `NOT i.from_customer AND NOT EXISTS (SELECT 1 FROM product_image m WHERE m.image_id = i.id) AND NOT EXISTS (SELECT 1 FROM description_image d WHERE d.image_id = i.id)
	AND NOT EXISTS (SELECT 1 FROM website_setting w WHERE w.logo_image_id = i.id) AND NOT EXISTS (SELECT 1 FROM website_banner b WHERE i.id IN (b.image_id, b.phone_image_id))
	AND NOT EXISTS (SELECT 1 FROM website_block b WHERE b.image_id = i.id) AND NOT EXISTS (SELECT 1 FROM website_setting w WHERE i.id = ANY (w.draft_image_ids))
	AND NOT EXISTS (SELECT 1 FROM website_page p WHERE i.id = ANY (p.draft_image_ids)) AND NOT EXISTS (SELECT 1 FROM article_image a WHERE a.image_id = i.id)
	AND NOT EXISTS (SELECT 1 FROM website_item x WHERE x.image_id = i.id) AND NOT EXISTS (SELECT 1 FROM website_schedule s WHERE i.id = ANY (s.image_ids))`

const columns = `i.id, i.name, i.folder_id, i.content_type, i.size, coalesce(i.width, 0) AS width, coalesce(i.height, 0) AS height, i.created_at, ` + uses + ` AS uses`

// Filter is the part of the library that is on screen.
type Filter struct {
	Place    string `query:"place" enum:"all,loose,unused" default:"all" doc:"loose: in no folder. unused: shown nowhere."`
	FolderID int64  `query:"folderId" minimum:"0" doc:"Only this folder. A search looks in the ones below it too."`
}

func (f Filter) where(search string) string {
	where := ` FROM image i WHERE NOT i.from_customer AND ` + rest.Found("i.name")
	switch {
	case f.FolderID != 0 && search != "":
		where += ` AND i.folder_id IN (WITH RECURSIVE below AS (SELECT @folder::bigint AS id UNION SELECT f.id FROM image_folder f JOIN below ON f.parent_id = below.id) SELECT id FROM below)`
	case f.FolderID != 0:
		where += ` AND i.folder_id = @folder`
	}
	switch f.Place {
	case "loose":
		where += ` AND i.folder_id IS NULL`
	case "unused":
		where += ` AND ` + unused
	}
	return where
}

var sorts = map[string]string{"": "created_at", "createdAt": "created_at", "name": rest.ByText("name"), "size": "size"}

// Library is the images with their files.
type Library struct {
	files *Files
	pool  *pgxpool.Pool
	jobs  *river.Client[pgx.Tx]
}

func read(ctx context.Context, db rest.DB, id uuid.UUID) (Image, error) {
	return rest.Row[Image](ctx, db, `SELECT `+columns+` FROM image i WHERE id = $1 AND NOT from_customer`, id)
}

func detail(ctx context.Context, db rest.DB, id uuid.UUID) (out Detail, err error) {
	if out.Image, err = read(ctx, db, id); err != nil {
		return out, err
	}
	if err := db.QueryRow(ctx, `SELECT coalesce(u.name, '') FROM image i LEFT JOIN users u ON u.id = i.staff_id WHERE i.id = $1`, id).Scan(&out.CreatedBy); err != nil {
		return out, err
	}
	out.UsedBy, err = rest.Rows[Use](ctx, db, `SELECT kind, id, title FROM (
		SELECT 1 AS place, 'logo' AS kind, 0::bigint AS id, '' AS title FROM website_setting WHERE logo_image_id = $1
		UNION ALL SELECT 2, CASE WHEN p.id IS NULL THEN 'banner' ELSE 'page' END, coalesce(p.id, 0), coalesce(p.title, b.title)
		  FROM website_banner b JOIN website_block w ON w.id = b.block_id LEFT JOIN website_page p ON p.id = w.page_id WHERE $1 IN (b.image_id, b.phone_image_id)
		UNION ALL SELECT 2, CASE WHEN p.id IS NULL THEN 'block' ELSE 'page' END, coalesce(p.id, 0), coalesce(p.title, w.title) FROM website_block w LEFT JOIN website_page p ON p.id = w.page_id
		  WHERE w.image_id = $1 OR w.id IN (SELECT block_id FROM article_image WHERE image_id = $1)
		UNION ALL SELECT 2, CASE WHEN p.id IS NULL THEN 'block' ELSE 'page' END, coalesce(p.id, 0), coalesce(p.title, w.title)
		  FROM website_item i JOIN website_block w ON w.id = i.block_id LEFT JOIN website_page p ON p.id = w.page_id WHERE i.image_id = $1
		UNION ALL SELECT 2, 'page', id, title FROM website_page WHERE $1 = ANY (draft_image_ids)
		UNION ALL SELECT 2, 'page', p.id, p.title FROM website_schedule s JOIN website_page p ON p.id = s.page_id WHERE $1 = ANY (s.image_ids)
		UNION ALL SELECT 3, 'draft', 0, '' FROM website_setting WHERE $1 = ANY (draft_image_ids)
		UNION ALL SELECT 3, 'schedule', 0, '' FROM website_schedule WHERE page_id IS NULL AND $1 = ANY (image_ids)
		UNION ALL SELECT 4, 'product', p.id, p.title FROM product_image m JOIN product p ON p.id = m.product_id WHERE m.image_id = $1
		UNION ALL SELECT 5, 'description', p.id, p.title FROM description_image m JOIN product p ON p.id = m.product_id WHERE m.image_id = $1
		) x ORDER BY place, `+rest.ByText("title")+`, id LIMIT $2`, id, maxUses)
	return out, err
}

// file is what is about to be stored.
type file struct {
	kind string
	data []byte
	hash [sha256.Size]byte
}

func check(data []byte) (file, error) {
	// What the bytes are counts, not what the request says they are.
	f := file{http.DetectContentType(data), data, sha256.Sum256(data)}
	if !slices.Contains(imageTypes, f.kind) {
		return f, rest.Refuse(http.StatusUnsupportedMediaType, msg.WrongImageType())
	}
	return f, nil
}

// store puts the file in its place, and then the row in the database: a file that nothing leads to does no harm. row
// adds what else belongs to it. staff is who uploaded it, or 0 for a customer.
func (l *Library) store(ctx context.Context, f file, staff int64, row func(tx pgx.Tx, id uuid.UUID) error) (uuid.UUID, error) {
	id := uuid.New()
	data := f.data
	to := l.files.places[l.files.store]
	if to != nil {
		if err := to.put(ctx, id.String(), f.kind, f.data); err != nil {
			slog.ErrorContext(ctx, "store the file of an image", "to", l.files.store, "err", err)
			return id, rest.Refuse(http.StatusBadGateway, msg.CantStoreImage())
		}
		data = nil
	}
	width, height := measure(f.data)
	err := pgx.BeginFunc(ctx, l.pool, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `INSERT INTO image (id, content_type, data, store, size, hash, width, height, staff_id, from_customer) VALUES ($1, $2, $3, $4, $5, $6, nullif($7, 0), nullif($8, 0), nullif($9::bigint, 0), $9 = 0)`,
			id, f.kind, data, l.files.store, len(f.data), f.hash[:], width, height, staff); err != nil {
			return err
		}
		if err := row(tx, id); err != nil {
			return err
		}
		_, err := l.jobs.InsertTx(ctx, tx, PreviewsArgs{}, nil)
		return err
	})
	if err != nil && to != nil {
		if err := to.remove(context.WithoutCancel(ctx), id.String()); err != nil {
			slog.WarnContext(ctx, "delete the file of an image that wasn't saved", "id", id, "err", err)
		}
	}
	return id, err
}

func (l *Library) add(ctx context.Context, data []byte, source, name string, folderID int64) (out Stored, err error) {
	f, err := check(data)
	if err != nil {
		return out, err
	}
	from, err := hex.DecodeString(source)
	if err != nil {
		return out, err
	}
	hashes := [][]byte{f.hash[:]}
	if len(from) > 0 {
		hashes = append(hashes, from)
	}
	err = l.pool.QueryRow(ctx, `SELECT id FROM image WHERE (hash = ANY ($1) OR source_hash = ANY ($1)) AND NOT from_customer ORDER BY created_at LIMIT 1`, hashes).Scan(&out.ID)
	switch {
	case err == nil:
		out.Existing = true
	case errors.Is(err, pgx.ErrNoRows):
		if out.ID, err = l.store(ctx, f, auth.User(ctx).ID, func(tx pgx.Tx, id uuid.UUID) error {
			_, err := tx.Exec(ctx, `UPDATE image SET name = $2, folder_id = nullif($3::bigint, 0), source_hash = nullif($4::bytea, '') WHERE id = $1`, id, clean(name), folderID, from)
			return err
		}); err != nil {
			return out, err
		}
	default:
		return out, err
	}
	out.Image, err = read(ctx, l.pool, out.ID)
	return out, err
}

// clean is a name on one line.
func clean(name string) string { return strings.Join(strings.Fields(name), " ") }

// replace shows another file wherever the image was shown.
func (l *Library) replace(ctx context.Context, old uuid.UUID, data []byte) (out Image, err error) {
	f, err := check(data)
	if err != nil {
		return out, err
	}
	if _, err := read(ctx, l.pool, old); err != nil {
		return out, err
	}
	id, err := l.store(ctx, f, auth.User(ctx).ID, func(tx pgx.Tx, id uuid.UUID) error {
		var store, name string
		if err := tx.QueryRow(ctx, `SELECT store, name FROM image WHERE id = $1 FOR UPDATE`, old).Scan(&store, &name); err != nil {
			return err
		}
		for _, sql := range []string{
			`UPDATE image n SET name = o.name, folder_id = o.folder_id, created_at = o.created_at FROM image o WHERE o.id = $1 AND n.id = $2`,
			// The variants first: they find the image through the product.
			`UPDATE product_variant SET image_ids = array_replace(image_ids, $1, $2) WHERE product_id IN (SELECT product_id FROM product_image WHERE image_id = $1) AND $1 = ANY (image_ids)`,
			`UPDATE product_image SET image_id = $2 WHERE image_id = $1`,
			// The translations first: one that was up to date with the original still is.
			`UPDATE product_translation t SET description = replace(t.description, '/images/' || $1::uuid, '/images/' || $2::uuid),
			   description_from = CASE t.description_from WHEN md5(p.description) THEN md5(replace(p.description, '/images/' || $1::uuid, '/images/' || $2::uuid)) ELSE t.description_from END
			 FROM product p WHERE p.id = t.product_id AND p.id IN (SELECT product_id FROM description_image WHERE image_id = $1)`,
			`UPDATE product SET description = replace(description, '/images/' || $1::uuid, '/images/' || $2::uuid) WHERE id IN (SELECT product_id FROM description_image WHERE image_id = $1)`,
			`UPDATE description_image SET image_id = $2 WHERE image_id = $1`,
			`UPDATE website_setting SET logo_image_id = $2 WHERE logo_image_id = $1`,
			`UPDATE website_banner SET image_id = $2 WHERE image_id = $1`,
			`UPDATE website_banner SET phone_image_id = $2 WHERE phone_image_id = $1`,
			`UPDATE website_block SET image_id = $2 WHERE image_id = $1`,
			`UPDATE website_item SET image_id = $2 WHERE image_id = $1`,
			`UPDATE article_translation t SET html = replace(t.html, '/images/' || $1::uuid, '/images/' || $2::uuid),
			   html_from = CASE t.html_from WHEN md5(b.html) THEN md5(replace(b.html, '/images/' || $1::uuid, '/images/' || $2::uuid)) ELSE t.html_from END
			 FROM website_block b WHERE b.id = t.block_id AND b.id IN (SELECT block_id FROM article_image WHERE image_id = $1)`,
			`UPDATE website_block SET html = replace(html, '/images/' || $1::uuid, '/images/' || $2::uuid) WHERE id IN (SELECT block_id FROM article_image WHERE image_id = $1)`,
			`UPDATE article_image SET image_id = $2 WHERE image_id = $1`,
			`UPDATE website_setting SET draft_image_ids = array_replace(draft_image_ids, $1, $2) WHERE $1 = ANY (draft_image_ids)`, // The draft itself follows the link below.
			`UPDATE website_page SET draft_image_ids = array_replace(draft_image_ids, $1, $2) WHERE $1 = ANY (draft_image_ids)`,
			`UPDATE website_schedule SET image_ids = array_replace(image_ids, $1, $2) WHERE $1 = ANY (image_ids)`,
			`UPDATE image_link SET image_id = $2 WHERE image_id = $1`,
			`INSERT INTO image_link (old_id, image_id) VALUES ($1, $2)`,
		} {
			if _, err := tx.Exec(ctx, sql, old, id); err != nil {
				return err
			}
		}
		if _, err := tx.Exec(ctx, `DELETE FROM image WHERE id = $1`, old); err != nil {
			return err
		}
		if err := deleteFiles(ctx, tx, l.jobs, store, old); err != nil {
			return err
		}
		return activity.Log(ctx, tx, activity.Entry{Action: "update", Subject: "images", Title: name,
			Details: activity.Details{Changes: []activity.Change{{Field: "file", Kind: "edited"}}}})
	})
	if err != nil {
		return out, err
	}
	return read(ctx, l.pool, id)
}

// remove deletes the images that nothing shows, and leaves the others.
func (l *Library) remove(ctx context.Context, ids []uuid.UUID) (deleted int, err error) {
	err = pgx.BeginFunc(ctx, l.pool, func(tx pgx.Tx) error {
		// Behind the lock, nobody can start showing one of them.
		if _, err := tx.Exec(ctx, `SELECT id FROM image WHERE id = ANY ($1) ORDER BY id FOR UPDATE`, ids); err != nil {
			return err
		}
		type gone struct {
			ID    uuid.UUID
			Store string
			Name  string
		}
		rows, err := rest.Rows[gone](ctx, tx, `DELETE FROM image i WHERE id = ANY ($1) AND `+unused+` RETURNING id, store, name`, ids)
		if err != nil || len(rows) == 0 {
			return err
		}
		deleted = len(rows)
		slices.SortFunc(rows, func(a, b gone) int { return strings.Compare(a.Name, b.Name) })
		files := map[string][]uuid.UUID{}
		var names []string
		for _, one := range rows {
			files[one.Store] = append(files[one.Store], one.ID)
			if one.Name != "" && len(names) < 3 {
				names = append(names, one.Name)
			}
		}
		for store, ids := range files {
			if err := deleteFiles(ctx, tx, l.jobs, store, ids...); err != nil {
				return err
			}
		}
		title := strings.Join(names, ", ")
		if more := deleted - len(names); more > 0 {
			title = strings.TrimSpace(fmt.Sprintf("%s +%d", title, more))
		}
		return activity.Log(ctx, tx, activity.Entry{Action: "delete", Subject: "images", Title: title})
	})
	return deleted, err
}

// Register adds the routes, and serves the images themselves.
func Register(mux *http.ServeMux, api huma.API, files *Files, jobs *river.Client[pgx.Tx]) {
	l := &Library{files, files.pool, jobs}
	mux.HandleFunc("GET /images/{id}", files.serve)

	// Products and the website have the same images.
	view, edit := auth.NeedsOne(auth.ProductsView, auth.SettingsEdit), auth.NeedsOne(auth.ProductsEdit, auth.SettingsEdit)
	limits := func(op *huma.Operation) {
		op.MaxBodyBytes = maxImageBytes
		op.BodyReadTimeout = 14 * time.Second // Just under the server's own limit.
	}
	type listInput struct {
		rest.ListQuery
		Filter
	}
	rest.Handle(api, http.MethodGet, "/v1/images", "List images", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[Image]], error) {
		return rest.Reply(rest.Find[Image](ctx, l.pool, in.ListQuery, rest.List{
			SQL: `SELECT ` + columns + in.where(in.Q), Args: pgx.NamedArgs{"folder": in.FolderID}, Sorts: sorts, PageFirst: true,
		}))
	}, view)
	rest.Handle(api, http.MethodGet, "/v1/images/all", "List the IDs of images, to choose all of them", func(ctx context.Context, in *listInput) (*rest.Output[[]Chosen], error) {
		in.Everything(maxChosen)
		page, err := rest.Find[Chosen](ctx, l.pool, in.ListQuery, rest.List{
			SQL: `SELECT i.id, i.size, i.name, i.created_at, ` + uses + ` AS uses` + in.where(in.Q), Args: pgx.NamedArgs{"folder": in.FolderID}, Sorts: sorts, PageFirst: true,
		})
		return rest.Reply(page.Items, err)
	}, view)
	rest.Handle(api, http.MethodGet, "/v1/images/{id}", "Get an image and where it's shown", func(ctx context.Context, in *ID) (*rest.Output[Detail], error) {
		return rest.Reply(detail(ctx, l.pool, in.ImageID))
	}, view)

	type upload struct {
		Name     string `query:"name" maxLength:"200"`
		FolderID int64  `query:"folderId" minimum:"0" doc:"Left out: in none."`
		Source   string `query:"source" pattern:"^([0-9a-f]{64})?$" doc:"The SHA-256 of the file it was made from, if it was made smaller."`
		RawBody  []byte `contentType:"application/octet-stream"`
	}
	rest.Handle(api, http.MethodPost, "/v1/images", "Upload an image", func(ctx context.Context, in *upload) (*rest.Output[Stored], error) {
		return rest.Reply(l.add(ctx, in.RawBody, in.Source, in.Name, in.FolderID))
	}, rest.Created, limits, edit)
	type replacement struct {
		ID
		RawBody []byte `contentType:"application/octet-stream"`
	}
	rest.Handle(api, http.MethodPost, "/v1/images/{id}/replace", "Show another file wherever an image is shown. It gets a new ID, and the address of the old one leads to it", func(ctx context.Context, in *replacement) (*rest.Output[Image], error) {
		return rest.Reply(l.replace(ctx, in.ImageID, in.RawBody))
	}, limits, edit)
	type rename struct {
		ID
		Body struct {
			Name string `json:"name" minLength:"1" maxLength:"200"`
		}
	}
	rest.Handle(api, http.MethodPatch, "/v1/images/{id}", "Rename an image", func(ctx context.Context, in *rename) (*rest.Output[Image], error) {
		name := clean(in.Body.Name)
		if name == "" {
			return nil, rest.Invalid("name", msg.CantBeEmpty())
		}
		if err := rest.Changed(l.pool.Exec(ctx, `UPDATE image SET name = $2 WHERE id = $1 AND NOT from_customer`, in.ImageID, name)); err != nil {
			return nil, err
		}
		return rest.Reply(read(ctx, l.pool, in.ImageID))
	}, edit)

	type move struct {
		IDs      []uuid.UUID `json:"ids" minItems:"1" maxItems:"5000"`
		FolderID *int64      `json:"folderId" doc:"Null: into none."`
	}
	type counted struct {
		Count int `json:"count" doc:"How many it was done to."`
	}
	rest.Handle(api, http.MethodPost, "/v1/images/move", "Move images to a folder", func(ctx context.Context, in *rest.Input[move]) (*rest.Output[counted], error) {
		tag, err := l.pool.Exec(ctx, `UPDATE image SET folder_id = $2 WHERE id IN (SELECT id FROM image WHERE id = ANY ($1) AND NOT from_customer ORDER BY id FOR UPDATE)`, in.Body.IDs, in.Body.FolderID)
		return rest.Reply(counted{int(tag.RowsAffected())}, err)
	}, edit)
	type remove struct {
		IDs []uuid.UUID `json:"ids" minItems:"1" maxItems:"5000"`
	}
	rest.Handle(api, http.MethodPost, "/v1/images/delete", "Delete images. Those that are shown somewhere stay", func(ctx context.Context, in *rest.Input[remove]) (*rest.Output[counted], error) {
		count, err := l.remove(ctx, in.Body.IDs)
		return rest.Reply(counted{count}, err)
	}, edit)

	type storage struct {
		Store   string `json:"store" enum:"database,local,s3"`
		Where   string `json:"where" doc:"The folder or bucket. Empty for the database."`
		Waiting int    `json:"waiting" doc:"How many images still have to be moved there."`
		Stuck   int    `json:"stuck" doc:"Those of them in a place that the server has no settings for anymore."`
		Works   bool   `json:"works" doc:"A file could be written there just now."`
	}
	rest.Handle(api, http.MethodGet, "/v1/image-storage", "Say where the files of images are", func(ctx context.Context, _ *struct{}) (*rest.Output[storage], error) {
		out := storage{Store: files.store, Works: true}
		if to := files.places[files.store]; to != nil {
			out.Where = to.String()
			if err := files.Check(ctx); err != nil {
				slog.ErrorContext(ctx, "try the place for images", "store", files.store, "err", err)
				out.Works = false
			}
		}
		var err error
		out.Waiting, out.Stuck, err = files.waiting(ctx)
		return rest.Reply(out, err)
	}, edit)
	registerFolders(api, l.pool, view, edit)
}
