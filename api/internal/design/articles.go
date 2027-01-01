package design

import (
	"context"
	"net/http"
	"unicode/utf8"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/richtext"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
	"github.com/vanthao03596/bodego/api/internal/translation"
)

// ArticleTranslation is an article that customers can read, in the shop's language and another one.
type ArticleTranslation struct {
	ID             int64  `json:"id" doc:"Of its block."`
	PageID         *int64 `json:"pageId" doc:"Of the page that it's on. Null: the home page."`
	PageTitle      string `json:"pageTitle" doc:"Empty for the home page."`
	Title          string `json:"title" doc:"Its first words."`
	HTML           string `json:"html" doc:"Safe to show as is."`
	TranslatedHTML string `json:"translatedHtml" doc:"Empty: customers read the original."`
	HTMLOutdated   bool   `json:"htmlOutdated" doc:"The original has changed since."`
}

// ArticleTranslationFields are the parts to translate. Sending one again says that it's still right.
type ArticleTranslationFields struct {
	TranslatedHTML rest.Field[string] `json:"translatedHtml,omitzero" maxLength:"50000" doc:"Anything but simple formatting and images of the library is taken out. Empty takes the translation away."`
	Seen           rest.Seen          `json:"seen,omitempty"`
}

// TranslatedArticle is an article in the list of what there is to translate.
type TranslatedArticle struct {
	ID        int64  `json:"id" doc:"Of its block."`
	PageTitle string `json:"pageTitle" doc:"Of the page that it's on. Empty for the home page."`
	Title     string `json:"title" doc:"Its first words."`
	State     string `json:"state" enum:"missing,outdated,done" doc:"outdated: the original has changed since."`
}

// ArticleQuery asks for one of the other languages that the website has. Exported, for Huma to look into it.
type ArticleQuery struct {
	Language text.Language `query:"language" required:"true"`
}

const (
	articleState = `CASE WHEN t.html IS NULL THEN 'missing' WHEN t.html_from <> md5(b.html) THEN 'outdated' ELSE 'done' END`
	articles     = `website_block b LEFT JOIN website_page p ON p.id = b.page_id LEFT JOIN article_translation t ON t.block_id = b.id AND t.language = @language WHERE b.type = 'article'`

	startLetters = 100
	maxLetters   = 50_000
)

// cleanArticle refuses one that isn't too long before, but is with its special letters written the safe way: the
// panel sends it back as it is.
func cleanArticle(field, sent string) (string, error) {
	html := richtext.Clean(sent)
	if utf8.RuneCountInString(html) > maxLetters {
		return "", rest.Invalid(field, msg.ArticleTooLong())
	}
	return html, nil
}

// saveArticleImages remembers which images the articles in these blocks show, in any language, for the library to keep them.
func saveArticleImages(ctx context.Context, tx pgx.Tx, blocks ...int64) error {
	_, err := tx.Exec(ctx, `WITH shown AS (
		  SELECT DISTINCT a.id AS block_id, found[1]::uuid AS image_id
		  FROM (SELECT id, html FROM website_block WHERE id = ANY ($1) UNION ALL SELECT block_id, html FROM article_translation WHERE block_id = ANY ($1)) a,
		    regexp_matches(a.html, '<img [^>]*src="/images/([0-9a-f-]{36})"', 'g') found),
		gone AS (DELETE FROM article_image o WHERE block_id = ANY ($1)
		  AND NOT EXISTS (SELECT 1 FROM shown s WHERE s.block_id = o.block_id AND s.image_id = o.image_id))
		INSERT INTO article_image (block_id, image_id) SELECT block_id, image_id FROM shown ON CONFLICT DO NOTHING`, blocks)
	return err
}

// renewTranslations does for the translations of an article that comes back what renew did for the article: an image in
// them can be another one by now, or be gone.
func renewTranslations(ctx context.Context, tx pgx.Tx, block int64) error {
	type translated struct{ Language, HTML string }
	list, err := rest.Rows[translated](ctx, tx, `SELECT language, html FROM article_translation WHERE block_id = $1`, block)
	if err != nil {
		return err
	}
	var images []uuid.UUID
	for _, t := range list {
		images = append(images, richtext.Images(t.HTML)...)
	}
	now, err := imagesNow(ctx, tx, images)
	if err != nil {
		return err
	}
	for _, t := range list {
		if _, err := tx.Exec(ctx, `UPDATE article_translation SET html = $3 WHERE block_id = $1 AND language = $2`, block, t.Language, richtext.WithImages(t.HTML, now)); err != nil {
			return err
		}
	}
	return nil
}

// forgetTranslations drops those of articles that can't come back, because no version or draft has them anymore.
func forgetTranslations(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, `DELETE FROM article_translation t WHERE NOT EXISTS (SELECT 1 FROM website_block WHERE id = t.block_id) AND NOT EXISTS (
		SELECT 1 FROM (SELECT look FROM website_version UNION ALL SELECT look FROM website_schedule UNION ALL SELECT draft FROM website_setting UNION ALL SELECT draft FROM website_page) v
		WHERE v.look @> jsonb_build_object('blocks', jsonb_build_array(jsonb_build_object('id', t.block_id))))`)
	return err
}

// startOf are the first words of a text.
func startOf(html string) string {
	words := []rune(richtext.Plain(html))
	if len(words) <= startLetters {
		return string(words)
	}
	return string(words[:startLetters]) + "…"
}

func readArticle(language text.Language) func(context.Context, rest.DB, int64) (ArticleTranslation, error) {
	return func(ctx context.Context, db rest.DB, id int64) (ArticleTranslation, error) {
		if _, err := translation.Other(ctx, db, language); err != nil {
			return ArticleTranslation{}, err
		}
		out, err := rest.Row[ArticleTranslation](ctx, db, `SELECT b.id, b.page_id, coalesce(p.title, '') AS page_title, '' AS title, b.html,
			coalesce(t.html, '') AS translated_html, `+articleState+` = 'outdated' AS html_outdated FROM `+articles+` AND b.id = @id`, pgx.NamedArgs{"id": id, "language": language})
		out.Title = startOf(out.HTML)
		return out, err
	}
}

func saveArticle(ctx context.Context, tx pgx.Tx, id int64, language text.Language, sent rest.Field[string]) error {
	if !sent.Sent {
		return nil
	}
	html, err := cleanArticle("translatedHtml", sent.Value)
	if err != nil {
		return err
	}
	if richtext.IsEmpty(html) {
		if _, err := tx.Exec(ctx, `DELETE FROM article_translation WHERE block_id = $1 AND language = $2`, id, language); err != nil {
			return err
		}
	} else if _, err := tx.Exec(ctx, `INSERT INTO article_translation (block_id, language, html, html_from) SELECT id, $2, $3, md5(html) FROM website_block WHERE id = $1
		ON CONFLICT (block_id, language) DO UPDATE SET html = excluded.html, html_from = excluded.html_from`, id, language, html); err != nil {
		return err
	}
	return saveArticleImages(ctx, tx, id)
}

func (s *service) registerArticles(api huma.API) {
	rest.Handle(api, http.MethodGet, "/v1/translations/articles", "List articles to translate", func(ctx context.Context, in *struct {
		rest.ListQuery
		ArticleQuery
		Todo bool `query:"todo" doc:"Only what isn't done."`
	}) (*rest.Output[rest.Page[TranslatedArticle]], error) {
		if _, err := translation.Other(ctx, s.pool, in.Language); err != nil {
			return nil, err
		}
		page, err := rest.Find[TranslatedArticle](ctx, s.pool, in.ListQuery, rest.List{
			// The first words, whatever is around them. The rest of a long article stays where it is.
			SQL: `SELECT b.id, coalesce(p.title, '') AS page_title, left(b.html, 2000) AS title, ` + articleState + ` AS state FROM ` + articles + `
				AND (NOT @todo OR ` + articleState + ` <> 'done') AND ` + rest.Found(`concat_ws(' ', p.title, regexp_replace(b.html, '<[^>]*>', ' ', 'g'))`),
			Args:  pgx.NamedArgs{"language": in.Language, "todo": in.Todo},
			Sorts: map[string]string{"": rest.ByText("page_title"), "title": rest.ByText("page_title")},
		})
		for i := range page.Items {
			page.Items[i].Title = startOf(page.Items[i].Title)
		}
		return rest.Reply(page, err)
	}, auth.Needs(auth.ProductsView))

	type OneArticle struct { // Exported, for Huma to look into it.
		rest.ID
		Language text.Language `path:"language"`
	}
	rest.Handle(api, http.MethodGet, "/v1/website-articles/{id}/translations/{language}", "Get an article to translate", func(ctx context.Context, in *OneArticle) (*rest.Output[ArticleTranslation], error) {
		return rest.Reply(readArticle(in.Language)(ctx, s.pool, in.ID.ID))
	}, auth.Needs(auth.ProductsView))
	rest.Handle(api, http.MethodPatch, "/v1/website-articles/{id}/translations/{language}", "Translate an article", func(ctx context.Context, in *struct {
		OneArticle
		Body ArticleTranslationFields
	}) (*rest.Output[ArticleTranslation], error) {
		return activity.Update(ctx, s.pool, "website-articles", "website_block", in.ID.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			return in.ID.ID, saveArticle(ctx, tx, in.ID.ID, in.Language, in.Body.TranslatedHTML)
		}, readArticle(in.Language))
	}, auth.Needs(auth.SettingsEdit))
}
