package main

import (
	"fmt"
	"slices"
	"strings"
	"testing"
)

type wordList struct {
	Items []struct {
		Name, Of, Text, Suggested string
		Same                      bool
	}
	Total int
}

// names are the words of a list, with what has them behind an @.
func (l wordList) names() (all []string) {
	for _, w := range l.Items {
		all = append(all, strings.TrimSuffix(w.Name+"@"+w.Of, "@"))
	}
	return all
}

// openTranslated is a website with one product in Vietnamese and nothing in English yet.
func openTranslated(t *testing.T) (staff, visitor *browser, p productDetail) {
	t.Helper()
	staff, visitor, p = openWebsite(t)
	material := newSpec(t, staff, `{"name":"Vải","type":"choice","filter":true,"values":[{"name":"Lụa tơ tằm"},{"name":"Cotton"}]}`)
	weight := newSpec(t, staff, `{"name":"Định lượng","type":"number","unit":"gam"}`)
	lined := newSpec(t, staff, `{"name":"Có lót","type":"boolean","filter":true}`)
	var category ref
	staff.want(201, "POST", "/v1/categories", fmt.Sprintf(`{"name":"Áo","groups":[{"name":"Chất vải","specs":[{"id":%d,"needed":true,"highlight":true}]}]}`, material.ID)).decode(t, &category)
	staff.want(201, "POST", "/v1/collections", fmt.Sprintf(`{"title":"Hàng mới","handle":"hang-moi","includedIds":[%d]}`, p.ID))
	var variants []string
	for i, value := range []string{"Đỏ", "L"} {
		variants = append(variants, fmt.Sprintf(`{"id":%d,"optionValues":[%q],"price":100000,"tracked":false,"requiresShipping":true,"taxable":true,"oversell":false}`, p.Variants[i].ID, value))
	}
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"title":"Áo lụa","description":"<p>Mềm và mát</p>","categoryId":%d,"attributes":{"Số túi":"Hai túi"},
		"specs":[{"id":%d,"valueIds":[%d]},{"id":%d,"number":180},{"id":%d,"yes":true}],"options":[{"name":"Màu","display":"color","values":["Đỏ","L"]}],"variants":[%s]}`,
		category.ID, material.ID, material.Values[0].ID, weight.ID, lined.ID, strings.Join(variants, ","))).decode(t, &p)
	return staff, visitor, p
}

func TestTranslations(t *testing.T) {
	staff, visitor, p := openTranslated(t)
	left := func(want string) {
		t.Helper()
		var counts []struct {
			Kind  string
			Count int
		}
		staff.want(200, "GET", "/v1/translations?language=en", "").decode(t, &counts)
		slices.SortFunc(counts, func(a, b struct {
			Kind  string
			Count int
		}) int {
			return strings.Compare(a.Kind, b.Kind)
		})
		if got := fmt.Sprint(counts); got != want {
			t.Errorf("left to do: %s, want %s", got, want)
		}
	}
	list := func(query string) (l wordList) {
		t.Helper()
		staff.want(200, "GET", "/v1/translations/words?language=en&"+query, "").decode(t, &l)
		return l
	}
	left("[{article 0} {banner 0} {category 1} {collection 1} {delivery 1} {option 2} {product 1} {spec 8}]")
	if got := fmt.Sprint(list("kind=option").names()); got != "[Màu Đỏ@Màu L@Màu]" {
		t.Errorf("options: %s", got)
	}
	if got := list("kind=option&todo=true&q=do"); got.Total != 1 || got.Items[0].Suggested != "Red" {
		t.Errorf("red: %+v", got)
	}
	if got := fmt.Sprint(list("kind=spec").names()); got != "[Chất vải Có lót Định lượng gam@Định lượng Số túi Hai túi@Số túi Vải Lụa tơ tằm@Vải]" {
		t.Errorf("specs: %s", got)
	}

	page := func(path string) string {
		t.Helper()
		return visitor.want(200, "GET", "/v1/store"+path, "", "Accept-Language", "en").body
	}
	reads := func(what, body string, says ...string) {
		t.Helper()
		for _, words := range says {
			if want := !strings.HasPrefix(words, "!"); strings.Contains(body, strings.TrimPrefix(words, "!")) != want {
				t.Errorf("%s: %q: %s", what, words, body)
			}
		}
	}
	reads("nothing is translated", page("/products/tee"), `"title":"Áo lụa"`, `"category":"Áo"`, `"label":"Đỏ"`, "Lụa tơ tằm")

	path := fmt.Sprintf("/v1/products/%d/translations/en", p.ID)
	staff.want(422, "GET", fmt.Sprintf("/v1/products/%d/translations/vi", p.ID), "")
	staff.want(422, "GET", fmt.Sprintf("/v1/products/%d/translations/xx", p.ID), "")
	staff.want(404, "GET", "/v1/products/999/translations/en", "")
	reads("the form", staff.want(200, "GET", path, "").body, `"title":"Áo lụa"`, `"name":"Áo"`, `"name":"Hai túi"`, "!Hàng mới", "!Giao")
	reads("saved", staff.want(200, "PATCH", path, `{"translatedTitle":" Silk shirt ","translatedDescription":"<p onclick=\"x()\">Soft and cool</p>","words":[
		{"kind":"option","name":"Màu","text":"Color"},{"kind":"option","name":"Đỏ","text":"Red"},{"kind":"category","name":"Áo","text":"Tops"}],"seen":{"translatedTitle":""}}`).body,
		`"translatedTitle":"Silk shirt"`, `"translatedDescription":"<p>Soft and cool</p>"`, `"text":"Tops"`, `"titleOutdated":false`)
	staff.want(409, "PATCH", path, `{"translatedTitle":"Mine","seen":{"translatedTitle":""}}`)
	staff.want(422, "PUT", "/v1/translations/words", `{"language":"vi","words":[{"kind":"spec","name":"Vải","text":"x"}]}`)
	staff.want(204, "PUT", "/v1/translations/words", `{"language":"en","words":[{"kind":"spec","name":"Vải","text":"Fabric"},{"kind":"spec","name":"Lụa tơ tằm","text":"Mulberry silk"},
		{"kind":"spec","name":"Định lượng","text":"Weight"},{"kind":"spec","name":"gam","text":"gsm"},{"kind":"spec","name":"Có lót","text":"Lined"},{"kind":"spec","name":"Chất vải","text":"Fabrics"},
		{"kind":"spec","name":"Số túi","text":"Pockets"},{"kind":"spec","name":"Hai túi","text":"Two"},{"kind":"collection","name":"Hàng mới","text":"New in"},{"kind":"delivery","name":"Giao hàng","text":"Standard"}]}`)
	left("[{article 0} {banner 0} {category 0} {collection 0} {delivery 1} {option 0} {product 0} {spec 0}]")

	reads("the product", page("/products/tee"), `"title":"Silk shirt"`, "Soft and cool", `"category":"Tops"`, `"categorySlug":"ao"`, `"name":"Màu","label":"Color"`, `"name":"Đỏ","label":"Red"`,
		`"optionValues":["Đỏ"]`, `"name":"Fabrics"`, `"name":"Fabric"`, `"values":["Mulberry silk"]`, `"unit":"gsm"`, `"name":"Pockets"`, `"values":["Two"]`)
	reads("the menu", page("/shop"), `"title":"Tops"`, `"slug":"ao"`, `"title":"New in"`)
	reads("a category", page("/products?category=ao"), `"title":"Tops"`, `"title":"Silk shirt"`, `"name":"Vải","label":"Fabric"`, `"name":"Lụa tơ tằm","label":"Mulberry silk"`, `"name":"yes"`)
	reads("a collection", page("/products?collection=hang-moi"), `"title":"New in"`)
	reads("a filter works in every language", page("/products?values=V%E1%BA%A3i:L%E1%BB%A5a+t%C6%A1+t%E1%BA%B1m"), `"total":1`)
	reads("the other language", visitor.want(200, "GET", "/v1/store/products/tee", "").body, `"title":"Áo lụa"`, `"label":"Đỏ"`, "!Silk", "!Red")
	for query, want := range map[string]int{"silk": 1, "lua": 1, "wool": 0} {
		reads("looking for "+query, page("/products?q="+query), fmt.Sprintf(`"total":%d`, want))
	}
	reads("looking for silk in Vietnamese", visitor.want(200, "GET", "/v1/store/products?q=silk", "").body, `"total":0`)

	// A cart and an order.
	var c storeCart
	res := visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, p.Variants[0].ID), "Accept-Language", "en")
	reads("the cart", res.body, `"title":"Silk shirt"`, `"variantTitle":"Red"`)
	res.decode(t, &c)
	order := "/v1/store/carts/" + c.ID + "/order"
	visitor.want(200, "POST", order, fmt.Sprintf(`{"details":%s,"paymentMethod":"cod","total":%d}`, receiver, c.Total))
	reads("the order", page(strings.TrimPrefix(order, "/v1/store")), `"title":"Silk shirt"`, `"variantTitle":"Red"`)

	// The original changes: the translation stays, and somebody should look at it again.
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"title":"Áo lụa cổ tròn"}`)
	reads("outdated", staff.want(200, "GET", "/v1/translations/products?language=en&todo=true&q=silk", "").body, `"state":"outdated"`, `"translatedTitle":"Silk shirt"`)
	reads("outdated", staff.want(200, "GET", path, "").body, `"titleOutdated":true`, `"descriptionOutdated":false`)
	reads("an outdated product", page("/products/tee"), `"title":"Silk shirt"`)
	reads("what they bought had another name", page(strings.TrimPrefix(order, "/v1/store")), `"title":"Áo lụa"`)
	staff.want(200, "PATCH", path, `{"translatedTitle":"Silk shirt"}`)
	left("[{article 0} {banner 0} {category 0} {collection 0} {delivery 1} {option 0} {product 0} {spec 0}]")
	staff.want(200, "PATCH", path, `{"translatedTitle":"","words":[{"kind":"option","name":"Đỏ","text":""}]}`)
	reads("taken away", page("/products/tee"), `"title":"Áo lụa cổ tròn"`, `"label":"Đỏ"`, "Soft and cool")
	left("[{article 0} {banner 0} {category 0} {collection 0} {delivery 1} {option 1} {product 1} {spec 0}]")

	log := staff.want(200, "GET", "/v1/activity", "").body
	reads("the log", log, `"subject":"translations"`, `"title":"English"`, `"item":"Vải","kind":"changed","from":"","to":"Fabric"`, `"field":"translatedTitle"`, `"item":"Đỏ"`)
}

func TestWhoTranslates(t *testing.T) {
	staff, _, p := openTranslated(t)
	reader, editor := staff.app.staff(t, "bob", "products.view"), staff.app.staff(t, "carol", "products.view", "products.edit")
	path := fmt.Sprintf("/v1/products/%d/translations/en", p.ID)
	word := func(kind string) string {
		return `{"language":"en","words":[{"kind":"` + kind + `","name":"A","text":"B"}]}`
	}
	reader.want(200, "GET", path, "")
	reader.want(200, "GET", "/v1/translations?language=en", "")
	reader.want(403, "PATCH", path, `{"translatedTitle":"x"}`)
	reader.want(403, "PUT", "/v1/translations/words", word("option"))
	editor.want(200, "PATCH", path, `{"translatedTitle":"x"}`)
	editor.want(204, "PUT", "/v1/translations/words", word("option"))
	// Ways to deliver are settings.
	editor.want(403, "PUT", "/v1/translations/words", word("delivery"))
	editor.want(403, "PATCH", path, `{"words":[{"kind":"delivery","name":"A","text":"B"}]}`)
	staff.want(204, "PUT", "/v1/translations/words", word("delivery"))
}
