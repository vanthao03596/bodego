package design

import (
	"context"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// maxPages is how many a shop can have.
const maxPages = 100

// Page is one of the shop's own, such as about us: what customers see, a draft, or an older version.
type Page struct {
	Title       string  `json:"title"`
	Handle      string  `json:"handle" doc:"Its address on the website. The one it had before leads there too."`
	Description string  `json:"description" doc:"For search engines, and where people share it."`
	ShowTitle   bool    `json:"showTitle" doc:"Above the blocks."`
	InFooter    bool    `json:"inFooter" doc:"The footer of every page has a link to it."`
	Policy      string  `json:"policy" enum:",delivery,returns,payment,privacy,terms" doc:"The page of the website that this one takes the place of, also in the footer. Empty: none."`
	Blocks      []Block `json:"blocks" nullable:"false" doc:"From top to bottom."`
}

// PageSettings are what staff go on from: their draft, or what customers see.
type PageSettings struct {
	ID int64 `json:"id"`
	Page
	Visible     bool       `json:"visible" doc:"False: customers can't open it."`
	Address     string     `json:"address" doc:"The handle that customers use now. A draft can have another one."`
	PublishedAt *time.Time `json:"publishedAt" doc:"Null: customers have never seen it."`
	Draft       *Draft     `json:"draft" doc:"Null: this is what customers see, if it's visible."`
	Schedule    *Schedule  `json:"schedule" doc:"Null: nothing is scheduled."`
	WebURL      string     `json:"webUrl" doc:"Where the website is. Empty if the shop has none yet."`
}

// PageRow is a page in the list. What it's called is from what they'll see, as long as customers haven't seen it.
type PageRow struct {
	ID          int64      `json:"id"`
	Title       string     `json:"title"`
	Handle      string     `json:"handle"`
	Visible     bool       `json:"visible"`
	InFooter    bool       `json:"inFooter"`
	Policy      string     `json:"policy"`
	PublishedAt *time.Time `json:"publishedAt" doc:"Null: customers have never seen it."`
	Draft       bool       `json:"draft" doc:"There are changes that customers don't see."`
	Schedule    *Schedule  `json:"schedule" doc:"Null: nothing is scheduled."`
}

// PageFields are the parts of a page that were edited.
type PageFields struct {
	Title       rest.Field[string] `json:"title,omitzero" maxLength:"100" doc:"Empty only in a draft."`
	Handle      rest.Field[string] `json:"handle,omitzero" pattern:"^([a-z0-9]+(-[a-z0-9]+)*)?$" maxLength:"100" doc:"Empty: it's made from the title."`
	Description rest.Field[string] `json:"description,omitzero" maxLength:"300"`
	ShowTitle   rest.Field[bool]   `json:"showTitle,omitzero"`
	InFooter    rest.Field[bool]   `json:"inFooter,omitzero"`
	Policy      rest.Field[string] `json:"policy,omitzero" enum:",delivery,returns,payment,privacy,terms"`
	Blocks      *[]SavedBlock      `json:"blocks,omitempty" maxItems:"20" doc:"All of them."`
	Seen        rest.Seen          `json:"seen,omitempty"`
}

var page = document[Page]{
	table:   "website_page",
	subject: "website-pages",
	page:    true,
	live: func(ctx context.Context, db rest.DB, id int64) (Page, error) {
		return rest.Row[Page](ctx, db, `SELECT title, handle, description, show_title, in_footer, policy, `+blocksWhere("w.page_id = p.id")+` AS blocks FROM website_page p WHERE id = $1`, id)
	},
	store:  storePage,
	parts:  func(p *Page) parts { return parts{blocks: &p.Blocks} },
	check:  checkPage,
	settle: settlePage,
	logged: func(p Page, s state) any {
		return struct {
			Page
			state
		}{p, s}
	},
}

// with is the page after the changes.
func (p Page) with(in PageFields) (Page, error) {
	for _, f := range []struct {
		name string
		sent rest.Field[string]
		to   *string
	}{{"title", in.Title, &p.Title}, {"handle", in.Handle, &p.Handle}, {"description", in.Description, &p.Description}, {"policy", in.Policy, &p.Policy}} {
		if f.sent.Null {
			return p, rest.Invalid(f.name, msg.CantBeEmpty())
		}
		if f.sent.Sent {
			*f.to = strings.TrimSpace(f.sent.Value)
		}
	}
	if in.ShowTitle.Sent {
		p.ShowTitle = in.ShowTitle.Value
	}
	if in.InFooter.Sent {
		p.InFooter = in.InFooter.Value
	}
	if in.Blocks == nil {
		return p, nil
	}
	var err error
	p.Blocks, err = blocksOf(*in.Blocks)
	return p, err
}

// freeHandle makes an address from a title, with a number if another page has it already.
func freeHandle(ctx context.Context, db rest.DB, id int64, title string) (handle string, err error) {
	err = db.QueryRow(ctx, `WITH made AS (SELECT coalesce(nullif(trim(both '-' from left(regexp_replace(search_text($2), '[^a-z0-9]+', '-', 'g'), 90)), ''), 'trang') AS handle)
		SELECT x.handle FROM made, LATERAL (SELECT made.handle || CASE WHEN n = 1 THEN '' ELSE '-' || n END AS handle, n FROM generate_series(1, $3) n) x
		WHERE NOT EXISTS (SELECT 1 FROM website_page p WHERE p.handle = x.handle AND p.id <> $1) ORDER BY n LIMIT 1`, id, title, maxPages+1).Scan(&handle)
	return handle, err
}

func storePage(ctx context.Context, tx pgx.Tx, id int64, next Page) error {
	var before string
	var seen bool
	if err := tx.QueryRow(ctx, `SELECT handle, published_at IS NOT NULL FROM website_page WHERE id = $1`, id).Scan(&before, &seen); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE website_page SET title = $2, handle = $3, description = $4, show_title = $5, in_footer = $6, policy = $7, visible = true WHERE id = $1`,
		id, next.Title, next.Handle, next.Description, next.ShowTitle, next.InFooter, next.Policy); err != nil {
		return err
	}
	if seen && before != next.Handle {
		if _, err := tx.Exec(ctx, `INSERT INTO website_page_address (handle, page_id) VALUES ($1, $2) ON CONFLICT (handle) DO UPDATE SET page_id = EXCLUDED.page_id`, before, id); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM website_page_address WHERE handle = $1`, next.Handle); err != nil {
		return err
	}
	return saveBlocks(ctx, tx, &id, next.Blocks)
}

func (s *service) readPage(ctx context.Context, db rest.DB, id int64) (PageSettings, error) {
	out := PageSettings{ID: id, WebURL: s.webURL}
	err := db.QueryRow(ctx, `SELECT visible, handle, published_at FROM website_page WHERE id = $1`, id).Scan(&out.Visible, &out.Address, &out.PublishedAt)
	if err != nil {
		return out, err
	}
	if out.Page, out.Draft, err = page.read(ctx, db, id); err != nil {
		return out, err
	}
	out.Schedule, err = page.schedule(ctx, db, id)
	return out, err
}

func addPage(ctx context.Context, tx pgx.Tx, in PageFields) (id int64, err error) {
	next, err := Page{ShowTitle: true, Blocks: []Block{}}.with(in)
	if err != nil {
		return 0, err
	}
	if next.Title == "" {
		return 0, rest.Invalid("title", msg.CantBeEmpty())
	}
	// One at a time, so that nobody gets an address, or the last place, that someone else has just taken.
	if _, err := tx.Exec(ctx, `LOCK TABLE website_page IN SHARE ROW EXCLUSIVE MODE`); err != nil {
		return 0, err
	}
	var there int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM website_page`).Scan(&there); err != nil {
		return 0, err
	}
	if there >= maxPages {
		return 0, rest.Conflict(msg.TooManyPages(text.Count(maxPages)))
	}
	if next.Handle == "" {
		if next.Handle, err = freeHandle(ctx, tx, 0, next.Title); err != nil {
			return 0, err
		}
	}
	if err := tx.QueryRow(ctx, `INSERT INTO website_page (title, handle) VALUES ($1, $2) RETURNING id`, next.Title, next.Handle).Scan(&id); err != nil {
		return 0, err
	}
	if err := page.saveDraft(ctx, tx, id, next); err != nil {
		return 0, err
	}
	return id, activity.Changed(ctx, tx, page.subject, id, nil, page.logged(next, state{}))
}

func changePage(ctx context.Context, tx pgx.Tx, id int64, in PageFields) (Page, error) {
	return page.change(ctx, tx, id, in.Seen, func(now Page) (Page, error) { return now.with(in) })
}

// checkPage also gives the page an address, if it has none yet.
func checkPage(ctx context.Context, tx pgx.Tx, id int64, next *Page) (err error) {
	if next.Title == "" {
		return rest.Invalid("title", msg.CantBeEmpty())
	}
	if next.Handle == "" {
		if next.Handle, err = freeHandle(ctx, tx, id, next.Title); err != nil {
			return err
		}
	}
	var there bool
	var taken *string // The other page that is in this one's place.
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM website_page WHERE handle = $2 AND id <> $1), (SELECT title FROM website_page WHERE visible AND policy = $3 AND policy <> '' AND id <> $1)`,
		id, next.Handle, next.Policy).Scan(&there, &taken); err != nil {
		return err
	}
	if there {
		return rest.NewProblem(http.StatusConflict, "handle", msg.PageAddressTaken())
	}
	if taken != nil {
		return rest.NewProblem(http.StatusConflict, "policy", msg.PagePolicyTaken(*taken))
	}
	return checkBlocks(next.Blocks)
}

// settlePage lets the page stay at its address when another one has the new one by now, and in no policy's place when
// another one is there.
func settlePage(ctx context.Context, tx pgx.Tx, id int64, next *Page) error {
	return tx.QueryRow(ctx, `SELECT CASE WHEN EXISTS (SELECT 1 FROM website_page WHERE handle = $2 AND id <> $1) THEN handle ELSE $2 END,
		CASE WHEN EXISTS (SELECT 1 FROM website_page WHERE visible AND policy = $3 AND id <> $1) THEN '' ELSE $3 END FROM website_page WHERE id = $1`,
		id, next.Handle, next.Policy).Scan(&next.Handle, &next.Policy)
}

// publishPage is also how a hidden one gets back.
func publishPage(ctx context.Context, tx pgx.Tx, id int64, in PageFields) error {
	next, err := changePage(ctx, tx, id, in)
	if err != nil {
		return err
	}
	return page.show(ctx, tx, id, next)
}

func savePageDraft(ctx context.Context, tx pgx.Tx, id int64, in PageFields) error {
	next, err := changePage(ctx, tx, id, in)
	if err != nil {
		return err
	}
	return page.saveDraft(ctx, tx, id, next)
}

// hidePage leaves its draft alone.
func hidePage(ctx context.Context, tx pgx.Tx, id int64) error {
	if visible, err := page.visible(ctx, tx, id); err != nil || !visible {
		return err
	}
	now, err := page.live(ctx, tx, id)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE website_page SET visible = false WHERE id = $1`, id); err != nil {
		return err
	}
	return activity.Changed(ctx, tx, page.subject, id, page.logged(now, state{Visible: true}), page.logged(now, state{}))
}

func (s *service) registerPages(api huma.API) {
	edit := auth.Needs(auth.SettingsEdit)
	save := func(write func(context.Context, pgx.Tx, int64, PageFields) error) func(context.Context, *rest.Change[PageFields]) (*rest.Output[PageSettings], error) {
		return func(ctx context.Context, in *rest.Change[PageFields]) (*rest.Output[PageSettings], error) {
			return rest.Save(ctx, s.pool, func(tx pgx.Tx) (int64, error) { return in.ID, write(ctx, tx, in.ID, in.Body) }, s.readPage)
		}
	}
	rest.Handle(api, http.MethodGet, "/v1/website-pages", "List the pages of the shop's own", func(ctx context.Context, in *rest.ListQuery) (*rest.Output[rest.Page[PageRow]], error) {
		return rest.Reply(rest.Find[PageRow](ctx, s.pool, *in, rest.List{
			SQL: `SELECT * FROM (SELECT p.id, coalesce(CASE WHEN published_at IS NULL THEN coalesce(nullif(draft->>'title', ''), look->>'title') END, title) AS title,
				coalesce(CASE WHEN published_at IS NULL THEN coalesce(nullif(draft->>'handle', ''), look->>'handle') END, handle) AS handle, visible, in_footer, policy, published_at,
				draft IS NOT NULL AS draft, CASE WHEN s.id IS NOT NULL THEN ` + scheduleJSON + ` END AS schedule FROM website_page p LEFT JOIN website_schedule s ON s.page_id = p.id) p
				WHERE ` + rest.Found(`title || ' ' || handle`),
			Sorts: map[string]string{"": rest.ByText("title"), "title": rest.ByText("title")},
		}))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPost, "/v1/website-pages", "Add a page, as a draft", func(ctx context.Context, in *rest.Input[PageFields]) (*rest.Output[PageSettings], error) {
		return rest.Save(ctx, s.pool, func(tx pgx.Tx) (int64, error) { return addPage(ctx, tx, in.Body) }, s.readPage)
	}, rest.Created, edit, large)
	rest.Handle(api, http.MethodGet, "/v1/website-pages/{id}", "Get a page, or the draft of it", func(ctx context.Context, in *rest.ID) (*rest.Output[PageSettings], error) {
		return rest.Reply(s.readPage(ctx, s.pool, in.ID))
	}, auth.Everyone)
	rest.Handle(api, http.MethodPatch, "/v1/website-pages/{id}", "Show a page to customers, together with what is in the draft", save(publishPage), edit, large)
	rest.Handle(api, http.MethodPost, "/v1/website-pages/{id}/hide", "Hide a page from customers", func(ctx context.Context, in *rest.ID) (*rest.Output[PageSettings], error) {
		return rest.Save(ctx, s.pool, func(tx pgx.Tx) (int64, error) { return in.ID, hidePage(ctx, tx, in.ID) }, s.readPage)
	}, edit)
	rest.Handle(api, http.MethodDelete, "/v1/website-pages/{id}", "Delete a page, with its older versions", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.DeleteRow(ctx, s.pool, page.subject, "website_page", in.ID, s.readPage)
	}, edit)
	rest.Handle(api, http.MethodPatch, "/v1/website-pages/{id}/draft", "Change the draft of a page", save(savePageDraft), edit, large)
	rest.Handle(api, http.MethodDelete, "/v1/website-pages/{id}/draft", "Throw the draft of a page away", func(ctx context.Context, in *struct {
		rest.ID
		Discard
	}) (*struct{}, error) {
		return nil, page.discard(ctx, s.pool, in.ID.ID, in.SavedAt)
	}, edit)
	rest.Handle(api, http.MethodGet, "/v1/website-pages/{id}/versions", "List what a page was like before, the newest first", func(ctx context.Context, in *rest.ID) (*rest.Output[[]Version], error) {
		return rest.Reply(page.versions(ctx, s.pool, in.ID))
	}, auth.Everyone)
	rest.Handle(api, http.MethodGet, "/v1/website-pages/{id}/versions/{version}", "Get what a page was like", func(ctx context.Context, in *struct {
		rest.ID
		Version int64 `path:"version" minimum:"0" doc:"0: what customers see now."`
	}) (*rest.Output[Page], error) {
		return rest.Reply(page.version(ctx, s.pool, in.ID.ID, in.Version))
	}, auth.Everyone)
}
