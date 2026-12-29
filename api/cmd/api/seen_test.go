package main

import (
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"testing"
)

// opened reads a record as a form does, and returns some of its fields for "seen".
func opened(t *testing.T, b *browser, path string, fields ...string) string {
	t.Helper()
	var record, seen = map[string]any{}, map[string]any{}
	b.want(200, "GET", path, "").decode(t, &record)
	for _, field := range fields {
		seen[field] = record[field]
	}
	text, err := json.Marshal(seen)
	if err != nil {
		t.Fatal(err)
	}
	return string(text)
}

// Two people have the same record open, and both save.
func TestSavingDoesNotUndoSomeoneElsesWork(t *testing.T) {
	b, p, _ := openShop(t)
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	variants := func(price int, extra string) string {
		return fmt.Sprintf(`"options":[{"name":"Size","values":["M","L"%s]}],"variants":[
			{"id":%d,"optionValues":["M"],"price":%d,"sku":"TEE-M","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false},
			{"id":%d,"optionValues":["L"],"price":%d,"sku":"TEE-L","tracked":true,"requiresShipping":true,"taxable":true,"oversell":false}`,
			map[bool]string{true: `,"XL"`}[extra != ""], p.Variants[0].ID, price, p.Variants[1].ID, price) + extra + `]`
	}
	seen := opened(t, b, path, "options", "variants")
	title := opened(t, b, path, "title")

	// Selling changes the stock that is part of a variant, but nobody edited it.
	b.want(200, "POST", fmt.Sprintf("/v1/inventory/%d/adjustments", p.Variants[0].InventoryItemID),
		`{"key":"00000000-0000-4000-8000-0000000000a1","locationId":1,"delta":3,"reason":"received"}`)
	b.want(200, "PATCH", path, "{"+variants(110000, "")+`,"seen":`+seen+"}")
	seen = opened(t, b, path, "options", "variants")

	b.want(200, "PATCH", path, "{"+variants(250000, `,{"optionValues":["XL"],"price":250000,"tracked":true,"requiresShipping":true,"taxable":true,"oversell":false,"initialStock":50}`)+"}")
	res := b.want(409, "PATCH", path, "{"+variants(100000, "")+`,"seen":`+seen+"}")
	if !strings.Contains(res.body, `"location":"body.seen"`) {
		t.Error(res.body)
	}
	var after productDetail
	// Another field is still free to change.
	b.want(200, "PATCH", path, `{"title":"Tee 2","seen":`+title+"}").decode(t, &after)
	if len(after.Variants) != 3 || after.Variants[2].Available != 50 || after.Title != "Tee 2" {
		t.Errorf("after both: %+v", after)
	}

	// Both at the same moment: one is refused.
	seen = opened(t, b, path, "description")
	var wait sync.WaitGroup
	statuses := make([]int, 4)
	for i := range statuses {
		wait.Go(func() {
			statuses[i] = b.do("PATCH", path, fmt.Sprintf(`{"description":"<p>%d</p>","seen":%s}`, i, seen)).status
		})
	}
	wait.Wait()
	if n := strings.Count(fmt.Sprint(statuses), "200"); n != 1 {
		t.Errorf("saved %d times at once: %v", n, statuses)
	}
}

func TestSeenOnEveryRecordWithLists(t *testing.T) {
	b, _, _ := openShop(t)
	for _, c := range []struct{ path, create, other, mine, field string }{
		{"discounts", `{"title":"A","method":"automatic","kind":"amount_off_order","valueType":"percentage","value":1000,"startsAt":"2026-01-01T00:00:00Z"}`,
			`{"endsAt":"2100-01-01T00:00:00Z"}`, `"title":"B","endsAt":null`, "endsAt"},
		{"roles", `{"name":"A","permissions":["orders.view","products.view"]}`, `{"permissions":["orders.view"]}`, `"permissions":["orders.view","products.view","customers.view"]`, "permissions"},
		{"customers", `{"firstName":"A","addresses":[{"address1":"1"}]}`, `{"addresses":[{"address1":"1"},{"address1":"2"}]}`, `"addresses":[{"address1":"3"}]`, "addresses"},
		{"price-lists", `{"name":"A","assignments":[{"channelId":null,"groupId":null,"priority":5}]}`, `{"assignments":[]}`, `"assignments":[{"channelId":null,"groupId":null,"priority":6}]`, "assignments"},
		{"shipping-zones", `{"name":"A","regions":[{"country":"FR","city":"*"}]}`, `{"regions":[{"country":"FR","city":"*"},{"country":"DE","city":"*"}]}`, `"regions":[]`, "regions"},
		{"collections", `{"title":"A","handle":"a","conditions":[]}`, `{"conditions":[{"field":"title","relation":"contains","value":"x"}]}`, `"conditions":[]`, "conditions"},
	} {
		var record struct {
			ID int64 `json:"id"`
		}
		b.want(201, "POST", "/v1/"+c.path, c.create).decode(t, &record)
		path := fmt.Sprintf("/v1/%s/%d", c.path, record.ID)
		seen := opened(t, b, path, c.field)
		b.want(200, "PATCH", path, c.other)
		b.want(409, "PATCH", path, "{"+c.mine+`,"seen":`+seen+"}")
		b.want(200, "PATCH", path, "{"+c.mine+`,"seen":`+opened(t, b, path, c.field)+"}")
	}
}

// A collection and a product show what other records are called. Renaming one of those isn't editing them.
func TestSeenLooksPastTheNamesOfOtherRecords(t *testing.T) {
	b, p, _ := openShop(t)
	var other, spec, collection ref
	b.want(201, "POST", "/v1/products", strings.NewReplacer(`"tee"`, `"cap"`, `"Tee"`, `"Cap"`, "TEE-", "CAP-", `"active"`, `"draft"`).Replace(product)).decode(t, &other)
	b.want(201, "POST", "/v1/collections", fmt.Sprintf(`{"title":"A","handle":"a","conditions":[],"includedIds":[%d,%d]}`, p.ID, other.ID)).decode(t, &collection)
	b.want(201, "POST", "/v1/specs", `{"name":"Material","type":"text"}`).decode(t, &spec)
	tee, picks := fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf("/v1/collections/%d", collection.ID)
	b.want(200, "PATCH", tee, fmt.Sprintf(`{"specs":[{"id":%d,"text":"Cotton"}]}`, spec.ID))

	included, specs := opened(t, b, picks, "included"), opened(t, b, tee, "specs")
	b.want(200, "PATCH", tee, `{"title":"A tee"}`) // Now the first by name.
	b.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", other.ID), `{"status":"active"}`)
	b.want(200, "PATCH", fmt.Sprintf("/v1/specs/%d", spec.ID), `{"name":"Fabric"}`)
	onlyTee := fmt.Sprintf(`{"includedIds":[%d],"seen":%s}`, p.ID, included)
	linen := fmt.Sprintf(`{"specs":[{"id":%d,"text":"Linen"}],"seen":%s}`, spec.ID, specs)
	b.want(200, "PATCH", picks, onlyTee)
	b.want(200, "PATCH", tee, linen)

	// By now they are other products, and another material.
	b.want(409, "PATCH", picks, onlyTee)
	b.want(409, "PATCH", tee, linen)
}
