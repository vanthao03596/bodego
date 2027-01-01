package design

import (
	"context"
	"net/http"
	"reflect"
	"slices"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/richtext"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// maxVersions is how many older ones are kept.
const maxVersions = 100

// Version is what customers saw for a while.
type Version struct {
	ID          int64      `json:"id" doc:"0: what they see now."`
	PublishedAt *time.Time `json:"publishedAt" doc:"Null: the way every shop starts."`
	PublishedBy string     `json:"publishedBy"`
}

type versionID struct {
	ID int64 `path:"id" minimum:"0" doc:"0: what customers see now."`
}

// document is one of the two things that staff edit as a whole: what the website looks like together with its home
// page, or a page of the shop's own. T is what's in it, as JSON in its draft and its older versions.
type document[T any] struct {
	table   string // It has the draft, and who published last.
	subject string // What the log calls it.
	page    bool   // One of the shop's own.
	live    func(context.Context, rest.DB, int64) (T, error)
	store   func(context.Context, pgx.Tx, int64, T) error
	parts   func(*T) parts
	// check refuses what customers can't see like this.
	check func(context.Context, pgx.Tx, int64, *T) error
	// settle gives up what another page has taken since it was checked.
	settle func(context.Context, pgx.Tx, int64, *T) error
	// logged is what the log compares.
	logged func(T, state) any
}

// state is what the log says about a document besides what's in it.
type state struct {
	Visible   bool       `json:"visible"`
	PublishAt *time.Time `json:"publishAt"`
	ReturnAt  *time.Time `json:"returnAt"`
}

// parts are what can change elsewhere while a document is kept as JSON.
type parts struct {
	blocks *[]Block
	images []**uuid.UUID // The ones that aren't in a block.
}

// pageID is what blocks and versions call the document: null is the home page.
func (d document[T]) pageID(id int64) *int64 {
	if d.page {
		return &id
	}
	return nil
}

// read has the draft, or else what customers see.
func (d document[T]) read(ctx context.Context, db rest.DB, id int64) (out T, _ *Draft, err error) {
	var draft *T
	var at *time.Time
	var by string
	if err := db.QueryRow(ctx, `SELECT draft, draft_at, draft_by FROM `+d.table+` WHERE id = $1`, id).Scan(&draft, &at, &by); err != nil {
		return out, nil, err
	}
	if draft == nil {
		out, err = d.live(ctx, db, id)
		return out, nil, err
	}
	return *draft, &Draft{*at, by}, renew(ctx, db, d.parts(draft))
}

// change is what staff go on from, with their changes. Nobody else can save meanwhile.
func (d document[T]) change(ctx context.Context, tx pgx.Tx, id int64, seen rest.Seen, with func(T) (T, error)) (now T, err error) {
	read := func(ctx context.Context, db rest.DB, id int64) (T, error) {
		out, _, err := d.read(ctx, db, id)
		return out, err
	}
	if err := activity.Unchanged(ctx, tx, d.table, id, seen, read); err != nil {
		return now, err
	}
	if now, err = read(ctx, tx, id); err != nil {
		return now, err
	}
	return with(now)
}

// publish shows it to customers instead of what they saw until now, and keeps that. It returns both, and leaves the
// draft alone.
func (d document[T]) publish(ctx context.Context, tx pgx.Tx, id int64, next T) (before, after T, err error) {
	if before, err = d.live(ctx, tx, id); err != nil {
		return before, after, err
	}
	if err := d.store(ctx, tx, id, next); err != nil {
		return before, after, err
	}
	if after, err = d.live(ctx, tx, id); err != nil {
		return before, after, err
	}
	changed := !reflect.DeepEqual(before, after)
	if changed {
		// Nobody has seen a new page before.
		if _, err := tx.Exec(ctx, `INSERT INTO website_version (look, page_id, published_at, published_by)
			SELECT $2, $3, published_at, published_by FROM `+d.table+` WHERE id = $1 AND (published_at IS NOT NULL OR $3::bigint IS NULL)`, id, before, d.pageID(id)); err != nil {
			return before, after, err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM website_version WHERE page_id IS NOT DISTINCT FROM $1
			AND id <= (SELECT id FROM website_version WHERE page_id IS NOT DISTINCT FROM $1 ORDER BY id DESC OFFSET $2 LIMIT 1)`, d.pageID(id), maxVersions); err != nil {
			return before, after, err
		}
		if err := forgetTranslations(ctx, tx); err != nil {
			return before, after, err
		}
	}
	_, err = tx.Exec(ctx, `UPDATE `+d.table+` SET published_at = now(), published_by = $2 WHERE id = $1 AND ($3 OR $4 AND published_at IS NULL)`, id, auth.User(ctx).Name, changed, d.page)
	return before, after, err
}

func (d document[T]) dropDraft(ctx context.Context, tx pgx.Tx, id int64) error {
	_, err := tx.Exec(ctx, `UPDATE `+d.table+` SET draft = NULL, draft_at = NULL, draft_by = '', draft_image_ids = '{}' WHERE id = $1`, id)
	return err
}

// saveDraft takes what isn't finished too. A draft that says the same as what customers see is none.
func (d document[T]) saveDraft(ctx context.Context, tx pgx.Tx, id int64, next T) error {
	parts := d.parts(&next)
	if err := renew(ctx, tx, parts); err != nil {
		return err
	}
	now, err := d.live(ctx, tx, id)
	if err != nil {
		return err
	}
	if reflect.DeepEqual(next, now) {
		return d.dropDraft(ctx, tx, id)
	}
	_, err = tx.Exec(ctx, `UPDATE `+d.table+` SET draft = $2, draft_at = now(), draft_by = $3, draft_image_ids = $4 WHERE id = $1`, id, next, auth.User(ctx).Name, parts.library())
	return err
}

func (d document[T]) discard(ctx context.Context, pool *pgxpool.Pool, id int64, savedAt time.Time) error {
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		var at *time.Time
		if err := tx.QueryRow(ctx, `SELECT draft_at FROM `+d.table+` WHERE id = $1 FOR UPDATE`, id).Scan(&at); err != nil {
			return err
		}
		if at != nil && !at.Equal(savedAt) {
			return rest.NewProblem(http.StatusConflict, "seen", msg.ChangedBySomeoneElse())
		}
		return d.dropDraft(ctx, tx, id)
	})
}

// versions leaves out a page that customers have never seen.
func (d document[T]) versions(ctx context.Context, db rest.DB, id int64) ([]Version, error) {
	return rest.Rows[Version](ctx, db, `SELECT * FROM (SELECT 0::bigint AS id, published_at, published_by FROM `+d.table+` WHERE id = $1 AND (published_at IS NOT NULL OR $2::bigint IS NULL)
		UNION ALL SELECT id, published_at, published_by FROM website_version WHERE page_id IS NOT DISTINCT FROM $2) v ORDER BY id = 0 DESC, id DESC`, id, d.pageID(id))
}

func (d document[T]) version(ctx context.Context, db rest.DB, id, version int64) (out T, err error) {
	if version == 0 {
		return d.live(ctx, db, id)
	}
	if err := db.QueryRow(ctx, `SELECT look FROM website_version WHERE id = $1 AND page_id IS NOT DISTINCT FROM $2`, version, d.pageID(id)).Scan(&out); err != nil {
		return out, err
	}
	return out, renew(ctx, db, d.parts(&out))
}

// link is where a block says what something is about. The ID is null when it's about nothing.
type link struct {
	kind string
	id   **int64
	name *string
}

func (p parts) links() (all []link) {
	for i := range *p.blocks {
		b := &(*p.blocks)[i]
		all = append(all, link{"collection", &b.CollectionID, &b.CollectionTitle}, link{b.Link, &b.LinkID, &b.LinkTitle})
		for j := range b.Banners {
			x := &b.Banners[j]
			all = append(all, link{x.Link, &x.LinkID, &x.LinkTitle})
		}
	}
	return all
}

func (p parts) pictures() []**uuid.UUID {
	all := slices.Clone(p.images)
	for i := range *p.blocks {
		b := &(*p.blocks)[i]
		all = append(all, &b.ImageID)
		for j := range b.Banners {
			all = append(all, &b.Banners[j].ImageID, &b.Banners[j].PhoneImageID)
		}
		for j := range b.Items {
			all = append(all, &b.Items[j].ImageID)
		}
	}
	return all
}

// library has the images of the media library that are in it.
func (p parts) library() []uuid.UUID {
	images := []uuid.UUID{}
	for _, id := range p.pictures() {
		if *id != nil {
			images = append(images, **id)
		}
	}
	for _, b := range *p.blocks {
		images = append(images, richtext.Images(b.HTML)...)
	}
	return images
}

// renew brings what was kept as JSON up to date: what it's about can have another name by now, or another image, or be
// gone. A field that Look, Page or Block gets later is empty in the ones from before, so it needs its first value here.
func renew(ctx context.Context, db rest.DB, p parts) error {
	type thing struct {
		Kind string
		ID   int64
	}
	blocks, links, images := *p.blocks, p.links(), p.pictures()
	var ids []int64
	for _, l := range links {
		if *l.id != nil {
			ids = append(ids, **l.id)
		}
	}
	for _, b := range blocks {
		for _, c := range b.Categories {
			ids = append(ids, c.ID)
		}
	}
	type named struct {
		thing
		Name string
	}
	rows, err := rest.Rows[named](ctx, db, `SELECT 'category' AS kind, id, name FROM category WHERE id = ANY ($1)
		UNION ALL SELECT 'collection', id, title FROM collection WHERE id = ANY ($1) UNION ALL SELECT 'product', id, title FROM product WHERE id = ANY ($1)
		UNION ALL SELECT 'page', id, title FROM website_page WHERE id = ANY ($1)`, ids)
	if err != nil {
		return err
	}
	names := map[thing]string{}
	for _, row := range rows {
		names[row.thing] = row.Name
	}
	for i := range blocks {
		// As when it's deleted while customers see the block: it's hidden, instead of showing something that nobody chose.
		b := &blocks[i]
		if b.Items == nil {
			b.Items = []Item{}
		}
		if b.CollectionID != nil && b.Type == "collection" {
			_, there := names[thing{"collection", *b.CollectionID}]
			b.Visible = b.Visible && there
		}
		some := len(b.Categories) > 0
		b.Categories = slices.DeleteFunc(b.Categories, func(c BlockCategory) bool { return names[thing{"category", c.ID}] == "" })
		for j := range b.Categories {
			b.Categories[j].Label = names[thing{"category", b.Categories[j].ID}]
		}
		b.Visible = b.Visible && (len(b.Categories) > 0 || !some)
	}
	for _, l := range links {
		*l.name = ""
		if *l.id == nil {
			continue
		}
		name, there := names[thing{l.kind, **l.id}]
		if *l.name = name; !there {
			*l.id = nil
		}
	}

	now, err := imagesNow(ctx, db, p.library())
	if err != nil {
		return err
	}
	for _, id := range images {
		if *id == nil {
			continue
		}
		image, there := now[**id]
		if *id = nil; there {
			*id = &image
		}
	}
	for i := range blocks {
		blocks[i].HTML = richtext.WithImages(blocks[i].HTML, now)
	}
	return nil
}

// imagesNow says which image each of these is now. The ones that are gone aren't in it.
func imagesNow(ctx context.Context, db rest.DB, ids []uuid.UUID) (map[uuid.UUID]uuid.UUID, error) {
	type image struct{ Was, Now uuid.UUID }
	files, err := rest.Rows[image](ctx, db, `SELECT id AS was, id AS now FROM image WHERE id = ANY ($1) UNION ALL SELECT old_id, image_id FROM image_link WHERE old_id = ANY ($1)`, ids)
	now := map[uuid.UUID]uuid.UUID{}
	for _, f := range files {
		now[f.Was] = f.Now
	}
	return now, err
}
