package catalog

import (
	"cmp"
	"context"
	"fmt"
	"html"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// Staff add many products at once from an Excel file. The panel makes the file and
// reads it; this works out which products are in it, and what is wrong with them.

// ProductSheet is what staff filled in, as text.
type ProductSheet struct {
	Rows          []ProductSheetRow `json:"rows" minItems:"1" maxItems:"5000" nullable:"false"`
	Status        string            `json:"status" enum:"draft,active"`
	ChannelIDs    []int64           `json:"channelIds" maxItems:"100" uniqueItems:"true" nullable:"false" doc:"Where the products are on sale."`
	LocationID    int64             `json:"locationId,omitempty" minimum:"1" doc:"Where the stock is. Left out, it's the location that orders ship from first."`
	AddCategories bool              `json:"addCategories,omitempty" doc:"Add the categories that aren't there yet. Without it, their products have none."`
	Preview       bool              `json:"preview,omitempty" doc:"Only say what would be added."`
}

// ProductSheetRow is one variant. Rows with the same title are one product.
type ProductSheetRow struct {
	Line           int    `json:"line" minimum:"1" doc:"Where it is in the file, for messages."`
	Title          string `json:"title,omitempty" doc:"Empty when it's another variant of the product above."`
	Category       string `json:"category,omitempty"`
	Description    string `json:"description,omitempty" doc:"Plain text, or HTML."`
	Option1        string `json:"option1,omitempty" doc:"What the customer chooses, such as Size. Enough on one row of a product."`
	Value1         string `json:"value1,omitempty"`
	Option2        string `json:"option2,omitempty"`
	Value2         string `json:"value2,omitempty"`
	Option3        string `json:"option3,omitempty"`
	Value3         string `json:"value3,omitempty"`
	SKU            string `json:"sku,omitempty"`
	Price          string `json:"price,omitempty" doc:"This and the other numbers: digits only."`
	CompareAtPrice string `json:"compareAtPrice,omitempty"`
	UnitCost       string `json:"unitCost,omitempty"`
	WeightG        string `json:"weightG,omitempty"`
	Stock          string `json:"stock,omitempty"`
}

// ProductSheetResult says what was added, or would be.
type ProductSheetResult struct {
	Products       int                   `json:"products"`
	Variants       int                   `json:"variants"`
	Stock          int64                 `json:"stock" doc:"Units, of all variants."`
	Items          []ProductSheetItem    `json:"items" nullable:"false" doc:"The first of the products."`
	Existing       int                   `json:"existing" doc:"How many products were left out because the shop has one with that title."`
	ExistingTitles []string              `json:"existingTitles" nullable:"false" doc:"The first of them."`
	Skipped        int                   `json:"skipped" doc:"How many products were left out because of a problem."`
	Problems       []ProductSheetProblem `json:"problems" nullable:"false" doc:"The first of them."`
	ProblemCount   int                   `json:"problemCount"`
	NewCategories  []string              `json:"newCategories" nullable:"false" doc:"Categories that the shop doesn't have yet."`
}

// ProductSheetItem is a product to add.
type ProductSheetItem struct {
	Line     int      `json:"line"`
	Title    string   `json:"title"`
	Category string   `json:"category"`
	Options  []Option `json:"options" nullable:"false"`
	Variants int      `json:"variants"`
	MinPrice int64    `json:"minPrice"`
	MaxPrice int64    `json:"maxPrice"`
	Stock    int64    `json:"stock"`
}

// ProductSheetProblem is why a product was left out.
type ProductSheetProblem struct {
	Line    int    `json:"line"`
	Column  string `json:"column" doc:"The field of the row."`
	Message string `json:"message"`
}

func registerProductSheets(api huma.API, pool *pgxpool.Pool, refresh func(context.Context, pgx.Tx, ...int64) error) {
	rest.Handle(api, http.MethodPost, "/v1/products/import", "Add many products from a file", func(ctx context.Context, in *rest.Input[ProductSheet]) (*rest.Output[ProductSheetResult], error) {
		for _, r := range in.Body.Rows {
			if r.UnitCost != "" && !auth.Can(ctx, auth.CostsView) {
				return nil, huma.Error403Forbidden("Vai trò của bạn không được nhập giá vốn. Hãy bỏ cột này.")
			}
			if r.Stock != "" && !auth.Can(ctx, auth.InventoryAdjust) {
				return nil, huma.Error403Forbidden("Vai trò của bạn không được nhập tồn kho. Hãy bỏ cột này.")
			}
		}
		out := &rest.Output[ProductSheetResult]{}
		return out, pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) (err error) {
			out.Body, err = importProducts(ctx, tx, in.Body, refresh)
			return err
		})
	}, auth.Needs(auth.ProductsEdit), func(op *huma.Operation) { op.MaxBodyBytes = maxSheetBody })
}

// newProduct is a product of a file, on its way into the database.
type newProduct struct {
	title, handle, category, description string
	rows                                 []ProductSheetRow
	options                              []Option
	variants                             []Variant
	wrong                                bool
}

// textKey is how the database compares a text, and what it searches it by.
type textKey struct{ same, plain string }

// productSheet is a ProductSheet being read.
type productSheet struct {
	ProductSheet
	result ProductSheetResult
	keys   map[string]textKey // Of titles and categories.
}

func importProducts(ctx context.Context, tx pgx.Tx, in ProductSheet, refresh func(context.Context, pgx.Tx, ...int64) error) (ProductSheetResult, error) {
	s := productSheet{ProductSheet: in, result: ProductSheetResult{
		Items: []ProductSheetItem{}, ExistingTitles: []string{}, Problems: []ProductSheetProblem{}, NewCategories: []string{},
	}}
	if err := s.readKeys(ctx, tx); err != nil {
		return s.result, err
	}
	products, err := s.leaveOutExisting(ctx, tx, s.group())
	if err != nil {
		return s.result, err
	}
	for _, p := range products {
		s.read(p)
	}
	if err := s.checkSKUs(ctx, tx, products); err != nil {
		return s.result, err
	}
	products = slices.DeleteFunc(products, func(p *newProduct) bool {
		if p.wrong {
			s.result.Skipped++
		}
		return p.wrong
	})
	slices.SortStableFunc(s.result.Problems, func(a, b ProductSheetProblem) int { return cmp.Compare(a.Line, b.Line) })
	s.result.ProblemCount = len(s.result.Problems)
	s.result.Problems = s.result.Problems[:min(maxListed, len(s.result.Problems))]
	for i := range s.result.Problems {
		p := &s.result.Problems[i]
		p.Message = text.Of(ctx).Translate(p.Message)
	}

	categories, err := s.readCategories(ctx, tx, products)
	if err != nil {
		return s.result, err
	}
	s.count(products, categories)
	if in.Preview || len(products) == 0 {
		return s.result, nil
	}
	return s.result, s.save(ctx, tx, products, categories, refresh)
}

func (s *productSheet) problem(p *newProduct, line int, column, message string) {
	p.wrong = true
	s.result.Problems = append(s.result.Problems, ProductSheetProblem{Line: line, Column: column, Message: message})
}

// readKeys tidies up the texts and finds out how they compare.
func (s *productSheet) readKeys(ctx context.Context, tx pgx.Tx) error {
	texts := make([]string, 0, 2*len(s.Rows))
	for i := range s.Rows {
		r := &s.Rows[i]
		for _, text := range []*string{&r.Title, &r.Category, &r.Option1, &r.Value1, &r.Option2, &r.Value2, &r.Option3, &r.Value3, &r.SKU} {
			*text = oneLine(*text)
		}
		texts = append(texts, r.Title, r.Category)
	}
	slices.Sort(texts)
	s.keys = map[string]textKey{}
	rows, err := tx.Query(ctx, `SELECT t, color_key(t), search_text(t) FROM unnest($1::text[]) t`, slices.Compact(texts))
	if err != nil {
		return err
	}
	var text string
	var key textKey
	_, err = pgx.ForEachRow(rows, []any{&text, &key.same, &key.plain}, func() error {
		s.keys[text] = key
		return nil
	})
	return err
}

// group puts the rows of each product together, in the order of the file.
func (s *productSheet) group() []*newProduct {
	var products []*newProduct
	byTitle := map[string]*newProduct{}
	var last *newProduct
	for _, r := range s.Rows {
		if r.Title != "" {
			key := s.keys[r.Title].same
			if last = byTitle[key]; last == nil {
				last = &newProduct{title: r.Title}
				byTitle[key], products = last, append(products, last)
			}
		} else if last == nil {
			// Nothing above it. The rows below it are no better.
			last = &newProduct{}
			products = append(products, last)
		}
		last.rows = append(last.rows, r)
	}
	return products
}

// leaveOutExisting is what makes it safe to import a file again after fixing the
// rows with a problem.
func (s *productSheet) leaveOutExisting(ctx context.Context, tx pgx.Tx, products []*newProduct) ([]*newProduct, error) {
	keys := make([]string, len(products))
	for i, p := range products {
		keys[i] = s.keys[p.title].same
	}
	const key = `color_key(regexp_replace(title, '\s+', ' ', 'g'))`
	rows, err := tx.Query(ctx, `SELECT DISTINCT `+key+` FROM product WHERE `+key+` = ANY ($1)`, keys)
	if err != nil {
		return nil, err
	}
	found, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return nil, err
	}
	there := map[string]bool{}
	for _, k := range found {
		there[k] = true
	}
	return slices.DeleteFunc(products, func(p *newProduct) bool {
		if p.title == "" || !there[s.keys[p.title].same] {
			return false
		}
		s.result.Existing++
		if len(s.result.ExistingTitles) < maxListed {
			s.result.ExistingTitles = append(s.result.ExistingTitles, p.title)
		}
		return true
	}), nil
}

// read works out the product from its rows, and what is wrong with it.
func (s *productSheet) read(p *newProduct) {
	first := p.rows[0].Line
	switch {
	case p.title == "":
		s.problem(p, first, "title", "Nhập tên sản phẩm.")
		return
	case utf8.RuneCountInString(p.title) > 200:
		s.problem(p, first, "title", "Tên dài quá 200 ký tự.")
	case handleOf(s.keys[p.title].plain) == "":
		s.problem(p, first, "title", "Tên cần có ít nhất một chữ cái hoặc chữ số.")
	}
	s.readShared(p)
	if s.readOptions(p) {
		s.readCombinations(p)
	}
	for i, r := range p.rows {
		v := &p.variants[i]
		if v.SKU = r.SKU; utf8.RuneCountInString(r.SKU) > 64 {
			s.problem(p, r.Line, "sku", "SKU dài quá 64 ký tự.")
		}
		if strings.TrimSpace(r.Price) == "" {
			s.problem(p, r.Line, "price", "Nhập giá.")
		}
		v.Price = s.number(p, r.Line, "price", r.Price)
		if strings.TrimSpace(r.CompareAtPrice) != "" {
			price := s.number(p, r.Line, "compareAtPrice", r.CompareAtPrice)
			v.CompareAtPrice = &price
		}
		if strings.TrimSpace(r.UnitCost) != "" {
			v.UnitCost = rest.Field[int64]{Sent: true, Value: s.number(p, r.Line, "unitCost", r.UnitCost)}
		}
		v.WeightG = int32(s.number(p, r.Line, "weightG", r.WeightG)) //nolint:gosec // At most 10,000,000.
		v.InitialStock = s.number(p, r.Line, "stock", r.Stock)
	}
}

// readShared reads what is the same for all variants. It's enough on one row.
func (s *productSheet) readShared(p *newProduct) {
	categoryLine, descriptionLine := 0, 0
	for _, r := range p.rows {
		if r.Category != "" {
			if p.category == "" {
				p.category, categoryLine = r.Category, r.Line
				if utf8.RuneCountInString(r.Category) > 100 {
					s.problem(p, r.Line, "category", "Tên danh mục dài quá 100 ký tự.")
				}
			} else if s.keys[r.Category].same != s.keys[p.category].same {
				s.problem(p, r.Line, "category", fmt.Sprintf("Khác với danh mục “%s” ở dòng %d của cùng sản phẩm.", shorten(p.category), categoryLine))
			}
		}
		if text := strings.TrimSpace(r.Description); text != "" {
			if descriptionLine == 0 {
				p.description, descriptionLine = text, r.Line
			} else if text != p.description {
				s.problem(p, r.Line, "description", fmt.Sprintf("Khác với mô tả ở dòng %d của cùng sản phẩm.", descriptionLine))
			}
		}
	}
	if p.description = descriptionHTML(p.description); utf8.RuneCountInString(p.description) > 50_000 {
		s.problem(p, descriptionLine, "description", "Mô tả quá dài.")
	}
}

// options are the names and values of a row, by column.
func (r ProductSheetRow) options() [3]struct{ name, value string } {
	return [3]struct{ name, value string }{{r.Option1, r.Value1}, {r.Option2, r.Value2}, {r.Option3, r.Value3}}
}

// readOptions finds the options with their values, and starts the variants. It's
// false when some are missing.
func (s *productSheet) readOptions(p *newProduct) bool {
	p.variants = make([]Variant, len(p.rows))
	for i := range p.variants {
		p.variants[i] = Variant{OptionValues: []string{}, Tracked: true, RequiresShipping: true, Taxable: true}
	}
	p.options = []Option{}
	complete := true
	wrong := func(line int, column, message string) {
		s.problem(p, line, column, message)
		complete = false
	}
	for at := range 3 {
		nameColumn, valueColumn := fmt.Sprint("option", at+1), fmt.Sprint("value", at+1)
		var o Option
		nameLine, valueLine := 0, 0
		for _, r := range p.rows {
			cell := r.options()[at]
			if cell.value != "" && valueLine == 0 {
				valueLine = r.Line
			}
			if cell.name == "" {
				continue
			}
			if nameLine == 0 {
				o.Name, nameLine = cell.name, r.Line
			} else if !strings.EqualFold(cell.name, o.Name) {
				wrong(r.Line, nameColumn, fmt.Sprintf("Khác với “%s” ở dòng %d của cùng sản phẩm.", shorten(o.Name), nameLine))
			}
		}
		if nameLine == 0 {
			if valueLine != 0 {
				wrong(valueLine, nameColumn, "Nhập tên phân loại, như Size hoặc Màu.")
			}
			continue
		}
		if utf8.RuneCountInString(o.Name) > 50 {
			wrong(nameLine, nameColumn, "Tên phân loại dài quá 50 ký tự.")
		}
		if slices.ContainsFunc(p.options, func(other Option) bool { return strings.EqualFold(other.Name, o.Name) }) {
			wrong(nameLine, nameColumn, fmt.Sprintf("Đã có phân loại “%s”.", shorten(o.Name)))
		}
		if slices.Contains([]string{"màu", "màu sắc", "color", "colour"}, strings.ToLower(o.Name)) {
			o.Display = "color" // As in the product form.
		}
		spelled := map[string]string{} // "đen" is the same value as "Đen".
		for i, r := range p.rows {
			value := r.options()[at].value
			switch {
			case value == "":
				wrong(r.Line, valueColumn, fmt.Sprintf("Nhập %s của biến thể này.", shorten(o.Name)))
				continue
			case utf8.RuneCountInString(value) > 100:
				wrong(r.Line, valueColumn, "Dài quá 100 ký tự.")
				continue
			}
			key := strings.ToLower(value)
			if _, ok := spelled[key]; !ok {
				spelled[key] = value
				o.Values = append(o.Values, value)
			}
			p.variants[i].OptionValues = append(p.variants[i].OptionValues, spelled[key])
		}
		if len(o.Values) > 100 {
			wrong(nameLine, valueColumn, "Mỗi phân loại có tối đa 100 giá trị.")
		}
		p.options = append(p.options, o)
	}
	return complete
}

// readCombinations checks that the rows are different variants.
func (s *productSheet) readCombinations(p *newProduct) {
	if len(p.rows) > 500 {
		s.problem(p, p.rows[0].Line, "title", "Mỗi sản phẩm có tối đa 500 biến thể.")
	}
	lines := map[string]int{}
	for i, r := range p.rows {
		key := strings.Join(p.variants[i].OptionValues, "\x00")
		other, taken := lines[key]
		switch {
		case !taken:
			lines[key] = r.Line
		case len(p.options) == 0:
			s.problem(p, r.Line, "title", fmt.Sprintf("Cùng sản phẩm với dòng %d. Nếu là biến thể khác thì nhập phân loại, nếu là sản phẩm khác thì đổi tên.", other))
		default:
			s.problem(p, r.Line, "value1", fmt.Sprintf("Trùng biến thể với dòng %d.", other))
		}
	}
}

// sheetNumbers are the most that a number can be, and what to say otherwise.
var sheetNumbers = map[string]struct {
	most    int64
	message string
}{
	"price":          {1e12, "“%s” không phải là số tiền."},
	"compareAtPrice": {1e12, "“%s” không phải là số tiền."},
	"unitCost":       {1e12, "“%s” không phải là số tiền."},
	"weightG":        {10_000_000, "“%s” không phải là số gam nguyên."},
	"stock":          {1_000_000, "“%s” không phải là số từ 0 đến 1.000.000."},
}

// number reads a whole number. Empty is 0.
func (s *productSheet) number(p *newProduct, line int, column, text string) int64 {
	if text = strings.TrimSpace(text); text == "" {
		return 0
	}
	limit := sheetNumbers[column]
	n, err := strconv.ParseInt(text, 10, 64)
	if err != nil || n < 0 || n > limit.most {
		s.problem(p, line, column, fmt.Sprintf(limit.message, shorten(text)))
		return 0
	}
	return n
}

// checkSKUs finds those that are in the file twice, or in the shop already.
func (s *productSheet) checkSKUs(ctx context.Context, tx pgx.Tx, products []*newProduct) error {
	lines := map[string]int{}
	var skus []string
	for _, p := range products {
		for _, r := range p.rows {
			if r.SKU == "" {
				continue
			}
			if other, ok := lines[r.SKU]; ok {
				s.problem(p, r.Line, "sku", fmt.Sprintf("“%s” đã có ở dòng %d.", shorten(r.SKU), other))
				continue
			}
			lines[r.SKU], skus = r.Line, append(skus, r.SKU)
		}
	}
	rows, err := tx.Query(ctx, `SELECT i.sku, coalesce(p.title, '') FROM inventory_item i LEFT JOIN product_variant v ON v.inventory_item_id = i.id
		LEFT JOIN product p ON p.id = v.product_id WHERE i.sku = ANY ($1)`, skus)
	if err != nil {
		return err
	}
	used := map[string]string{}
	var sku, title string
	if _, err := pgx.ForEachRow(rows, []any{&sku, &title}, func() error {
		used[sku] = title
		return nil
	}); err != nil {
		return err
	}
	for _, p := range products {
		for _, r := range p.rows {
			if title, ok := used[r.SKU]; ok && lines[r.SKU] == r.Line {
				message := fmt.Sprintf("“%s” đã dùng cho %s.", shorten(r.SKU), title)
				if title == "" {
					message = fmt.Sprintf("“%s” đã dùng cho sản phẩm khác.", shorten(r.SKU))
				}
				s.problem(p, r.Line, "sku", message)
			}
		}
	}
	return nil
}

// sheetCategory is a category of the file. A new one has no ID.
type sheetCategory struct {
	id   int64
	name string
}

// readCategories finds the categories by how their names compare.
func (s *productSheet) readCategories(ctx context.Context, tx pgx.Tx, products []*newProduct) (map[string]*sheetCategory, error) {
	categories := map[string]*sheetCategory{}
	rows, err := tx.Query(ctx, `SELECT id, name, color_key(name) FROM category`)
	if err != nil {
		return nil, err
	}
	var id int64
	var name, key string
	if _, err := pgx.ForEachRow(rows, []any{&id, &name, &key}, func() error {
		categories[key] = &sheetCategory{id, name}
		return nil
	}); err != nil {
		return nil, err
	}
	for _, p := range products {
		if key := s.keys[p.category].same; key != "" && categories[key] == nil {
			categories[key] = &sheetCategory{name: p.category}
			s.result.NewCategories = append(s.result.NewCategories, p.category)
		}
	}
	return categories, nil
}

// count says what is in the products.
func (s *productSheet) count(products []*newProduct, categories map[string]*sheetCategory) {
	s.result.Products = len(products)
	for i, p := range products {
		item := ProductSheetItem{Line: p.rows[0].Line, Title: p.title, Options: p.options, Variants: len(p.variants), MinPrice: p.variants[0].Price}
		if c := categories[s.keys[p.category].same]; c != nil && (c.id != 0 || s.AddCategories) {
			item.Category = c.name
		}
		for _, v := range p.variants {
			item.MinPrice, item.MaxPrice = min(item.MinPrice, v.Price), max(item.MaxPrice, v.Price)
			item.Stock += v.InitialStock
		}
		s.result.Variants += item.Variants
		s.result.Stock += item.Stock
		if i < maxListed {
			s.result.Items = append(s.result.Items, item)
		}
	}
}

func (s *productSheet) save(ctx context.Context, tx pgx.Tx, products []*newProduct, categories map[string]*sheetCategory, refresh func(context.Context, pgx.Tx, ...int64) error) error {
	if s.AddCategories {
		ids := make([]int64, len(s.result.NewCategories))
		for i, name := range s.result.NewCategories {
			// Someone else may have just added it.
			if err := tx.QueryRow(ctx, `INSERT INTO category (name) VALUES ($1) ON CONFLICT (lower(name)) DO UPDATE SET name = category.name RETURNING id`, name).Scan(&ids[i]); err != nil {
				return err
			}
			categories[s.keys[name].same].id = ids[i]
		}
		if err := activity.CreatedAll(ctx, tx, "categories", ids, s.result.NewCategories); err != nil {
			return err
		}
	}
	if err := s.chooseHandles(ctx, tx, products); err != nil {
		return err
	}

	titles, handles, descriptions := make([]string, len(products)), make([]string, len(products)), make([]string, len(products))
	categoryIDs := make([]*int64, len(products))
	for i, p := range products {
		titles[i], handles[i], descriptions[i] = p.title, p.handle, p.description
		if c := categories[s.keys[p.category].same]; c != nil && c.id != 0 {
			categoryIDs[i] = &c.id
		}
	}
	rows, err := tx.Query(ctx, `INSERT INTO product (title, handle, description, category_id, status)
		SELECT t.title, t.handle, t.description, t.category_id, $5 FROM unnest($1::text[], $2::text[], $3::text[], $4::bigint[]) WITH ORDINALITY
		AS t (title, handle, description, category_id, place) ORDER BY t.place RETURNING handle, id`, titles, handles, descriptions, categoryIDs, s.Status)
	if err != nil {
		return err
	}
	idOf := map[string]int64{}
	var handle string
	var id int64
	if _, err := pgx.ForEachRow(rows, []any{&handle, &id}, func() error {
		idOf[handle] = id
		return nil
	}); err != nil {
		return err
	}
	ids, parts := make([]int64, len(products)), make([]productParts, len(products))
	for i, p := range products {
		ids[i] = idOf[p.handle]
		parts[i] = productParts{ids[i], p.options, p.variants}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO product_publication (channel_id, product_id, publish_at)
		SELECT c, p, now() FROM unnest($1::bigint[]) c CROSS JOIN unnest($2::bigint[]) p`, s.ChannelIDs, ids); err != nil {
		return err
	}
	if err := writeVariants(ctx, tx, s.LocationID, parts...); err != nil {
		return err
	}
	if err := activity.CreatedAll(ctx, tx, "products", ids, titles); err != nil {
		return err
	}
	return refresh(ctx, tx, ids...)
}

// chooseHandles gives each product an address that no other has: ao-thun, or else ao-thun-2.
func (s *productSheet) chooseHandles(ctx context.Context, tx pgx.Tx, products []*newProduct) error {
	for _, p := range products {
		p.handle = handleOf(s.keys[p.title].plain)
	}
	handles := make([]string, len(products))
	for i, p := range products {
		handles[i] = p.handle
	}
	rows, err := tx.Query(ctx, `SELECT handle FROM product WHERE handle = ANY ($1) OR regexp_replace(handle, '-[0-9]+$', '') = ANY ($1)`, handles)
	if err != nil {
		return err
	}
	found, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	taken := map[string]bool{}
	for _, handle := range found {
		taken[handle] = true
	}
	for _, p := range products {
		base := p.handle
		for n := 2; taken[p.handle]; n++ {
			p.handle = fmt.Sprint(base, "-", n)
		}
		taken[p.handle] = true
	}
	return nil
}

var notInHandle = regexp.MustCompile(`[^a-z0-9]+`)

// handleOf turns "ao thun tet" into "ao-thun-tet", with room for a number after it.
func handleOf(plain string) string {
	handle := strings.Trim(notInHandle.ReplaceAllString(plain, "-"), "-")
	return strings.TrimRight(handle[:min(len(handle), 190)], "-")
}

var formatted = regexp.MustCompile(`(?i)</?(p|br|div|span|strong|b|em|i|u|ul|ol|li|h[1-6]|a|table)\b[^>]*>`)

// descriptionHTML makes a paragraph of each line, unless the text is HTML already, as
// in a file from another shop system.
func descriptionHTML(text string) string {
	if formatted.MatchString(text) {
		return cleanHTML(text)
	}
	var out strings.Builder
	for line := range strings.Lines(text) {
		if line = strings.TrimSpace(line); line != "" {
			out.WriteString("<p>" + html.EscapeString(line) + "</p>")
		}
	}
	return cleanHTML(out.String())
}
