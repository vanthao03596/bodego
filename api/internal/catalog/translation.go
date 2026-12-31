package catalog

import (
	"context"
	"net/http"
	"strings"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/richtext"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
	"github.com/vanthao03596/bodego/api/internal/translation"
)

// Word is a name or a short text in the shop's language and another one. Products share them.
type Word struct {
	ID        string `json:"id"`
	Kind      string `json:"kind" enum:"category,collection,option,spec,delivery,banner" doc:"What it names. The same word can be another one there. option and spec: also their values."`
	Name      string `json:"name" doc:"In the shop's language."`
	Of        string `json:"of" doc:"What it is a value of, such as Size. Empty for a name."`
	Text      string `json:"text" doc:"In the other language. Empty: customers read the name."`
	Same      bool   `json:"same" doc:"It looks the same in every language, such as XL or 128GB."`
	Suggested string `json:"suggested" db:"-" doc:"What every shop calls it, if it's a common one that has no translation."`
}

// WordFields translates a name.
type WordFields struct {
	Kind string `json:"kind" enum:"category,collection,option,spec,delivery,banner"`
	Name string `json:"name" minLength:"1" maxLength:"5000"`
	Text string `json:"text" maxLength:"5000" doc:"Empty takes the translation away."`
}

// ProductTranslation is a product in the shop's language and another one.
type ProductTranslation struct {
	ID                    int64  `json:"id"`
	Title                 string `json:"title"`
	Description           string `json:"description" doc:"HTML that is safe to show as is."`
	TranslatedTitle       string `json:"translatedTitle" doc:"Empty: customers read the original."`
	TranslatedDescription string `json:"translatedDescription"`
	TitleOutdated         bool   `json:"titleOutdated" doc:"The original has changed since."`
	DescriptionOutdated   bool   `json:"descriptionOutdated"`
	Words                 []Word `json:"words" nullable:"false" doc:"The other names on its page. Changing one changes it for every product."`
}

// ProductTranslationFields are the parts to translate. Sending one again says that it's still right.
type ProductTranslationFields struct {
	TranslatedTitle       rest.Field[string] `json:"translatedTitle,omitzero" maxLength:"200"`
	TranslatedDescription rest.Field[string] `json:"translatedDescription,omitzero" maxLength:"50000" doc:"HTML. Anything but simple formatting and images of the library is taken out."`
	Words                 []WordFields       `json:"words,omitempty" maxItems:"500"`
	Seen                  rest.Seen          `json:"seen,omitempty"`
}

// TranslatedProduct is a product in the list of what there is to translate.
type TranslatedProduct struct {
	ID              int64      `json:"id"`
	Title           string     `json:"title"`
	ImageID         *uuid.UUID `json:"imageId"`
	TranslatedTitle string     `json:"translatedTitle"`
	State           string     `json:"state" enum:"missing,outdated,done" doc:"missing: its title or its description has no translation. outdated: an original has changed since."`
}

// ToTranslate counts what customers still read in the shop's language.
type ToTranslate struct {
	Kind  string `json:"kind" enum:"product,article,category,collection,option,spec,delivery,banner"`
	Count int64  `json:"count" doc:"Products that aren't done, or names without a translation."`
}

// alike is whether the name w.name needs no translation: sizes and numbers with a unit.
const alike = `w.name ~ '^([SMLX]{1,5}|[0-9][0-9 .,/x\u00D7%+-]*[A-Za-z]{0,3})$'`

// words are the names that customers read, in SQL, with the product that has them. Every product has its own rows
// for the same options. The ones that aren't of a product have none. What is scheduled can be translated before
// customers see it.
const words = `(
	SELECT 'category' AS kind, name, '' AS of, NULL::bigint AS product_id FROM category
	UNION ALL SELECT 'category', c.name, '', p.id FROM product p JOIN category c ON c.id = p.category_id
	UNION ALL SELECT 'collection', title, '', NULL FROM collection
	UNION ALL SELECT 'delivery', name, '', NULL FROM shipping_method
	UNION ALL SELECT 'banner', x, '', NULL FROM website_banner, unnest(ARRAY[title, body, button]) x WHERE x <> ''
	UNION ALL SELECT 'banner', x, '', NULL FROM website_block, unnest(ARRAY[title, body, button]) x WHERE x <> ''
	UNION ALL SELECT 'banner', x, '', NULL FROM website_item i JOIN website_block b ON b.id = i.block_id, unnest(ARRAY[CASE b.type WHEN 'questions' THEN i.title END, i.body, i.detail]) x WHERE x <> ''
	UNION ALL SELECT 'banner', x, '', NULL FROM website_page, unnest(ARRAY[title, description]) x WHERE published_at IS NOT NULL AND x <> ''
	UNION ALL SELECT 'banner', x #>> '{}', '', NULL FROM website_schedule, unnest(ARRAY['$.title', '$.description', '$.blocks[*].title', '$.blocks[*].body', '$.blocks[*].button',
	    '$.blocks[*].banners[*].title', '$.blocks[*].banners[*].body', '$.blocks[*].banners[*].button',
	    '$.blocks[*] ? (@.type == "questions").items[*].title', '$.blocks[*].items[*].body', '$.blocks[*].items[*].detail']::jsonpath[]) p, jsonb_path_query(look, p) x WHERE x <> '""'
	UNION ALL SELECT 'option', name, '', product_id FROM product_option
	UNION ALL SELECT 'option', v.name, o.name, o.product_id FROM product_option_value v JOIN product_option o ON o.id = v.option_id
	UNION ALL SELECT 'spec', t.group_name, '', p.id FROM product p JOIN category_spec t ON t.category_id = p.category_id
	UNION ALL SELECT 'spec', s.name, '', x.product_id FROM product_spec x JOIN spec s ON s.id = x.spec_id
	UNION ALL SELECT 'spec', s.unit, s.name, x.product_id FROM product_spec x JOIN spec s ON s.id = x.spec_id WHERE s.unit <> ''
	UNION ALL SELECT 'spec', coalesce(v.name, x.text), s.name, x.product_id FROM product_spec x JOIN spec s ON s.id = x.spec_id LEFT JOIN spec_value v ON v.id = x.value_id
	  WHERE coalesce(v.name, x.text) <> ''
	UNION ALL SELECT 'spec', unnest(ARRAY[a.key, a.value]), unnest(ARRAY['', a.key]), p.id FROM product p, jsonb_each_text(p.attributes) a WHERE a.value <> '')`

// selectWords has each name once, with its translation into @language.
const selectWords = `SELECT md5(w.kind || w.name) AS id, w.kind, w.name, coalesce(string_agg(DISTINCT nullif(w.of, ''), ', '), '') AS of,
	coalesce(t.text, '') AS text, ` + alike + ` AS same
	FROM ` + words + ` w LEFT JOIN product p ON p.id = w.product_id
	LEFT JOIN word_translation t ON t.language = @language AND t.kind = w.kind AND md5(t.name) = md5(w.name)
	WHERE coalesce(p.status, '') <> 'archived'`

// wordPlace sorts a name right before its values: two spaces come before anything that a longer name can have there.
const wordPlace = `concat_ws('  ', nullif(of, ''), name)`

// productStates has what is left to do for each product "p" with its translation "t".
const productStates = `CASE WHEN t.title IS NULL OR t.title = '' OR (t.description = '' AND p.description <> '') THEN 'missing'
	WHEN t.title_from <> md5(p.title) OR (t.description <> '' AND t.description_from <> md5(p.description)) THEN 'outdated' ELSE 'done' END`

// language is one that the website has, other than the shop's.
type language text.Language

// LanguageQuery asks for one of them. Exported, for Huma to look into it.
type LanguageQuery struct {
	Language text.Language `query:"language" required:"true"`
}

// suggest fills in the words that the program knows by itself.
func (l language) suggest(shop text.Language, list []Word) {
	for i := range list {
		if w := &list[i]; w.Text == "" && !w.Same {
			w.Suggested = text.Between(shop, text.Language(l), w.Name)
		}
	}
}

func registerTranslations(api huma.API, pool *pgxpool.Pool) {
	rest.Handle(api, http.MethodGet, "/v1/translations", "Count what isn't translated", func(ctx context.Context, in *LanguageQuery) (*rest.Output[[]ToTranslate], error) {
		if _, err := translation.Other(ctx, pool, in.Language); err != nil {
			return nil, err
		}
		return rest.Reply(rest.Rows[ToTranslate](ctx, pool, `
			SELECT 'product' AS kind, count(*) FROM product p LEFT JOIN product_translation t ON t.product_id = p.id AND t.language = @language
			WHERE p.status <> 'archived' AND `+productStates+` <> 'done'
			UNION ALL SELECT 'article', count(*) FROM website_block b LEFT JOIN article_translation t ON t.block_id = b.id AND t.language = @language
			WHERE b.type = 'article' AND (t.html IS NULL OR t.html_from <> md5(b.html))
			UNION ALL SELECT k.kind, count(w.id) FROM unnest(ARRAY['category', 'collection', 'option', 'spec', 'delivery', 'banner']) k (kind)
			LEFT JOIN (`+selectWords+` GROUP BY w.kind, w.name, t.text) w ON w.kind = k.kind AND w.text = '' AND NOT w.same GROUP BY k.kind`,
			pgx.NamedArgs{"language": in.Language}))
	}, auth.Needs(auth.ProductsView))

	rest.Handle(api, http.MethodGet, "/v1/translations/products", "List products to translate", func(ctx context.Context, in *struct {
		rest.ListQuery
		LanguageQuery
		Todo bool `query:"todo" doc:"Only what isn't done."`
	}) (*rest.Output[rest.Page[TranslatedProduct]], error) {
		if _, err := translation.Other(ctx, pool, in.Language); err != nil {
			return nil, err
		}
		return rest.Reply(rest.Find[TranslatedProduct](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT p.id, p.title, (SELECT m.image_id FROM product_image m WHERE m.product_id = p.id ORDER BY m.position LIMIT 1) AS image_id,
				coalesce(t.title, '') AS translated_title, ` + productStates + ` AS state
				FROM product p LEFT JOIN product_translation t ON t.product_id = p.id AND t.language = @language
				WHERE p.status <> 'archived' AND (NOT @todo OR ` + productStates + ` <> 'done') AND ` + rest.Found(`concat_ws(' ', p.title, t.title)`),
			Args:  pgx.NamedArgs{"language": in.Language, "todo": in.Todo},
			Sorts: map[string]string{"": rest.ByText("title")},
		}))
	}, auth.Needs(auth.ProductsView))

	rest.Handle(api, http.MethodGet, "/v1/translations/words", "List names to translate", func(ctx context.Context, in *struct {
		rest.ListQuery
		LanguageQuery
		Kind string `query:"kind" required:"true" enum:"category,collection,option,spec,delivery,banner"`
		Todo bool   `query:"todo" doc:"Only what isn't translated."`
	}) (*rest.Output[rest.Page[Word]], error) {
		shop, err := translation.Other(ctx, pool, in.Language)
		if err != nil {
			return nil, err
		}
		page, err := rest.Find[Word](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT * FROM (` + selectWords + ` AND w.kind = @kind GROUP BY w.kind, w.name, t.text) w
				WHERE (NOT @todo OR text = '' AND NOT same) AND ` + rest.Found(`concat_ws(' ', name, of, text)`),
			Args:  pgx.NamedArgs{"language": in.Language, "kind": in.Kind, "todo": in.Todo},
			Sorts: map[string]string{"": rest.ByText(wordPlace)},
		})
		language(in.Language).suggest(shop, page.Items)
		return rest.Reply(page, err)
	}, auth.Needs(auth.ProductsView))

	rest.Handle(api, http.MethodPut, "/v1/translations/words", "Translate names", func(ctx context.Context, in *struct {
		Body struct {
			Language text.Language `json:"language"`
			Words    []WordFields  `json:"words" minItems:"1" maxItems:"500" nullable:"false"`
		}
	}) (*struct{}, error) {
		to := language(in.Body.Language)
		if _, err := translation.Other(ctx, pool, in.Body.Language); err != nil {
			return nil, err
		}
		return nil, pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			before, err := to.said(ctx, tx, in.Body.Words)
			if err != nil {
				return err
			}
			if err := to.saveWords(ctx, tx, in.Body.Words); err != nil {
				return err
			}
			after, err := to.said(ctx, tx, in.Body.Words)
			if err != nil {
				return err
			}
			return activity.Changed(ctx, tx, "translations", 0, before, after)
		})
	}, auth.Needs(auth.ProductsEdit))

	type OneProduct struct { // Exported, for Huma to look into it.
		rest.ID
		Language text.Language `path:"language"`
	}
	rest.Handle(api, http.MethodGet, "/v1/products/{id}/translations/{language}", "Get a product to translate", func(ctx context.Context, in *OneProduct) (*rest.Output[ProductTranslation], error) {
		return rest.Reply(language(in.Language).product(ctx, pool, in.ID.ID))
	}, auth.Needs(auth.ProductsView))
	rest.Handle(api, http.MethodPatch, "/v1/products/{id}/translations/{language}", "Translate a product", func(ctx context.Context, in *struct {
		OneProduct
		Body ProductTranslationFields
	}) (*rest.Output[ProductTranslation], error) {
		return activity.Update(ctx, pool, "products", "product", in.ID.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			clean := in.Body.TranslatedDescription
			clean.Value = richtext.Clean(clean.Value)
			for field, value := range map[string]rest.Field[string]{"title": in.Body.TranslatedTitle, "description": clean} {
				if !value.Sent {
					continue
				}
				if _, err := tx.Exec(ctx, `INSERT INTO product_translation (product_id, language, `+field+`, `+field+`_from) SELECT id, $2, $3, md5(`+field+`) FROM product WHERE id = $1
					ON CONFLICT (product_id, language) DO UPDATE SET `+field+` = excluded.`+field+`, `+field+`_from = excluded.`+field+`_from`,
					in.ID.ID, in.Language, strings.TrimSpace(value.Value)); err != nil {
					return 0, err
				}
			}
			if clean.Sent {
				if err := saveDescribed(ctx, tx, in.ID.ID); err != nil {
					return 0, err
				}
			}
			return in.ID.ID, language(in.Language).saveWords(ctx, tx, in.Body.Words)
		}, language(in.Language).product)
	}, auth.Needs(auth.ProductsEdit))
}

func (l language) product(ctx context.Context, db rest.DB, id int64) (ProductTranslation, error) {
	shop, err := translation.Other(ctx, db, text.Language(l))
	if err != nil {
		return ProductTranslation{}, err
	}
	args := pgx.NamedArgs{"id": id, "language": l}
	out, err := rest.Row[ProductTranslation](ctx, db, `
		SELECT p.id, p.title, p.description, coalesce(t.title, '') AS translated_title, coalesce(t.description, '') AS translated_description,
		       coalesce(t.title <> '' AND t.title_from <> md5(p.title), false) AS title_outdated,
		       coalesce(t.description <> '' AND t.description_from <> md5(p.description), false) AS description_outdated,
		       (SELECT coalesce(json_agg(w ORDER BY array_position(ARRAY['category', 'option', 'spec'], w.kind), `+rest.ByText(wordPlace)+`), '[]')
		        FROM (`+selectWords+` AND w.product_id = @id GROUP BY w.kind, w.name, t.text) w) AS words
		FROM product p LEFT JOIN product_translation t ON t.product_id = p.id AND t.language = @language WHERE p.id = @id`, args)
	l.suggest(shop, out.Words)
	return out, err
}

// translations are what the log compares.
type translations struct {
	Title string `json:"title"` // The language's.
	Words []Word `json:"words"`
}

// said reads the translations of names, also of ones that nothing has.
func (l language) said(ctx context.Context, db rest.DB, list []WordFields) (translations, error) {
	kinds, names, _ := split(list)
	found, err := rest.Rows[Word](ctx, db, `SELECT md5(w.kind || w.name) AS id, w.kind, w.name, '' AS of, coalesce(t.text, '') AS text, false AS same
		FROM (SELECT DISTINCT * FROM unnest($2::text[], $3::text[]) u (kind, name)) w
		LEFT JOIN word_translation t ON t.language = $1 AND t.kind = w.kind AND md5(t.name) = md5(w.name) ORDER BY w.kind, w.name`, l, kinds, names)
	return translations{text.Language(l).Name(), found}, err
}

func (l language) saveWords(ctx context.Context, tx pgx.Tx, list []WordFields) error {
	settings := auth.Can(ctx, auth.SettingsEdit)
	for _, w := range list {
		if w.Kind == "delivery" && !settings {
			return rest.Forbidden(msg.RoleCantChangeShipping())
		}
		if w.Kind == "banner" && !settings {
			return rest.Forbidden(msg.RoleCantChangeWebsite())
		}
	}
	kinds, names, texts := split(list)
	if _, err := tx.Exec(ctx, `DELETE FROM word_translation t USING unnest($2::text[], $3::text[]) w (kind, name)
		WHERE t.language = $1 AND t.kind = w.kind AND md5(t.name) = md5(w.name)`, l, kinds, names); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `INSERT INTO word_translation (language, kind, name, text)
		SELECT DISTINCT ON (kind, name) $1, kind, name, text FROM unnest($2::text[], $3::text[], $4::text[]) WITH ORDINALITY w (kind, name, text, n) WHERE text <> '' ORDER BY kind, name, n DESC
		ON CONFLICT (language, kind, md5(name)) DO UPDATE SET text = excluded.text`, l, kinds, names, texts)
	return err
}

func split(list []WordFields) (kinds, names, texts []string) {
	for _, w := range list {
		kinds, names, texts = append(kinds, w.Kind), append(names, w.Name), append(texts, strings.TrimSpace(w.Text))
	}
	return kinds, names, texts
}
