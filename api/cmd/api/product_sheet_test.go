package main

import (
	"fmt"
	"reflect"
	"slices"
	"strings"
	"testing"
)

type productSheetResult struct {
	Products, Variants, Stock, Existing, Skipped, ProblemCount int
	ExistingTitles, NewCategories                              []string
	Items                                                      []struct {
		Title, Category              string
		Variants, MinPrice, MaxPrice int
	}
	Problems []struct {
		Line   int
		Column string
	}
}

func TestProductSheet(t *testing.T) {
	app := newTestApp(t)
	staff := app.login(t, "alice")
	var channel, main, second ref
	staff.want(201, "POST", "/v1/channels", `{"name":"Web"}`).decode(t, &channel)
	staff.want(201, "POST", "/v1/locations", `{"name":"Main","priority":1,"pickup":false}`).decode(t, &main)
	staff.want(201, "POST", "/v1/locations", `{"name":"Second","priority":2,"pickup":false}`).decode(t, &second)
	staff.want(201, "POST", "/v1/categories", `{"name":"Áo"}`)
	// Another title with the address that "Áo thun" would get, and a product that is in the file too.
	staff.want(201, "POST", "/v1/products", `{"title":"Ao thun","handle":"ao-thun","options":[],"variants":[{"optionValues":[],"sku":"OLD","price":1,"tracked":false,"requiresShipping":true,"taxable":true,"oversell":false}]}`)
	staff.want(201, "POST", "/v1/products", `{"title":"Mũ  len","handle":"mu","options":[],"variants":[{"optionValues":[],"price":1,"tracked":false,"requiresShipping":true,"taxable":true,"oversell":false}]}`)

	send := func(options string, rows ...string) (r productSheetResult) {
		t.Helper()
		staff.want(200, "POST", "/v1/products/import", fmt.Sprintf(`{"status":"active","channelIds":[%d],"locationId":%d%s,"rows":[%s]}`,
			channel.ID, second.ID, options, strings.Join(rows, ","))).decode(t, &r)
		return r
	}
	good := []string{
		`{"line":2,"title":"Áo thun","category":"áo","description":"Mềm & mát\n\nKhông xù","option1":"Màu","value1":"Đen","option2":"Size","value2":"M","sku":"T-M","price":"199000","compareAtPrice":"250000","unitCost":"90000","stock":"5","weightG":"180"}`,
		`{"line":3,"value1":"đen","value2":"L","sku":"T-L","price":"209000","stock":"0"}`,
		`{"line":4,"title":"mũ len","sku":"OLD","price":"nothing"}`,
		`{"line":5,"title":" áo  THUN ","option2":"size","value1":"Trắng","value2":"M","price":"199000"}`,
		`{"line":6,"title":"Túi vải","category":"Túi","description":"<p onclick=\"x()\">Vải <strong>bố</strong></p>","price":"0"}`,
	}
	bad := []string{
		`{"line":7,"title":"Quần","price":"1.5","stock":"-1","unitCost":"rẻ"}`,
		`{"line":8,"title":"Váy","option1":"Size","value1":"S","price":"1"}`,
		`{"line":9,"title":"Váy","option1":"Cỡ","value1":"s","price":"1"}`,
		`{"line":10,"title":"Váy","category":"Áo","price":"1"}`,
		`{"line":11,"title":"Khăn","value1":"Đỏ","price":"1","sku":"T-M"}`,
		`{"line":12,"title":"Khăn","sku":"OLD"}`,
		`{"line":13,"title":"Tất","price":"1"}`,
		`{"line":14,"price":"1"}`,
		`{"line":15,"title":"!!!","price":"1"}`,
	}
	r := send(`,"preview":true`, append(slices.Clone(good), bad...)...)
	if r.Products != 2 || r.Variants != 4 || r.Stock != 5 || r.Existing != 1 || r.Skipped != 5 ||
		!reflect.DeepEqual(r.ExistingTitles, []string{"mũ len"}) || !reflect.DeepEqual(r.NewCategories, []string{"Túi"}) {
		t.Errorf("preview: %+v", r)
	}
	if i := r.Items[0]; i.Title != "Áo thun" || i.Category != "Áo" || i.Variants != 3 || i.MinPrice != 199_000 || i.MaxPrice != 209_000 || r.Items[1].Category != "" {
		t.Errorf("products: %+v", r.Items)
	}
	var problems []string
	for _, p := range r.Problems {
		problems = append(problems, fmt.Sprint(p.Line, " ", p.Column))
	}
	if want := []string{
		"7 price", "7 unitCost", "7 stock", "9 option1", "10 value1", "11 option1", "11 sku", "12 price", "12 sku", "14 title", "15 title",
	}; !reflect.DeepEqual(problems, want) || r.ProblemCount != len(want) {
		t.Errorf("problems: %q, want %q", problems, want)
	}
	var list struct{ Total int }
	if staff.want(200, "GET", "/v1/products", "").decode(t, &list); list.Total != 2 {
		t.Errorf("after the preview there are %d products", list.Total)
	}

	// What is good is added, and the same file again adds nothing.
	if r := send(`,"addCategories":true`, append(slices.Clone(good), bad...)...); r.Products != 2 || r.Items[1].Category != "Túi" {
		t.Errorf("saved: %+v", r)
	}
	if r := send(`,"addCategories":true`, good...); r.Products != 0 || r.Existing != 3 || r.Skipped != 0 {
		t.Errorf("again: %+v", r)
	}

	type product struct {
		ID                                 int64
		Title, Handle, Status, Description string
		CategoryID                         *int64
		Channels                           []struct{ ChannelID int64 }
		Options                            []struct {
			Name, Display string
			Values        []string
		}
		Variants []struct {
			Title, SKU      string
			Price           int64
			CompareAtPrice  *int64
			UnitCost        *int64
			WeightG         int
			Tracked         bool
			Available       int
			InventoryItemID int64
		}
	}
	var added struct{ Items []struct{ ID int64 } }
	staff.want(200, "GET", "/v1/products?sort=id&dir=desc", "").decode(t, &added)
	read := func(id int64) (p product) {
		t.Helper()
		staff.want(200, "GET", fmt.Sprintf("/v1/products/%d", id), "").decode(t, &p)
		return p
	}
	bag, tee := read(added.Items[0].ID), read(added.Items[1].ID)
	if tee.Title != "Áo thun" || tee.Handle != "ao-thun-2" || tee.Status != "active" || tee.Description != "<p>Mềm &amp; mát</p><p>Không xù</p>" ||
		tee.CategoryID == nil || len(tee.Channels) != 1 || tee.Channels[0].ChannelID != channel.ID {
		t.Errorf("tee: %+v", tee)
	}
	if o := tee.Options; len(o) != 2 || o[0].Display != "color" || !reflect.DeepEqual(o[0].Values, []string{"Đen", "Trắng"}) || o[1].Display != "buttons" || !reflect.DeepEqual(o[1].Values, []string{"M", "L"}) {
		t.Errorf("options: %+v", tee.Options)
	}
	v := tee.Variants
	if len(v) != 3 || v[0].Title != "Đen / M" || v[1].Title != "Đen / L" || v[2].Title != "Trắng / M" ||
		v[0].SKU != "T-M" || *v[0].CompareAtPrice != 250_000 || *v[0].UnitCost != 90_000 || v[0].WeightG != 180 || v[0].Available != 5 || !v[0].Tracked ||
		v[1].Price != 209_000 || v[1].UnitCost != nil || v[1].Available != 0 {
		t.Errorf("variants: %+v", v)
	}
	if bag.Handle != "tui-vai" || bag.Description != "<p>Vải <strong>bố</strong></p>" || bag.CategoryID == nil || len(bag.Options) != 0 || len(bag.Variants) != 1 || bag.Variants[0].Title != "Default Title" {
		t.Errorf("bag: %+v", bag)
	}
	var item struct {
		Levels []struct {
			LocationID int64
			Available  int
		}
		Movements []struct{ Reason string }
	}
	staff.want(200, "GET", fmt.Sprintf("/v1/inventory/%d", v[0].InventoryItemID), "").decode(t, &item)
	if len(item.Movements) != 1 || item.Movements[0].Reason != "initial" || !slices.ContainsFunc(item.Levels, func(l struct {
		LocationID int64
		Available  int
	}) bool {
		return l.LocationID == second.ID && l.Available == 5
	}) {
		t.Errorf("stock: %+v", item)
	}

	var log struct {
		Items []struct{ Action, Subject, Title string }
	}
	staff.want(200, "GET", "/v1/activity?action=create&sort=createdAt&dir=desc", "").decode(t, &log)
	var entries []string
	for _, e := range log.Items[:3] {
		entries = append(entries, e.Subject+" "+e.Title)
	}
	slices.Sort(entries)
	if want := []string{"categories Túi", "products Túi vải", "products Áo thun"}; !reflect.DeepEqual(entries, want) {
		t.Errorf("the log has %q, want %q", entries, want)
	}

	// Costs and stock have their own permissions.
	editor := app.staff(t, "editor", "products.view", "products.edit")
	body := `{"status":"draft","channelIds":[],"preview":true,"rows":[{"line":2,"title":"Giày","price":"1"%s}]}`
	editor.want(200, "POST", "/v1/products/import", fmt.Sprintf(body, ""))
	editor.want(403, "POST", "/v1/products/import", fmt.Sprintf(body, `,"unitCost":"1"`))
	editor.want(403, "POST", "/v1/products/import", fmt.Sprintf(body, `,"stock":"1"`))
	app.staff(t, "looker", "products.view").want(403, "POST", "/v1/products/import", fmt.Sprintf(body, ""))
}
