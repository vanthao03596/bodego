package main

import (
	"fmt"
	"reflect"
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
