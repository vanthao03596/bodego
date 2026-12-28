package main

import (
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"
)

type specDetail struct {
	ID     int64
	Type   string
	Values []struct {
		ID   int64
		Name string
	}
	ProductCount int64
}

// newSpec adds a spec and returns it with its values.
func newSpec(t *testing.T, b *browser, body string) (s specDetail) {
	t.Helper()
	b.want(201, "POST", "/v1/specs", body).decode(t, &s)
	return s
}

func TestSpecs(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	fabric := newSpec(t, staff, `{"name":"Fabric","type":"choices","values":[{"name":"Wool"},{"name":"Silk"},{"name":"Felt"}]}`)
	collar := newSpec(t, staff, `{"name":"Collar","type":"choice","values":[{"name":"Round"},{"name":"Polo"}]}`)
	weight := newSpec(t, staff, `{"name":"Density","type":"number","unit":"gsm"}`)
	lined := newSpec(t, staff, `{"name":"Lined","type":"boolean"}`)
	care := newSpec(t, staff, `{"name":"Care","type":"text"}`)
	staff.want(409, "POST", "/v1/specs", `{"name":" fabric","type":"text"}`)
	staff.want(422, "POST", "/v1/specs", `{"name":"Size","type":"text","unit":"cm"}`)
	staff.want(409, "POST", "/v1/specs", `{"name":"Twice","type":"choice","values":[{"name":"A"},{"name":"a"}]}`)

	var category ref
	staff.want(201, "POST", "/v1/categories", fmt.Sprintf(`{"name":"Tops","groups":[
		{"name":"Look","specs":[{"id":%d,"needed":true,"highlight":true},{"id":%d,"needed":false,"highlight":false}]},
		{"name":"Label","specs":[{"id":%d,"needed":true,"highlight":false},{"id":%d,"needed":false,"highlight":false}]}]}`,
		fabric.ID, collar.ID, care.ID, weight.ID)).decode(t, &category)
	categoryPath := fmt.Sprintf("/v1/categories/%d", category.ID)
	staff.want(409, "PATCH", categoryPath, fmt.Sprintf(`{"groups":[{"name":"A","specs":[{"id":%d,"needed":true,"highlight":true}]},{"name":"B","specs":[{"id":%[1]d,"needed":true,"highlight":true}]}]}`, care.ID))
	staff.want(422, "PATCH", categoryPath, fmt.Sprintf(`{"groups":[{"name":"A","specs":[{"id":%d,"needed":true,"highlight":true}]},{"name":"A","specs":[{"id":%d,"needed":true,"highlight":true}]}]}`, care.ID, weight.ID))

	path := fmt.Sprintf("/v1/products/%d", p.ID)
	fill := func(status int, specs string) {
		t.Helper()
		staff.want(status, "PATCH", path, `{"specs":[`+specs+`]}`)
	}
	staff.want(200, "PATCH", path, fmt.Sprintf(`{"categoryId":%d,"attributes":{"Pockets":"2"}}`, category.ID))
	fill(422, fmt.Sprintf(`{"id":%d,"text":"Wool"}`, fabric.ID))
	fill(422, fmt.Sprintf(`{"id":%d,"valueIds":[%d,%d]}`, collar.ID, collar.Values[0].ID, collar.Values[1].ID))
	fill(422, fmt.Sprintf(`{"id":%d,"valueIds":[%d]}`, collar.ID, fabric.Values[0].ID))
	fill(422, `{"id":999999,"text":"x"}`)
	fill(200, fmt.Sprintf(`{"id":%d,"valueIds":[%d,%d]},{"id":%d,"text":" "},{"id":%d,"number":180.5},{"id":%d,"yes":false}`,
		fabric.ID, fabric.Values[1].ID, fabric.Values[0].ID, care.ID, weight.ID, lined.ID))

	// The table: in the order of the template without what's empty, then the rest.
	type line struct {
		Name      string
		Highlight bool
		Values    []string
		Number    *float64
		Unit      *string
		Yes       *bool
	}
	table := func() []string {
		t.Helper()
		var one struct {
			Specs []struct {
				Name  string
				Specs []line
			}
		}
		visitor.want(200, "GET", "/v1/store/products/tee", "").decode(t, &one)
		var lines []string
		for _, g := range one.Specs {
			for _, s := range g.Specs {
				text := g.Name + "/" + s.Name + "=" + strings.Join(s.Values, "+")
				if s.Number != nil {
					text += fmt.Sprint(*s.Number, *s.Unit)
				}
				if s.Yes != nil {
					text += fmt.Sprint(*s.Yes)
				}
				if s.Highlight {
					text += "!"
				}
				lines = append(lines, text)
			}
		}
		return lines
	}
	if got, want := table(), []string{"Look/Fabric=Wool+Silk!", "Label/Density=180.5gsm", "/Lined=false", "/Pockets=2"}; !reflect.DeepEqual(got, want) {
		t.Errorf("customers see %q, want %q", got, want)
	}

	// What products use can't disappear or stop making sense.
	fabricPath := fmt.Sprintf("/v1/specs/%d", fabric.ID)
	staff.want(409, "DELETE", fabricPath, "")
	staff.want(409, "PATCH", fabricPath, fmt.Sprintf(`{"values":[{"id":%d,"name":"Silk"}]}`, fabric.Values[1].ID))
	staff.want(422, "PATCH", fabricPath, `{"type":"text"}`)
	staff.want(422, "PATCH", fabricPath, `{"type":"choice"}`)
	staff.want(200, "PATCH", fmt.Sprintf("/v1/specs/%d", collar.ID), `{"type":"choices"}`)
	staff.want(200, "PATCH", fabricPath, fmt.Sprintf(`{"values":[{"id":%d,"name":"Silk"},{"id":%d,"name":"Merino"}]}`, fabric.Values[1].ID, fabric.Values[0].ID)).decode(t, &fabric)
	if len(fabric.Values) != 2 || fabric.ProductCount != 1 {
		t.Errorf("after the change: %+v", fabric)
	}
	if got := table()[0]; got != "Look/Fabric=Silk+Merino!" {
		t.Errorf("a renamed value shows as %q", got)
	}
	staff.want(409, "PATCH", fabricPath, `{"name":"Cloth","seen":{"name":"Something else"}}`)

	// Typing a value that is there already adds nothing.
	staff.want(200, "POST", fabricPath+"/values", `{"name":" merino "}`)
	staff.want(200, "POST", fabricPath+"/values", `{"name":"Hemp"}`).decode(t, &fabric)
	if len(fabric.Values) != 3 || fabric.Values[2].Name != "Hemp" {
		t.Errorf("after adding a value: %+v", fabric.Values)
	}

	var collection struct{ Total int }
	staff.want(201, "POST", "/v1/collections", `{"title":"Merino","handle":"merino","matchType":"all",
		"conditions":[{"field":"attribute","attributeKey":"fabric","relation":"eq","value":"merino"}],"includedIds":[],"excludedIds":[]}`).decode(t, &collection)
	if collection.Total != 1 {
		t.Errorf("the collection has %d products", collection.Total)
	}

	// Another category keeps what is filled in, and saving something else doesn't touch it.
	staff.want(200, "PATCH", path, `{"categoryId":null}`)
	if got := table(); len(got) != 4 || got[0] != "/Density=180.5gsm" {
		t.Errorf("without a category customers see %q", got)
	}
	fill(200, "")
	staff.want(204, "DELETE", fabricPath, "")
	staff.want(204, "DELETE", categoryPath, "")
}

func TestFilterBySpecs(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	fabric := newSpec(t, staff, `{"name":"Fabric","type":"choices","filter":true,"values":[{"name":"Wool"},{"name":"Silk"},{"name":"Felt"}]}`)
	lined := newSpec(t, staff, `{"name":"Lined","type":"boolean","filter":true}`)
	origin := newSpec(t, staff, `{"name":"Origin","type":"choice","values":[{"name":"Huế"}]}`)
	weight := newSpec(t, staff, `{"name":"Density","type":"number","filter":true}`)
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"specs":[{"id":%d,"valueIds":[%d,%d]},{"id":%d,"yes":true},{"id":%d,"valueIds":[%d]},{"id":%d,"number":5}]}`,
		fabric.ID, fabric.Values[1].ID, fabric.Values[0].ID, lined.ID, origin.ID, origin.Values[0].ID, weight.ID))

	type listing struct {
		Total  int
		Facets []struct {
			Name   string
			Spec   bool
			Useful bool
			Values []struct{ Name string }
		}
	}
	list := func(query string) (l listing) {
		t.Helper()
		visitor.want(200, "GET", "/v1/store/products?"+query, "").decode(t, &l)
		return l
	}
	facets := func() string {
		t.Helper()
		var all []string
		for _, f := range list("").Facets {
			text := fmt.Sprint(f.Name, " ", f.Spec)
			for _, v := range f.Values {
				text += " " + v.Name
			}
			all = append(all, text)
		}
		return strings.Join(all, ", ")
	}
	// Options come first. A number and what the shop doesn't filter by aren't there.
	if got, want := facets(), "Size false M L, Fabric true Wool Silk, Lined true Có"; got != want {
		t.Errorf("filters: %q, want %q", got, want)
	}
	// L is sold out.
	check := func(when string, wants map[string]int) {
		t.Helper()
		for query, want := range wants {
			if got := list(query).Total; got != want {
				t.Errorf("%s, %s: %d products, want %d", when, query, got, want)
			}
		}
	}
	check("in stock", map[string]int{
		"values=Fabric:Wool": 1, "values=Fabric:Felt": 0, "values=Fabric:Felt&values=Fabric:Silk": 1, "values=Fabric:Wool&values=Lined:Không": 0,
		"values=Fabric:Wool&values=Size:M": 1, "values=Fabric:Wool&values=Size:L": 0, "values=Fabric:Felt&values=Size:M": 0, "values=Origin:Huế": 0,
	})
	// What is sold out is in the whole list, so it stays when only specs are chosen.
	if _, err := staff.app.pool.Exec(t.Context(), `UPDATE stock_level SET available = 0`); err != nil {
		t.Fatal(err)
	}
	check("sold out", map[string]int{"": 1, "values=Fabric:Wool": 1, "values=Fabric:Wool&values=Size:M": 0})

	// One value leaves nothing out, unless it's a yes: the other products don't have it.
	useful := func() (names []string) {
		t.Helper()
		for _, f := range list("").Facets {
			if f.Useful {
				names = append(names, f.Name)
			}
		}
		return names
	}
	if got, want := useful(), []string{"Size", "Fabric", "Lined"}; !slices.Equal(got, want) {
		t.Errorf("useful filters: %q, want %q", got, want)
	}
	specs := func(value int64, yes bool) string {
		return fmt.Sprintf(`{"specs":[{"id":%d,"valueIds":[%d]},{"id":%d,"yes":%t}]}`, fabric.ID, value, lined.ID, yes)
	}
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), specs(fabric.Values[0].ID, false))
	if got, want := useful(), []string{"Size"}; !slices.Equal(got, want) {
		t.Errorf("useful filters with one fabric and no lining: %q, want %q", got, want)
	}
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), specs(fabric.Values[0].ID, true))

	staff.want(200, "PATCH", fmt.Sprintf("/v1/specs/%d", fabric.ID), `{"filter":false}`)
	if got, want := facets(), "Size false M L, Lined true Có"; got != want {
		t.Errorf("without the fabric: %q, want %q", got, want)
	}
}

func TestSpecSheet(t *testing.T) {
	app := newTestApp(t)
	staff := app.login(t, "alice")
	fabric := newSpec(t, staff, `{"name":"Fabric","type":"choices","values":[{"name":"Wool"},{"name":"Silk"}]}`)
	collar := newSpec(t, staff, `{"name":"Collar","type":"choice","values":[{"name":"Round"},{"name":"Polo"}]}`)
	weight := newSpec(t, staff, `{"name":"Density","type":"number","unit":"gsm"}`)
	lined := newSpec(t, staff, `{"name":"Lined","type":"boolean"}`)
	care := newSpec(t, staff, `{"name":"Care","type":"text"}`)
	var category, tee, coat ref
	staff.want(201, "POST", "/v1/categories", `{"name":"Tops"}`).decode(t, &category)
	staff.want(201, "POST", "/v1/products", fmt.Sprintf(`{"title":"Tee","handle":"tee","categoryId":%d,"options":[],"variants":[{"optionValues":[],"price":1,"tracked":false,"requiresShipping":true,"taxable":true,"oversell":false}],
		"specs":[{"id":%d,"valueIds":[%d]},{"id":%d,"text":"Cold wash"}]}`, category.ID, fabric.ID, fabric.Values[0].ID, care.ID)).decode(t, &tee)
	staff.want(201, "POST", "/v1/products", `{"title":"Coat","handle":"coat","options":[],"variants":[{"optionValues":[],"price":1,"tracked":false,"requiresShipping":true,"taxable":true,"oversell":false}]}`).decode(t, &coat)

	type result struct {
		Products, Cells, Skipped int
		Changes                  []struct{ Title, Spec, From, To string }
		Problems                 []struct {
			Line int
			Spec string
		}
		NewValues []struct {
			Spec  string
			Names []string
		}
	}
	send := func(options, rows string) (r result) {
		t.Helper()
		staff.want(200, "POST", "/v1/products/specs", fmt.Sprintf(`{"specIds":[%d,%d,%d,%d,%d]%s,"rows":[%s]}`,
			fabric.ID, collar.ID, weight.ID, lined.ID, care.ID, options, rows)).decode(t, &r)
		return r
	}
	read := func(id int64) string {
		t.Helper()
		var p struct {
			Specs []struct {
				Name   string
				Values []struct{ Name string }
				Text   *string
				Number *float64
				Yes    *bool
			}
		}
		staff.want(200, "GET", fmt.Sprintf("/v1/products/%d", id), "").decode(t, &p)
		var all []string
		for _, s := range p.Specs {
			text := s.Name + "="
			for _, v := range s.Values {
				text += v.Name + ";"
			}
			if s.Text != nil {
				text += *s.Text
			}
			if s.Number != nil {
				text += fmt.Sprint(*s.Number)
			}
			if s.Yes != nil {
				text += fmt.Sprint(*s.Yes)
			}
			all = append(all, text)
		}
		return strings.Join(all, " ")
	}

	rows := fmt.Sprintf(`{"line":2,"productId":%d,"title":" tee ","cells":["silk; WOOL;silk"," polo ","180.5","Có",""]},
		{"line":3,"productId":%d,"title":"Coat","cells":["Felt; Wool","Round;Polo","heavy","maybe","Dry clean"]},
		{"line":4,"productId":%[1]d,"cells":["Silk","","","",""]},
		{"line":5,"productId":999999,"cells":["Silk","","","",""]},
		{"line":6,"productId":%[2]d,"title":"Hat","cells":["Silk","","","",""]}`, tee.ID, coat.ID)
	before := read(tee.ID)
	r := send(`,"preview":true`, rows)
	if r.Products != 2 || r.Cells != 5 || len(r.Changes) != 5 || r.Skipped != 6 || len(r.Problems) != 6 {
		t.Errorf("preview: %+v", r)
	}
	if c := r.Changes[0]; c.Title != "Tee" || c.Spec != "Fabric" || c.From != "Wool" || c.To != "Silk; Wool" {
		t.Errorf("first change: %+v", c)
	}
	if len(r.NewValues) != 1 || r.NewValues[0].Spec != "Fabric" || !reflect.DeepEqual(r.NewValues[0].Names, []string{"Felt"}) {
		t.Errorf("new values: %+v", r.NewValues)
	}
	if now := read(tee.ID); now != before {
		t.Errorf("a preview changed %q to %q", before, now)
	}

	if r := send("", rows); r.Products != 2 || r.Cells != 5 {
		t.Errorf("saved: %+v", r)
	}
	if got, want := read(tee.ID), "Fabric=Wool;Silk; Collar=Polo; Density=180.5 Lined=true Care=Cold wash"; got != want {
		t.Errorf("tee: %q, want %q", got, want)
	}
	if got, want := read(coat.ID), "Care=Dry clean"; got != want {
		t.Errorf("coat: %q, want %q", got, want)
	}
	// Only the new value is still to do.
	if r := send(`,"addValues":true`, rows); r.Products != 1 || r.Cells != 1 {
		t.Errorf("with the new value: %+v", r)
	}
	if got, want := read(coat.ID), "Fabric=Wool;Felt; Care=Dry clean"; got != want {
		t.Errorf("coat: %q, want %q", got, want)
	}
	if r := send(`,"clear":true`, fmt.Sprintf(`{"line":2,"productId":%d,"cells":["Silk","","","","Cold wash"]}`, tee.ID)); r.Cells != 4 {
		t.Errorf("cleared: %+v", r)
	}
	if got, want := read(tee.ID), "Fabric=Silk; Care=Cold wash"; got != want {
		t.Errorf("tee: %q, want %q", got, want)
	}

	var log struct {
		Items []struct{ Action, Subject, Title string }
	}
	staff.want(200, "GET", "/v1/activity?pageSize=100", "").decode(t, &log)
	count := map[string]int{}
	for _, e := range log.Items {
		if e.Action == "update" {
			count[e.Subject+" "+e.Title]++
		}
	}
	if want := map[string]int{"products Tee": 2, "products Coat": 2, "specs Fabric": 1}; !reflect.DeepEqual(count, want) {
		t.Errorf("the log has %v, want %v", count, want)
	}

	var file struct {
		Items []struct {
			ID    int64
			Specs []struct{ Name string }
		}
	}
	staff.want(200, "GET", fmt.Sprintf("/v1/products/specs?categoryId=%d", category.ID), "").decode(t, &file)
	if len(file.Items) != 1 || file.Items[0].ID != tee.ID || len(file.Items[0].Specs) != 2 {
		t.Errorf("file: %+v", file)
	}
	app.staff(t, "looker", "products.view").want(403, "POST", "/v1/products/specs", fmt.Sprintf(`{"specIds":[%d],"rows":[{"line":2,"productId":%d,"cells":["x"]}]}`, care.ID, tee.ID))
	app.staff(t, "editor", "products.view", "products.edit").want(403, "GET", "/v1/products/specs", "")
	staff.want(422, "POST", "/v1/products/specs", fmt.Sprintf(`{"specIds":[%d],"rows":[{"line":2,"productId":%d,"cells":[]}]}`, care.ID, tee.ID))
}
