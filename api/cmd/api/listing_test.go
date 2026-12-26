package main

import (
	"fmt"
	"testing"
)

type listSettings struct {
	Views []struct {
		ID         int64
		List, Name string
		Search     map[string]any
	}
	Columns []struct {
		List            string
		Ordered, Hidden []string
	}
}

// Everyone sets up their own lists, viewers too.
func TestListSettings(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	alice.want(201, "POST", "/v1/users", `{"name":"Bob","email":"bob@example.com","role":"viewer","status":"invited"}`)
	bob := app.login(t, "bob")

	var view ref
	const newView = `{"list":"orders","name":"Facebook","search":{"q":"mai","financial":"paid"}}`
	bob.want(201, "POST", "/v1/saved-views", newView).decode(t, &view)
	bob.want(409, "POST", "/v1/saved-views", `{"list":"orders","name":"facebook","search":{}}`)
	bob.want(422, "POST", "/v1/saved-views", `{"list":"orders","name":"","search":{}}`)
	bob.want(201, "POST", "/v1/saved-views", `{"list":"products","name":"Facebook","search":{}}`)
	alice.want(201, "POST", "/v1/saved-views", newView)

	path := fmt.Sprintf("/v1/saved-views/%d", view.ID)
	alice.want(404, "PATCH", path, `{"name":"Mine"}`)
	alice.want(404, "DELETE", path, "")
	bob.want(200, "PATCH", path, `{"name":"Zalo"}`)
	bob.want(200, "PATCH", path, `{"search":{"q":"an"}}`)
	bob.want(422, "PATCH", path, `{"search":null}`)

	bob.want(200, "PUT", "/v1/list-columns/orders", `{"ordered":["note","total"],"hidden":["total"]}`)
	bob.want(200, "PUT", "/v1/list-columns/orders", `{"ordered":["total","note"],"hidden":[]}`)

	var s listSettings
	bob.want(200, "GET", "/v1/list-settings", "").decode(t, &s)
	if len(s.Views) != 2 || s.Views[0].Name != "Zalo" || s.Views[0].Search["q"] != "an" || len(s.Views[0].Search) != 1 {
		t.Errorf("bob's views: %+v", s.Views)
	}
	if len(s.Columns) != 1 || fmt.Sprint(s.Columns[0]) != "{orders [total note] []}" {
		t.Errorf("bob's columns: %+v", s.Columns)
	}

	bob.want(204, "DELETE", path, "")
	bob.want(204, "DELETE", "/v1/list-columns/orders", "")
	s = listSettings{}
	bob.want(200, "GET", "/v1/list-settings", "").decode(t, &s)
	if len(s.Views) != 1 || len(s.Columns) != 0 {
		t.Errorf("after deleting: %+v", s)
	}
	alice.want(200, "GET", "/v1/list-settings", "").decode(t, &s)
	if len(s.Views) != 1 || len(s.Columns) != 0 {
		t.Errorf("alice's: %+v", s)
	}
}
