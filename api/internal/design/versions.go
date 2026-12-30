package design

import (
	"context"
	"net/http"
	"reflect"
	"slices"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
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

func versions(ctx context.Context, db rest.DB) ([]Version, error) {
	return rest.Rows[Version](ctx, db, `SELECT * FROM (SELECT 0::bigint AS id, published_at, published_by FROM website_setting
		UNION ALL SELECT id, published_at, published_by FROM website_version) v ORDER BY id = 0 DESC, id DESC`)
}

func version(ctx context.Context, db rest.DB, id int64) (look Look, err error) {
	if id == 0 {
		return live(ctx, db)
	}
	if err := db.QueryRow(ctx, `SELECT look FROM website_version WHERE id = $1`, id).Scan(&look); err != nil {
		return look, err
	}
	return look, renew(ctx, db, &look)
}

// keepVersion puts what customers saw until now with the older ones.
func keepVersion(ctx context.Context, tx pgx.Tx, before Look) error {
	if _, err := tx.Exec(ctx, `INSERT INTO website_version (look, published_at, published_by) SELECT $1, published_at, published_by FROM website_setting`, before); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE website_setting SET published_at = now(), published_by = $1`, auth.User(ctx).Name); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `DELETE FROM website_version WHERE id <= (SELECT id FROM website_version ORDER BY id DESC OFFSET $1 LIMIT 1)`, maxVersions)
	return err
}

func dropDraft(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, `UPDATE website_setting SET draft = NULL, draft_at = NULL, draft_by = '', draft_image_ids = '{}'`)
	return err
}

// saveDraft takes what isn't finished too. A draft that says the same as what customers see is none.
func (s *service) saveDraft(ctx context.Context, tx pgx.Tx, in Fields) error {
	next, err := s.change(ctx, tx, in)
	if err != nil {
		return err
	}
	if err := renew(ctx, tx, &next); err != nil {
		return err
	}
	now, err := live(ctx, tx)
	if err != nil {
		return err
	}
	if reflect.DeepEqual(next, now) {
		return dropDraft(ctx, tx)
	}
	images := []uuid.UUID{}
	for _, id := range next.images() {
		if *id != nil {
			images = append(images, **id)
		}
	}
	_, err = tx.Exec(ctx, `UPDATE website_setting SET draft = $1, draft_at = now(), draft_by = $2, draft_image_ids = $3`, next, auth.User(ctx).Name, images)
	return err
}

func (s *service) discard(ctx context.Context, savedAt time.Time) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var at *time.Time
		if err := tx.QueryRow(ctx, `SELECT draft_at FROM website_setting WHERE id = $1 FOR UPDATE`, only).Scan(&at); err != nil {
			return err
		}
		if at != nil && !at.Equal(savedAt) {
			return rest.NewProblem(http.StatusConflict, "seen", msg.ChangedBySomeoneElse())
		}
		return dropDraft(ctx, tx)
	})
}

// link is where a look says what something is about. The ID is null when it's about nothing.
type link struct {
	kind string
	id   **int64
	name *string
}

func (l *Look) links() (all []link) {
	for i := range l.Blocks {
		b := &l.Blocks[i]
		all = append(all, link{"collection", &b.CollectionID, &b.CollectionTitle}, link{b.Link, &b.LinkID, &b.LinkTitle})
		for j := range b.Banners {
			x := &b.Banners[j]
			all = append(all, link{x.Link, &x.LinkID, &x.LinkTitle})
		}
	}
	return all
}

func (l *Look) images() []**uuid.UUID {
	all := []**uuid.UUID{&l.LogoImageID}
	for i := range l.Blocks {
		all = append(all, &l.Blocks[i].ImageID)
		for j := range l.Blocks[i].Banners {
			all = append(all, &l.Blocks[i].Banners[j].ImageID, &l.Blocks[i].Banners[j].PhoneImageID)
		}
	}
	return all
}

// renew brings a look that was kept as JSON up to date: what it's about can have another name by now, or another image,
// or be gone. A field that Look gets later is empty in the ones from before, so it needs its first value here.
func renew(ctx context.Context, db rest.DB, look *Look) error {
	type thing struct {
		Kind string
		ID   int64
	}
	links, images := look.links(), look.images()
	var ids []int64
	for _, l := range links {
		if *l.id != nil {
			ids = append(ids, **l.id)
		}
	}
	for _, b := range look.Blocks {
		for _, c := range b.Categories {
			ids = append(ids, c.ID)
		}
	}
	type named struct {
		thing
		Name string
	}
	rows, err := rest.Rows[named](ctx, db, `SELECT 'category' AS kind, id, name FROM category WHERE id = ANY ($1)
		UNION ALL SELECT 'collection', id, title FROM collection WHERE id = ANY ($1) UNION ALL SELECT 'product', id, title FROM product WHERE id = ANY ($1)`, ids)
	if err != nil {
		return err
	}
	names := map[thing]string{}
	for _, row := range rows {
		names[row.thing] = row.Name
	}
	for i := range look.Blocks {
		// As when it's deleted while customers see the block: it's hidden, instead of showing something that nobody chose.
		b := &look.Blocks[i]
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

	var kept []uuid.UUID
	for _, id := range images {
		if *id != nil {
			kept = append(kept, **id)
		}
	}
	type image struct{ Was, Now uuid.UUID }
	files, err := rest.Rows[image](ctx, db, `SELECT id AS was, id AS now FROM image WHERE id = ANY ($1) UNION ALL SELECT old_id, image_id FROM image_link WHERE old_id = ANY ($1)`, kept)
	if err != nil {
		return err
	}
	for _, id := range images {
		if *id == nil {
			continue
		}
		at := slices.IndexFunc(files, func(f image) bool { return f.Was == **id })
		if *id = nil; at >= 0 {
			*id = &files[at].Now
		}
	}
	return nil
}
