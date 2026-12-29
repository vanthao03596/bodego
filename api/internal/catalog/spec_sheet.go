package catalog

import (
	"context"
	"fmt"
	"maps"
	"net/http"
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

// Staff fill in the specs of many products in Excel. The panel makes the file and
// reads it; this is what goes into it and what comes back.

const (
	maxSheetRows = 10_000
	maxSheetBody = 32 << 20
	// How many changes and problems an answer lists. It counts all of them.
	maxListed = 200
)

// SpecSheetRow is a product with its specs, for a file.
type SpecSheetRow struct {
	ID       int64         `json:"id"`
	Title    string        `json:"title"`
	Category *string       `json:"category"`
	Specs    []ProductSpec `json:"specs" nullable:"false"`
}

// SpecSheet is what staff filled in, as text.
type SpecSheet struct {
	SpecIDs   []int64          `json:"specIds" minItems:"1" maxItems:"200" uniqueItems:"true" nullable:"false" doc:"What the cells of each row are about, in order."`
	Rows      []SpecSheetCells `json:"rows" minItems:"1" maxItems:"10000" nullable:"false"`
	AddValues bool             `json:"addValues,omitempty" doc:"Add values that a spec doesn't have yet. Without it, those cells are left out."`
	Clear     bool             `json:"clear,omitempty" doc:"An empty cell takes the spec away. Without it, the spec stays as it is."`
	Preview   bool             `json:"preview,omitempty" doc:"Only say what would change."`
}

// SpecSheetCells is a row for one product.
type SpecSheetCells struct {
	Line      int      `json:"line" minimum:"1" doc:"Where it is in the file, for messages."`
	ProductID int64    `json:"productId" minimum:"0"`
	Title     string   `json:"title,omitempty" doc:"If given, it has to be the product's: rows that were sorted apart from their IDs must not mix up products."`
	Cells     []string `json:"cells" nullable:"false" doc:"Several values with semicolons between them. A number as 1234.5. Yes or No, in Vietnamese or English."`
}

// SpecSheetResult says what changed, or would.
type SpecSheetResult struct {
	Products  int                `json:"products" doc:"How many products have something different."`
	Cells     int                `json:"cells" doc:"How many specs of products are different."`
	Changes   []SpecSheetChange  `json:"changes" nullable:"false" doc:"The first of them."`
	Skipped   int                `json:"skipped" doc:"How many rows and cells were left out because of a problem. Not the ones with new values."`
	Problems  []SpecSheetProblem `json:"problems" nullable:"false" doc:"The first of them."`
	NewValues []SpecSheetValues  `json:"newValues" nullable:"false" doc:"Values that the specs don't have yet."`
}

// SpecSheetChange is what happens to one spec of a product.
type SpecSheetChange struct {
	Line  int    `json:"line"`
	Title string `json:"title"`
	Spec  string `json:"spec"`
	From  string `json:"from"`
	To    string `json:"to"`
}

// SpecSheetProblem is why a row or a cell was left out.
type SpecSheetProblem struct {
	Line    int    `json:"line"`
	Spec    string `json:"spec" doc:"Empty when it's about the whole row."`
	Message string `json:"message"`
}

// SpecSheetValues are new values of a spec.
type SpecSheetValues struct {
	Spec  string   `json:"spec"`
	Names []string `json:"names" nullable:"false"`
}

func readSpecRows(ctx context.Context, db rest.DB, where string, args ...any) ([]SpecSheetRow, error) {
	return rest.Rows[SpecSheetRow](ctx, db, `SELECT p.id, p.title, c.name AS category, `+productSpecs+` AS specs
		FROM product p LEFT JOIN category c ON c.id = p.category_id WHERE `+where, args...)
}

func registerSpecSheets(api huma.API, pool *pgxpool.Pool, refresh func(context.Context, pgx.Tx, ...int64) error) {
	type rows struct {
		Items []SpecSheetRow `json:"items" nullable:"false"`
	}
	rest.Handle(api, http.MethodGet, "/v1/products/specs", "Get the specs of all products that aren't archived, for a file", func(ctx context.Context, in *struct {
		CategoryID int64 `query:"categoryId" minimum:"0" doc:"Only products in this category."`
	}) (*rest.Output[rows], error) {
		if !auth.Can(ctx, auth.Export) {
			return nil, huma.Error403Forbidden("Vai trò của bạn không được xuất file.")
		}
		items, err := readSpecRows(ctx, pool, `p.status <> 'archived' AND ($1 = 0 OR p.category_id = $1) ORDER BY c.name, p.title, p.id LIMIT $2`, in.CategoryID, maxSheetRows+1)
		if err != nil {
			return nil, err
		}
		if len(items) > maxSheetRows {
			return nil, rest.Conflict("Có hơn 10.000 sản phẩm. Hãy chọn từng danh mục.")
		}
		out := &rest.Output[rows]{Body: rows{Items: items}}
		return out, activity.Log(ctx, pool, activity.Entry{Action: "export", Subject: "products", Details: activity.Details{Rows: len(items)}})
	}, auth.Needs(auth.ProductsView))

	rest.Handle(api, http.MethodPost, "/v1/products/specs", "Fill in the specs of many products from a file", func(ctx context.Context, in *struct{ Body SpecSheet }) (*rest.Output[SpecSheetResult], error) {
		out := &rest.Output[SpecSheetResult]{}
		return out, pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) (err error) {
			out.Body, err = fillSpecs(ctx, tx, in.Body, refresh)
			return err
		})
	}, auth.Needs(auth.ProductsEdit), func(op *huma.Operation) { op.MaxBodyBytes = maxSheetBody })
}

// filled is what a spec of a product is. A value that isn't saved yet has a negative ID.
type filled struct {
	valueIDs []int64
	text     *string
	number   *float64
	yes      *bool
}

func (f filled) empty() bool {
	return len(f.valueIDs) == 0 && f.text == nil && f.number == nil && f.yes == nil
}

func (f filled) equal(g filled) bool {
	return slices.Equal(slices.Sorted(slices.Values(f.valueIDs)), slices.Sorted(slices.Values(g.valueIDs))) &&
		same(f.text, g.text) && same(f.number, g.number) && same(f.yes, g.yes)
}

func same[T comparable](a, b *T) bool { return a == b || a != nil && b != nil && *a == *b }

// sheet is a SpecSheet on its way into the database.
type sheet struct {
	SpecSheet
	language text.Language // Of the person who sent it.
	result   SpecSheetResult
	specs    []Spec            // In the order of the cells.
	keys     map[string]string // How two spellings of a value are compared: see color_key.
	ids      []map[string]int64
	names    []map[int64]string
	added    []map[int64]string // Values that aren't there yet.
}

func fillSpecs(ctx context.Context, tx pgx.Tx, in SpecSheet, refresh func(context.Context, pgx.Tx, ...int64) error) (SpecSheetResult, error) {
	s := sheet{SpecSheet: in, language: text.Of(ctx), result: SpecSheetResult{Changes: []SpecSheetChange{}, Problems: []SpecSheetProblem{}, NewValues: []SpecSheetValues{}}}
	if err := s.readSpecs(ctx, tx); err != nil {
		return s.result, err
	}
	ids := make([]int64, len(in.Rows))
	for i, r := range in.Rows {
		if len(r.Cells) != len(in.SpecIDs) {
			return s.result, rest.Invalid("rows", "Mỗi dòng cần một ô cho từng thông số.")
		}
		ids[i] = r.ProductID
	}
	if !in.Preview {
		// In the same order each time and NO KEY, as in a batch of changes.
		if _, err := tx.Exec(ctx, `SELECT 1 FROM product WHERE id = ANY ($1) ORDER BY id FOR NO KEY UPDATE`, ids); err != nil {
			return s.result, err
		}
	}
	found, err := readSpecRows(ctx, tx, `p.id = ANY ($1)`, ids)
	if err != nil {
		return s.result, err
	}
	products := map[int64]SpecSheetRow{}
	for _, p := range found {
		products[p.ID] = p
	}

	changes := map[int64]map[int]filled{} // By product and place of the spec.
	lines := map[int64]int{}
	for _, r := range in.Rows {
		product, ok := products[r.ProductID]
		switch first, twice := lines[r.ProductID]; {
		case !ok:
			s.problem(r.Line, "", "Không có sản phẩm với mã này.")
			continue
		case twice:
			s.problem(r.Line, "", fmt.Sprintf("%s đã có ở dòng %d.", product.Title, first))
			continue
		case r.Title != "" && !strings.EqualFold(oneLine(r.Title), oneLine(product.Title)):
			s.problem(r.Line, "", fmt.Sprintf("Mã %d là “%s”, không phải “%s”. Có thể cột mã bị lệch dòng, hoặc sản phẩm vừa đổi tên.", r.ProductID, product.Title, r.Title))
			continue
		}
		lines[r.ProductID] = r.Line
		now := map[int64]ProductSpec{}
		for _, one := range product.Specs {
			now[one.ID] = one
		}
		for i, cell := range r.Cells {
			next, ok := s.read(r.Line, i, cell)
			if !ok || next.empty() && !in.Clear {
				continue
			}
			was := filled{text: now[in.SpecIDs[i]].Text, number: now[in.SpecIDs[i]].Number, yes: now[in.SpecIDs[i]].Yes}
			for _, v := range now[in.SpecIDs[i]].Values {
				was.valueIDs = append(was.valueIDs, v.ID)
			}
			if next.equal(was) {
				continue
			}
			if changes[r.ProductID] == nil {
				changes[r.ProductID] = map[int]filled{}
			}
			changes[r.ProductID][i] = next
			s.result.Cells++
			if len(s.result.Changes) < maxListed {
				s.result.Changes = append(s.result.Changes, SpecSheetChange{Line: r.Line, Title: product.Title, Spec: s.specs[i].Name, From: s.show(i, was), To: s.show(i, next)})
			}
		}
	}
	s.result.Products = len(changes)
	for i, spec := range s.specs {
		if len(s.added[i]) == 0 {
			continue
		}
		// In the order they came in: -1, -2...
		values := SpecSheetValues{Spec: spec.Name}
		for id := int64(-1); s.added[i][id] != ""; id-- {
			values.Names = append(values.Names, s.added[i][id])
		}
		s.result.NewValues = append(s.result.NewValues, values)
		if in.AddValues && len(spec.Values)+len(values.Names) > maxSpecValues {
			return s.result, rest.Invalid("rows", fmt.Sprintf("%s sẽ có hơn %d giá trị. Hãy kiểm tra lại cột này.", spec.Name, maxSpecValues))
		}
	}
	if in.Preview || len(changes) == 0 {
		return s.result, nil
	}
	return s.result, s.save(ctx, tx, changes, products, refresh)
}

// readSpecs reads the specs that the cells are about, and prepares finding their values.
func (s *sheet) readSpecs(ctx context.Context, tx pgx.Tx) error {
	specs, err := rest.Rows[Spec](ctx, tx, selectSpec+` WHERE s.id = ANY ($1)`, s.SpecIDs)
	if err != nil {
		return err
	}
	for _, id := range s.SpecIDs {
		i := slices.IndexFunc(specs, func(one Spec) bool { return one.ID == id })
		if i < 0 {
			return rest.Invalid("specIds", "Một thông số không còn nữa. Tải lại trang rồi thử lại.")
		}
		s.specs = append(s.specs, specs[i])
	}
	texts := map[string]bool{}
	for i, spec := range s.specs {
		if spec.Type != "choice" && spec.Type != "choices" {
			continue
		}
		for _, v := range spec.Values {
			texts[v.Name] = true
		}
		for _, r := range s.Rows {
			if i < len(r.Cells) {
				for _, name := range splitCell(r.Cells[i]) {
					texts[name] = true
				}
			}
		}
	}
	s.keys = make(map[string]string, len(texts))
	rows, err := tx.Query(ctx, `SELECT t, color_key(t) FROM unnest($1::text[]) t`, slices.Collect(maps.Keys(texts)))
	if err != nil {
		return err
	}
	var text, key string
	if _, err := pgx.ForEachRow(rows, []any{&text, &key}, func() error {
		s.keys[text] = key
		return nil
	}); err != nil {
		return err
	}
	for _, spec := range s.specs {
		ids, names := map[string]int64{}, map[int64]string{}
		for _, v := range spec.Values {
			ids[s.keys[v.Name]] = v.ID
			names[v.ID] = v.Name
		}
		s.ids, s.names, s.added = append(s.ids, ids), append(s.names, names), append(s.added, map[int64]string{})
	}
	return nil
}

func (s *sheet) problem(line int, spec, message string) {
	s.result.Skipped++
	if len(s.result.Problems) < maxListed {
		s.result.Problems = append(s.result.Problems, SpecSheetProblem{Line: line, Spec: spec, Message: s.language.Translate(message)})
	}
}

var yesWords = map[string]bool{"có": true, "yes": true, "true": true, "1": true, "x": true, "không": false, "no": false, "false": false, "0": false}

// read is what a cell for the spec at i says. It's false for a cell to leave out.
func (s *sheet) read(line, i int, cell string) (filled, bool) {
	var f filled
	spec := s.specs[i]
	refuse := func(message string) (filled, bool) {
		s.problem(line, spec.Name, message)
		return filled{}, false
	}
	cell = strings.TrimSpace(cell)
	if cell == "" {
		return f, true
	}
	switch spec.Type {
	case "text":
		if utf8.RuneCountInString(cell) > 2000 {
			return refuse("Dài quá 2.000 ký tự.")
		}
		f.text = &cell
	case "number":
		number, err := strconv.ParseFloat(cell, 64)
		// Also false for NaN.
		if err != nil || !(number >= 0 && number <= 1e15) {
			return refuse(fmt.Sprintf("“%s” không phải là số từ 0 trở lên.", shorten(cell)))
		}
		f.number = &number
	case "boolean":
		yes, ok := yesWords[strings.ToLower(cell)]
		if !ok {
			return refuse(fmt.Sprintf("“%s” không phải là Có hoặc Không.", shorten(cell)))
		}
		f.yes = &yes
	default:
		names := splitCell(cell)
		if spec.Type == "choice" && len(names) > 1 {
			return refuse("Chỉ chọn được một giá trị.")
		}
		if slices.ContainsFunc(names, func(name string) bool { return utf8.RuneCountInString(name) > 300 }) {
			return refuse("Có giá trị dài quá 300 ký tự.")
		}
		known := true
		for _, name := range names {
			id, ok := s.ids[i][s.keys[name]]
			if !ok {
				id = int64(-len(s.added[i]) - 1)
				s.ids[i][s.keys[name]], s.names[i][id], s.added[i][id] = id, name, name
			}
			known = known && id > 0
			if !slices.Contains(f.valueIDs, id) {
				f.valueIDs = append(f.valueIDs, id)
			}
		}
		if len(f.valueIDs) > 100 {
			return refuse("Có quá nhiều giá trị.")
		}
		return f, known || s.AddValues
	}
	return f, true
}

// show is what people read about the spec at i.
func (s *sheet) show(i int, f filled) string {
	switch {
	case f.text != nil:
		return *f.text
	case f.number != nil:
		return strings.Replace(strconv.FormatFloat(*f.number, 'f', -1, 64), ".", ",", 1)
	case f.yes != nil && *f.yes:
		return s.language.Say("Có")
	case f.yes != nil:
		return s.language.Say("Không")
	}
	names := make([]string, len(f.valueIDs))
	for n, id := range f.valueIDs {
		names[n] = s.names[i][id]
	}
	return strings.Join(names, "; ")
}

func (s *sheet) save(ctx context.Context, tx pgx.Tx, changes map[int64]map[int]filled, before map[int64]SpecSheetRow, refresh func(context.Context, pgx.Tx, ...int64) error) error {
	if s.AddValues {
		if err := s.saveValues(ctx, tx, changes); err != nil {
			return err
		}
	}
	ids := slices.Sorted(maps.Keys(changes))
	var goneProducts, goneSpecs, products, specs []int64
	var kinds []string
	var values []*int64
	var texts []*string
	var numbers []*float64
	var yes []*bool
	for _, product := range ids {
		for i, f := range changes[product] {
			goneProducts, goneSpecs = append(goneProducts, product), append(goneSpecs, s.SpecIDs[i])
			if f.empty() {
				continue
			}
			parts := []*int64{nil}
			if len(f.valueIDs) > 0 {
				parts = parts[:0]
				for _, id := range f.valueIDs {
					parts = append(parts, &id)
				}
			}
			for _, value := range parts {
				products, specs, kinds = append(products, product), append(specs, s.SpecIDs[i]), append(kinds, s.specs[i].Type)
				values, texts, numbers, yes = append(values, value), append(texts, f.text), append(numbers, f.number), append(yes, f.yes)
			}
		}
	}
	if _, err := tx.Exec(ctx, `DELETE FROM product_spec x USING unnest($1::bigint[], $2::bigint[]) AS g (product_id, spec_id)
		WHERE x.product_id = g.product_id AND x.spec_id = g.spec_id`, goneProducts, goneSpecs); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO product_spec (product_id, spec_id, type, value_id, text, number, yes)
		SELECT * FROM unnest($1::bigint[], $2::bigint[], $3::text[], $4::bigint[], $5::text[], $6::float8[], $7::boolean[])`,
		products, specs, kinds, values, texts, numbers, yes); err != nil {
		return err
	}
	after, err := readSpecRows(ctx, tx, `p.id = ANY ($1) ORDER BY p.id`, ids)
	if err != nil {
		return err
	}
	was := make([]SpecSheetRow, len(ids))
	for i, id := range ids {
		was[i] = before[id]
	}
	if err := activity.ChangedAll(ctx, tx, "products", ids, was, after); err != nil {
		return err
	}
	return refresh(ctx, tx, ids...)
}

// saveValues adds the new values, and puts their IDs in the changes.
func (s *sheet) saveValues(ctx context.Context, tx pgx.Tx, changes map[int64]map[int]filled) error {
	var ids []int64
	var before []Spec
	for i, spec := range s.specs {
		if len(s.added[i]) > 0 {
			ids, before = append(ids, spec.ID), append(before, spec)
		}
		for made := int64(-1); s.added[i][made] != ""; made-- {
			var id int64
			// Someone else may have just added it.
			if err := tx.QueryRow(ctx, `INSERT INTO spec_value (spec_id, name, position) SELECT $1, $2, coalesce(max(position), 0) + 1 FROM spec_value WHERE spec_id = $1
				ON CONFLICT (spec_id, color_key(name)) DO UPDATE SET position = spec_value.position RETURNING id`, spec.ID, s.added[i][made]).Scan(&id); err != nil {
				return err
			}
			for _, specs := range changes {
				if at := slices.Index(specs[i].valueIDs, made); at >= 0 {
					specs[i].valueIDs[at] = id
				}
			}
		}
	}
	after := make([]Spec, len(ids))
	for i, id := range ids {
		var err error
		if after[i], err = rest.Row[Spec](ctx, tx, selectSpec+` WHERE s.id = $1`, id); err != nil {
			return err
		}
	}
	return activity.ChangedAll(ctx, tx, "specs", ids, before, after)
}

// splitCell is "Cotton; Linen" as separate values. Not at commas: an address is one value.
func splitCell(cell string) []string {
	var values []string
	for part := range strings.FieldsFuncSeq(cell, func(r rune) bool { return r == ';' || r == '\n' || r == '\r' || r == '\t' }) {
		if part = strings.TrimSpace(part); part != "" {
			values = append(values, part)
		}
	}
	return values
}

func oneLine(text string) string { return strings.Join(strings.Fields(text), " ") }

func shorten(text string) string {
	if runes := []rune(text); len(runes) > 40 {
		return string(runes[:40]) + "…"
	}
	return text
}
