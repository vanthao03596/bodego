// Package catalog manages products, their variants and collections.
package catalog

import (
	"context"
	"errors"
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
	"github.com/vanthao03596/bodego/api/internal/richtext"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// ProductRow is a product in the list.
type ProductRow struct {
	ID           int64      `json:"id"`
	Title        string     `json:"title"`
	Status       string     `json:"status" enum:"draft,active,archived"`
	Category     *string    `json:"category"`
	VariantCount int64      `json:"variantCount"`
	MinPrice     *int64     `json:"minPrice"`
	MaxPrice     *int64     `json:"maxPrice"`
	Available    *int64     `json:"available" doc:"Units that can be sold, over all locations. Null when no variant tracks stock."`
	ImageID      *uuid.UUID `json:"imageId" doc:"The first image, at /images/{id}."`
	Fit          int        `json:"-"` // For rest.List.BestFirst.
}

// Product is a product with everything the edit page needs.
type Product struct {
	ID          int64             `json:"id"`
	Title       string            `json:"title"`
	Handle      string            `json:"handle"`
	Status      string            `json:"status" enum:"draft,active,archived"`
	Description string            `json:"description" doc:"HTML that is safe to show as is."`
	Images      []ProductImage    `json:"images" nullable:"false"`
	CategoryID  *int64            `json:"categoryId"`
	Specs       []ProductSpec     `json:"specs" nullable:"false"`
	Attributes  map[string]string `json:"attributes" doc:"Specs that only this product has. Customers see them after the others."`
	Options     []Option          `json:"options" nullable:"false"`
	Variants    []VariantDetail   `json:"variants" nullable:"false"`
	Channels    []Publication     `json:"channels" nullable:"false"`
}

// Publication puts a product on sale on a channel, from a date on.
type Publication struct {
	ChannelID int64      `json:"channelId" minimum:"1"`
	PublishAt *time.Time `json:"publishAt" required:"false" doc:"Leave out to sell it right away."`
}

// Option is something the customer chooses, such as size.
type Option struct {
	Name    string   `json:"name" minLength:"1" maxLength:"50"`
	Display string   `json:"display,omitempty" enum:"buttons,dropdown,color,image" doc:"How customers choose a value. Colors come from /v1/colors, by name; images from the variants. Left out, it stays as it is, or buttons for a new option."`
	Values  []string `json:"values" minItems:"1" maxItems:"100" nullable:"false"`
}

// Variant is one combination of option values: the thing that is sold.
type Variant struct {
	ID             int64       `json:"id,omitempty" minimum:"0" doc:"Leave out for a new variant."`
	OptionValues   []string    `json:"optionValues" nullable:"false" doc:"One value per option, in the order of options."`
	ImageIDs       []uuid.UUID `json:"imageIds" required:"false" nullable:"false" maxItems:"30" uniqueItems:"true" doc:"Some of the product's images. The first one stands for the variant, or without any the product's first."`
	Price          int64       `json:"price" minimum:"0"`
	CompareAtPrice *int64      `json:"compareAtPrice" minimum:"0" required:"false"`
	SKU            string      `json:"sku" maxLength:"64" required:"false"`
	// Not the same as null, which clears it: a page that never showed the cost must not.
	UnitCost         rest.Field[int64] `json:"unitCost,omitzero" minimum:"0" maximum:"1000000000000" doc:"Left out for people who may not see costs. Stays as it is when it's left out."`
	WeightG          int32             `json:"weightG" minimum:"0" required:"false"`
	Tracked          bool              `json:"tracked"`
	RequiresShipping bool              `json:"requiresShipping"`
	Taxable          bool              `json:"taxable"`
	Oversell         bool              `json:"oversell" doc:"Keep selling when out of stock."`
	InitialStock     int64             `json:"initialStock,omitempty" minimum:"0" maximum:"1000000" doc:"Only for a new variant: units in stock at the first location."`
}

// VariantDetail adds what the server knows about a variant.
type VariantDetail struct {
	Variant
	Title           string `json:"title"`
	InventoryItemID int64  `json:"inventoryItemId"`
	Available       int64  `json:"available"`
}

// ProductFields are the parts of a product that can be edited. Options and
// variants describe each other, so they are always sent together.
type ProductFields struct {
	Title       rest.Field[string]            `json:"title,omitzero" minLength:"1" maxLength:"200"`
	Handle      rest.Field[string]            `json:"handle,omitzero" pattern:"^[a-z0-9]+(-[a-z0-9]+)*$" maxLength:"200"`
	Status      rest.Field[string]            `json:"status,omitzero" enum:"draft,active,archived"`
	Description rest.Field[string]            `json:"description,omitzero" maxLength:"50000" doc:"HTML. Anything but simple formatting and images of the library is taken out."`
	Images      *[]ProductImage               `json:"images,omitempty" maxItems:"30" doc:"In order; the first one is the main image."`
	Specs       *[]ProductSpecFields          `json:"specs,omitempty" maxItems:"200" doc:"All of them. They don't have to be in the template of the category."`
	Attributes  rest.Field[map[string]string] `json:"attributes,omitzero"`
	CategoryID  rest.Field[int64]             `json:"categoryId,omitzero"`
	Channels    *[]Publication                `json:"channels,omitempty" maxItems:"100"`
	Options     *[]Option                     `json:"options,omitempty" maxItems:"3"`
	Variants    *[]Variant                    `json:"variants,omitempty" minItems:"1" maxItems:"500"`
	Seen        rest.Seen                     `json:"seen,omitempty"`
}

const selectProduct = `
		SELECT p.id, p.title, p.handle, p.status, p.description, p.category_id, p.attributes, ` + productSpecs + ` AS specs,
		       (SELECT coalesce(json_agg(json_build_object('id', m.image_id, 'alt', m.alt) ORDER BY m.position), '[]') FROM product_image m WHERE m.product_id = p.id) AS images,
		       (SELECT coalesce(json_agg(json_build_object('name', o.name, 'display', o.display, 'values',
		          (SELECT coalesce(json_agg(v.name ORDER BY v.position, v.id), '[]') FROM product_option_value v WHERE v.option_id = o.id))
		          ORDER BY o.position, o.id), '[]') FROM product_option o WHERE o.product_id = p.id) AS options,
		       (SELECT coalesce(json_agg(json_build_object(
		          'id', v.id, 'imageIds', v.image_ids, 'title', v.title, 'price', v.price, 'compareAtPrice', v.compare_at_price, 'taxable', v.taxable,
		          'oversell', v.oversell, 'inventoryItemId', i.id, 'sku', coalesce(i.sku, ''), 'unitCost', i.unit_cost,
		          'weightG', i.weight_g, 'tracked', i.tracked, 'requiresShipping', i.requires_shipping,
		          'available', (SELECT coalesce(sum(s.available), 0) FROM stock_level s WHERE s.inventory_item_id = i.id),
		          'optionValues', (SELECT coalesce(json_agg(ov.name ORDER BY o.position, o.id), '[]')
		             FROM variant_option_value x JOIN product_option o ON o.id = x.option_id
		             JOIN product_option_value ov ON ov.id = x.option_value_id WHERE x.variant_id = v.id))
		          ORDER BY v.position, v.id), '[]')
		        FROM product_variant v JOIN inventory_item i ON i.id = v.inventory_item_id WHERE v.product_id = p.id) AS variants,
		       (SELECT coalesce(json_agg(json_build_object('channelId', x.channel_id, 'publishAt', x.publish_at) ORDER BY x.channel_id), '[]')
		        FROM product_publication x WHERE x.product_id = p.id) AS channels
		FROM product p WHERE p.id = `

func readProduct(ctx context.Context, db rest.DB, id int64) (Product, error) {
	p, err := rest.Row[Product](ctx, db, selectProduct+`$1`, id)
	hideCosts(ctx, &p)
	return p, err
}

// readProducts reads several at once, in the order of their IDs.
func readProducts(ctx context.Context, db rest.DB, ids []int64) ([]Product, error) {
	products, err := rest.Rows[Product](ctx, db, selectProduct+`ANY ($1) ORDER BY p.id`, ids)
	for i := range products {
		hideCosts(ctx, &products[i])
	}
	return products, err
}

func hideCosts(ctx context.Context, p *Product) {
	if !auth.Can(ctx, auth.CostsView) {
		for i := range p.Variants {
			p.Variants[i].UnitCost = rest.Field[int64]{}
		}
	}
}

// Register adds the product and collection routes.
func Register(api huma.API, pool *pgxpool.Pool, jobs *river.Client[pgx.Tx]) {
	// Prices, titles, specs and attributes decide which collections a product is in.
	refresh := func(ctx context.Context, tx pgx.Tx, products ...int64) error {
		_, err := jobs.InsertTx(ctx, tx, RebuildArgs{ProductIDs: products}, nil)
		return err
	}
	registerCollections(api, pool)
	registerCategories(api, pool)
	registerChannels(api, pool)
	registerColors(api, pool)
	registerSpecs(api, pool, refresh)
	registerTranslations(api, pool)
	registerPriceLists(api, pool)

	type listInput struct {
		rest.ListQuery
		Status     []string `query:"status,explode" enum:"draft,active,archived"`
		ChannelID  int64    `query:"channelId" minimum:"0" doc:"Only products on this channel, also if their date is still to come."`
		CategoryID int64    `query:"categoryId" minimum:"0"`
	}
	activity.List(api, pool, "/v1/products", "List products", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[ProductRow]], error) {
		return rest.Reply(rest.Find[ProductRow](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT p.id, p.title, p.status, (SELECT name FROM category WHERE id = p.category_id) AS category,
				(SELECT count(*) FROM product_variant v WHERE v.product_id = p.id) AS variant_count,
				(SELECT min(price) FROM product_variant v WHERE v.product_id = p.id) AS min_price,
				(SELECT max(price) FROM product_variant v WHERE v.product_id = p.id) AS max_price,
				(SELECT sum(coalesce(s.available, 0))::bigint FROM product_variant v JOIN inventory_item i ON i.id = v.inventory_item_id AND i.tracked
				 LEFT JOIN stock_level s ON s.inventory_item_id = i.id WHERE v.product_id = p.id) AS available,
				(SELECT m.image_id FROM product_image m WHERE m.product_id = p.id ORDER BY m.position LIMIT 1) AS image_id,
				` + rest.Fit(`p.search`) + ` AS fit
				FROM product p
				WHERE (@q = '' OR EXISTS (SELECT 1 FROM product x LEFT JOIN product_variant v ON v.product_id = x.id LEFT JOIN inventory_item i ON i.id = v.inventory_item_id
					WHERE x.id = p.id AND ` + rest.FoundByWord(`concat_ws(' ', x.handle, x.search, v.search, i.search)`) + `))
				AND (cardinality(@status::text[]) = 0 OR p.status = ANY (@status))
				AND (@channel = 0 OR EXISTS (SELECT 1 FROM product_publication x WHERE x.product_id = p.id AND x.channel_id = @channel))
				AND (@category = 0 OR p.category_id = @category)`,
			Args:      pgx.NamedArgs{"status": append([]string{}, in.Status...), "channel": in.ChannelID, "category": in.CategoryID},
			Sorts:     map[string]string{"": rest.ByText("title"), "title": rest.ByText("title"), "price": "min_price", "available": "available", "id": "id"},
			PageFirst: true, BestFirst: true,
		}))
	}, auth.Needs(auth.ProductsView))

	type variantRow struct {
		ID           int64      `json:"id"`
		ProductID    int64      `json:"productId"`
		ProductTitle string     `json:"productTitle"`
		Title        string     `json:"title"`
		Price        int64      `json:"price"`
		Tracked      bool       `json:"tracked"`
		Available    int64      `json:"available"`
		ImageID      *uuid.UUID `json:"imageId" doc:"The variant's own image, or else the product's first."`
		Color        *Paint     `json:"color" doc:"What its color looks like, if an option shows as colors."`
		Fit          int        `json:"-"` // For rest.List.BestFirst.
	}
	const variantText = `concat_ws(' ', p.search, v.search, i.search)`
	type variantInput struct {
		rest.ListQuery
		ChannelID  int64   `query:"channelId" minimum:"0" doc:"Only what is on sale on this channel now."`
		ProductIDs []int64 `query:"productIds,explode" maxItems:"100" doc:"Only variants of these products, on sale or not."`
	}
	rest.Handle(api, http.MethodGet, "/v1/variants", "Search the variants on sale", func(ctx context.Context, in *variantInput) (*rest.Output[rest.Page[variantRow]], error) {
		return rest.Reply(rest.Find[variantRow](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT v.id, p.id AS product_id, p.title AS product_title, v.title, v.price, i.tracked,
				(SELECT coalesce(sum(s.available), 0)::bigint FROM stock_level s WHERE s.inventory_item_id = i.id) AS available,
				coalesce(v.image_id, (SELECT m.image_id FROM product_image m WHERE m.product_id = p.id ORDER BY m.position LIMIT 1)) AS image_id,
				variant_color(v.id) AS color, ` + rest.Fit(variantText) + ` AS fit
				FROM product_variant v JOIN product p ON p.id = v.product_id JOIN inventory_item i ON i.id = v.inventory_item_id
				WHERE CASE WHEN cardinality(@products::bigint[]) > 0 THEN p.id = ANY (@products) ELSE p.status = 'active'
				-- on_channel, for all products at once.
				AND (@channel::bigint = 0 OR p.id IN (SELECT product_id FROM product_publication WHERE channel_id = @channel AND publish_at <= now())) END
				AND ` + rest.FoundByWord(variantText),
			Args:      pgx.NamedArgs{"channel": in.ChannelID, "products": append([]int64{}, in.ProductIDs...)},
			Sorts:     map[string]string{"": rest.ByText("product_title")},
			PageFirst: true, BestFirst: true,
		}))
	}, auth.Needs(auth.ProductsView))

	rest.Handle(api, http.MethodGet, "/v1/products/{id}", "Get a product", func(ctx context.Context, in *rest.ID) (*rest.Output[Product], error) {
		return rest.Reply(readProduct(ctx, pool, in.ID))
	}, auth.Needs(auth.ProductsView))

	registerBatch(api, pool, refresh)
	registerSpecSheets(api, pool, refresh)
	registerProductSheets(api, pool, refresh)

	rest.Handle(api, http.MethodPost, "/v1/products", "Add a product", func(ctx context.Context, in *rest.Input[ProductFields]) (*rest.Output[Product], error) {
		if in.Body.Variants == nil {
			return nil, rest.Invalid("variants", msg.EnterPrice())
		}
		return activity.Save(ctx, pool, "products", 0, func(tx pgx.Tx) (int64, error) {
			id, err := productColumns(in.Body).Insert(ctx, tx, "product")
			if err != nil {
				return 0, err
			}
			if err := saveProductParts(ctx, tx, id, in.Body); err != nil {
				return 0, err
			}
			return id, refresh(ctx, tx, id)
		}, readProduct)
	}, rest.Created, auth.Needs(auth.ProductsEdit))

	rest.Handle(api, http.MethodPatch, "/v1/products/{id}", "Change a product", func(ctx context.Context, in *rest.Change[ProductFields]) (*rest.Output[Product], error) {
		return activity.Update(ctx, pool, "products", "product", in.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			if err := productColumns(in.Body).Update(ctx, tx, "product", in.ID); err != nil {
				return 0, err
			}
			if err := saveProductParts(ctx, tx, in.ID, in.Body); err != nil {
				return 0, err
			}
			return in.ID, refresh(ctx, tx, in.ID)
		}, readProduct)
	}, auth.Needs(auth.ProductsEdit))

	rest.Handle(api, http.MethodDelete, "/v1/products/{id}", "Delete a product", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "products", in.ID, func(tx pgx.Tx) error {
			// Variants first: their option values would block deleting the options.
			if err := deleteVariants(ctx, tx, in.ID, nil); err != nil {
				return err
			}
			return rest.Changed(tx.Exec(ctx, `DELETE FROM product WHERE id = $1`, in.ID))
		}, readProduct)
	}, auth.Needs(auth.ProductsDelete))
}

func productColumns(in ProductFields) *rest.Columns {
	var c rest.Columns
	c.Add("title", in.Title)
	c.Add("handle", in.Handle)
	c.Add("status", in.Status)
	in.Description.Value = richtext.Clean(in.Description.Value)
	c.Add("description", in.Description)
	c.Add("category_id", in.CategoryID)
	c.Add("attributes", in.Attributes)
	return &c
}

func saveProductParts(ctx context.Context, tx pgx.Tx, id int64, in ProductFields) error {
	if in.Description.Sent {
		if err := saveDescribed(ctx, tx, id); err != nil {
			return err
		}
	}
	if in.Channels != nil {
		if err := savePublications(ctx, tx, id, *in.Channels); err != nil {
			return err
		}
	}
	if in.Images != nil {
		if err := saveImages(ctx, tx, id, *in.Images); err != nil {
			return err
		}
	}
	if in.Specs != nil {
		if err := saveSpecs(ctx, tx, id, *in.Specs); err != nil {
			return err
		}
	}
	if in.Options == nil && in.Variants == nil {
		return nil
	}
	if in.Options == nil || in.Variants == nil {
		return rest.Invalid("variants", msg.OptionsWithoutVariants())
	}
	if err := checkVariants(*in.Options, *in.Variants); err != nil {
		return err
	}
	return saveVariants(ctx, tx, id, *in.Options, *in.Variants)
}

func savePublications(ctx context.Context, tx pgx.Tx, id int64, channels []Publication) error {
	keep := make([]int64, len(channels))
	for i, p := range channels {
		keep[i] = p.ChannelID
	}
	if _, err := tx.Exec(ctx, `DELETE FROM product_publication WHERE product_id = $1 AND channel_id <> ALL ($2)`, id, keep); err != nil {
		return err
	}
	batch := &pgx.Batch{}
	for _, p := range channels {
		// Without a date: on sale now, or since the day it already was.
		batch.Queue(`INSERT INTO product_publication (channel_id, product_id, publish_at) VALUES ($1, $2, coalesce($3, now()))
			ON CONFLICT (channel_id, product_id) DO UPDATE SET publish_at = coalesce($3, least(product_publication.publish_at, now()))`,
			p.ChannelID, id, p.PublishAt)
	}
	return tx.SendBatch(ctx, batch).Close()
}

func checkVariants(options []Option, variants []Variant) error {
	names := map[string]bool{}
	for _, o := range options {
		if names[o.Name] {
			return rest.Invalid("options", msg.OptionNameTwice())
		}
		names[o.Name] = true
		if len(slices.Compact(slices.Sorted(slices.Values(o.Values)))) != len(o.Values) {
			return rest.Invalid("options", msg.OptionValueTwice(o.Name))
		}
	}
	seen := map[string]bool{}
	for _, v := range variants {
		if len(v.OptionValues) != len(options) {
			return rest.Invalid("variants", msg.VariantNeedsEveryOption())
		}
		for i, value := range v.OptionValues {
			if !slices.Contains(options[i].Values, value) {
				return rest.Invalid("variants", msg.NotAValueOfOption(options[i].Name, value))
			}
		}
		key := strings.Join(v.OptionValues, "\x00")
		if seen[key] {
			return rest.Invalid("variants", msg.VariantTwice())
		}
		seen[key] = true
	}
	return nil
}

// deleteVariants removes the product's variants except the ones in keep. The
// inventory items stay, because orders and the stock history refer to them, but
// give up their SKU so that a new variant can use it.
func deleteVariants(ctx context.Context, tx pgx.Tx, productID int64, keep []int64) error {
	// In the order in which receive_transfer changes what items cost, or the two could wait for each other.
	if _, err := tx.Exec(ctx, `SELECT 1 FROM inventory_item WHERE id IN (SELECT inventory_item_id FROM product_variant WHERE product_id = $1)
		ORDER BY id FOR NO KEY UPDATE`, productID); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `
		WITH gone AS (DELETE FROM product_variant WHERE product_id = $1 AND id <> ALL (coalesce($2::bigint[], '{}')) RETURNING inventory_item_id)
		UPDATE inventory_item SET sku = NULL WHERE id IN (SELECT inventory_item_id FROM gone)`, productID, keep)
	return err
}

// saveVariants makes the product's options and variants equal to the given ones.
// Variants keep their ID, and with it their stock, sales and price-list prices.
func saveVariants(ctx context.Context, tx pgx.Tx, productID int64, options []Option, variants []Variant) error {
	keep := []int64{}
	for _, v := range variants {
		if v.ID != 0 {
			keep = append(keep, v.ID)
		}
	}
	var known int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM product_variant WHERE product_id = $1 AND id = ANY ($2)`, productID, keep).Scan(&known); err != nil {
		return err
	}
	if known != len(keep) {
		return rest.Conflict(msg.VariantsChanged())
	}
	if !auth.Can(ctx, auth.ProductsDelete) {
		// Also when it isn't tracked: turning that off first must not be a way around this.
		var stocked bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM product_variant v JOIN stock_level s USING (inventory_item_id)
			WHERE v.product_id = $1 AND v.id <> ALL ($2) AND (s.available <> 0 OR s.committed <> 0 OR s.unavailable <> 0 OR s.incoming <> 0))`,
			productID, keep).Scan(&stocked); err != nil {
			return err
		}
		if stocked {
			return rest.Forbidden(msg.RoleCantDeleteStockedVariants())
		}
	}
	if err := deleteVariants(ctx, tx, productID, keep); err != nil {
		return err
	}

	// Options and values are matched by name, so renaming one replaces it.
	if _, err := tx.Exec(ctx, `DELETE FROM variant_option_value WHERE product_id = $1`, productID); err != nil {
		return err
	}
	names := make([]string, len(options))
	for i, o := range options {
		names[i] = o.Name
	}
	if _, err := tx.Exec(ctx, `DELETE FROM product_option WHERE product_id = $1 AND name <> ALL ($2)`, productID, names); err != nil {
		return err
	}
	// Free every SKU first, so two variants can swap theirs.
	if _, err := tx.Exec(ctx, `UPDATE inventory_item SET sku = NULL
		WHERE id IN (SELECT inventory_item_id FROM product_variant WHERE product_id = $1)`, productID); err != nil {
		return err
	}
	if err := writeVariants(ctx, tx, 0, productParts{productID, options, variants}); err != nil {
		return err
	}
	// The database only checks the first one.
	var strange bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT unnest(image_ids) FROM product_variant WHERE product_id = $1
		EXCEPT SELECT image_id FROM product_image WHERE product_id = $1)`, productID).Scan(&strange); err != nil {
		return err
	}
	if strange {
		return rest.Conflict(msg.VariantImageNotOfProduct())
	}
	return nil
}

// productParts are the options and variants of one product.
type productParts struct {
	id       int64
	options  []Option
	variants []Variant
}

// writeVariants saves the options and variants of products, after what they no longer
// have is gone. First stock goes to the location, or for 0 to the one that orders ship
// from first. Statements go in batches, so that many variants don't each wait for the
// database a few times. The first one that fails, in order, is the error.
func writeVariants(ctx context.Context, tx pgx.Tx, location int64, products ...productParts) error {
	optionIDs := make([][]int64, len(products))
	batch := &pgx.Batch{}
	for n, p := range products {
		optionIDs[n] = make([]int64, len(p.options))
		for i, o := range p.options {
			batch.Queue(`INSERT INTO product_option AS o (product_id, name, position, display) VALUES ($1, $2, $3, coalesce(nullif($4, ''), 'buttons'))
				ON CONFLICT (product_id, name) DO UPDATE SET position = EXCLUDED.position, display = coalesce(nullif($4, ''), o.display) RETURNING id`,
				p.id, o.Name, i+1, o.Display).QueryRow(scan(&optionIDs[n][i]))
		}
	}
	if err := tx.SendBatch(ctx, batch).Close(); err != nil {
		return err
	}
	valueIDs := make([][][]int64, len(products))
	batch = &pgx.Batch{}
	for n, p := range products {
		valueIDs[n] = make([][]int64, len(p.options))
		for i, o := range p.options {
			batch.Queue(`DELETE FROM product_option_value WHERE option_id = $1 AND name <> ALL ($2)`, optionIDs[n][i], o.Values)
			valueIDs[n][i] = make([]int64, len(o.Values))
			for j, value := range o.Values {
				batch.Queue(`INSERT INTO product_option_value (option_id, name, position) VALUES ($1, $2, $3)
					ON CONFLICT (option_id, name) DO UPDATE SET position = EXCLUDED.position RETURNING id`, optionIDs[n][i], value, j+1).QueryRow(scan(&valueIDs[n][i][j]))
			}
		}
	}
	if err := tx.SendBatch(ctx, batch).Close(); err != nil {
		return err
	}

	saved := make([][]savedVariant, len(products))
	batch = &pgx.Batch{}
	for n, p := range products {
		saved[n] = make([]savedVariant, len(p.variants))
		for i, v := range p.variants {
			queueVariant(ctx, batch, p.id, i+1, v, location, &saved[n][i])
		}
	}
	if err := tx.SendBatch(ctx, batch).Close(); err != nil {
		return err
	}
	actor := auth.User(ctx).ID
	batch = &pgx.Batch{}
	for n, p := range products {
		for i, v := range p.variants {
			now := saved[n][i]
			if now.resumed { // Orders didn't touch its stock in the meantime.
				batch.Queue(`SELECT resume_tracking($1, $2)`, now.item, actor)
			}
			if now.location != 0 {
				batch.Queue(`SELECT move_stock(gen_random_uuid(), $1, $2, $3::integer, 0, 'initial', NULL, NULL, $4)`, now.location, now.item, v.InitialStock, actor)
			}
			for j, value := range v.OptionValues {
				batch.Queue(`INSERT INTO variant_option_value (product_id, variant_id, option_id, option_value_id) VALUES ($1, $2, $3, $4)`,
					p.id, now.id, optionIDs[n][j], valueIDs[n][j][slices.Index(p.options[j].Values, value)])
			}
		}
	}
	return tx.SendBatch(ctx, batch).Close()
}

// scan reads the row of a statement in a batch.
func scan(into ...any) func(pgx.Row) error {
	return func(row pgx.Row) error { return row.Scan(into...) }
}

// savedVariant is what the database answered to queueVariant.
type savedVariant struct {
	id, item int64
	resumed  bool  // Its stock is tracked again.
	location int64 // Where its first stock goes, if it has any.
}

func queueVariant(ctx context.Context, batch *pgx.Batch, productID int64, position int, v Variant, location int64, saved *savedVariant) {
	title := "Default Title"
	if len(v.OptionValues) > 0 {
		title = strings.Join(v.OptionValues, " / ")
	}
	sku := strings.TrimSpace(v.SKU)
	setCost := v.UnitCost.Sent && auth.Can(ctx, auth.CostsView)
	var cost *int64
	if setCost && !v.UnitCost.Null {
		cost = &v.UnitCost.Value
	}
	if v.ID != 0 {
		batch.Queue(`UPDATE product_variant SET title = $2, position = $3, price = $4, compare_at_price = $5, taxable = $6, oversell = $7, image_ids = coalesce($8::uuid[], '{}')
			WHERE id = $1 RETURNING id, inventory_item_id`,
			v.ID, title, position, v.Price, v.CompareAtPrice, v.Taxable, v.Oversell, v.ImageIDs).QueryRow(scan(&saved.id, &saved.item))
		batch.Queue(`UPDATE inventory_item SET sku = nullif($2, ''), tracked = $3, requires_shipping = $4, weight_g = $5,
			unit_cost = CASE WHEN $6 THEN $7 ELSE unit_cost END WHERE id = (SELECT inventory_item_id FROM product_variant WHERE id = $1) RETURNING new.tracked AND NOT old.tracked`,
			v.ID, sku, v.Tracked, v.RequiresShipping, v.WeightG, setCost, cost).QueryRow(scan(&saved.resumed))
		return
	}
	batch.Queue(`WITH item AS (INSERT INTO inventory_item (sku, tracked, requires_shipping, unit_cost, weight_g) VALUES (nullif($1, ''), $2, $3, $4, $5) RETURNING id)
		INSERT INTO product_variant (product_id, inventory_item_id, title, position, price, compare_at_price, taxable, oversell, image_ids)
		SELECT $6, id, $7, $8, $9, $10, $11, $12, coalesce($13::uuid[], '{}') FROM item RETURNING id, inventory_item_id`,
		sku, v.Tracked, v.RequiresShipping, cost, v.WeightG,
		productID, title, position, v.Price, v.CompareAtPrice, v.Taxable, v.Oversell, v.ImageIDs).QueryRow(scan(&saved.id, &saved.item))
	if !v.Tracked || v.InitialStock == 0 {
		return
	}
	batch.Queue(`SELECT id FROM location WHERE $1::bigint = 0 OR id = $1 ORDER BY priority, id LIMIT 1`, location).QueryRow(func(row pgx.Row) error {
		if !auth.Can(ctx, auth.InventoryAdjust) {
			return rest.Forbidden(msg.RoleCantEnterStock())
		}
		err := row.Scan(&saved.location)
		if errors.Is(err, pgx.ErrNoRows) {
			return rest.Invalid("variants", msg.AddLocationFirst())
		}
		return err
	})
}
