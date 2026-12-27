package main

import (
	"fmt"
	"strings"
	"testing"
)

const colorful = `{"title":"Hat","handle":"hat","status":"active","options":[{"name":"Màu"%s,"values":["Đen","Lạ"]}],"variants":[
	{"optionValues":["Đen"],"price":1,"tracked":false,"requiresShipping":true,"taxable":true,"oversell":false},
	{"optionValues":["Lạ"],"price":1,"tracked":false,"requiresShipping":true,"taxable":true,"oversell":false}]}`

type displayed struct {
	ID       int64
	Options  []struct{ Name, Display string }
	Variants []struct{ ID int64 }
}

func TestOptionDisplay(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	var p displayed
	b.want(201, "POST", "/v1/products", fmt.Sprintf(colorful, "")).decode(t, &p)
	if p.Options[0].Display != "buttons" {
		t.Errorf("a new option shows as %q", p.Options[0].Display)
	}
	path := fmt.Sprintf("/v1/products/%d", p.ID)
	// Saves the same product, with the variants it has.
	save := func(status int, display string) {
		t.Helper()
		body := fmt.Sprintf(colorful, display)
		for _, v := range p.Variants {
			body = strings.Replace(body, `{"optionValues"`, fmt.Sprintf(`{"id":%d,"optionValues"`, v.ID), 1)
		}
		b.want(status, "PATCH", path, body)
		b.want(200, "GET", path, "").decode(t, &p)
	}
	save(200, `,"display":"color"`)
	if p.Options[0].Display != "color" {
		t.Errorf("after the change it shows as %q", p.Options[0].Display)
	}
	save(200, "")
	if p.Options[0].Display != "color" {
		t.Errorf("left out, it became %q", p.Options[0].Display)
	}
	save(422, `,"display":"slider"`)
}

func TestColors(t *testing.T) {
	b := newTestApp(t).login(t, "alice")
	b.want(201, "POST", "/v1/products", fmt.Sprintf(colorful, `,"display":"color"`))
	b.want(422, "POST", "/v1/colors", `{"name":"Lạ","hex":"red"}`)
	// "Đỏ" is in the list already. Here in capitals, with its accents as separate characters.
	if res := b.want(409, "POST", "/v1/colors", `{"name":"ĐO\u0309","hex":"#000000"}`); !strings.Contains(res.body, `"location":"body.name"`) {
		t.Error(res.body)
	}

	var color struct {
		ID   int64
		Hex2 *string
	}
	b.want(201, "POST", "/v1/colors", `{"name":"LẠ","hex":"#112233","hex2":"#ffffff"}`).decode(t, &color)
	looks := func() map[string]string {
		var found struct {
			Items []struct {
				Title string
				Color *struct {
					Hex  string
					Hex2 *string
				}
			}
		}
		b.want(200, "GET", "/v1/variants?q=hat", "").decode(t, &found)
		looks := map[string]string{}
		for _, v := range found.Items {
			if v.Color != nil {
				looks[v.Title] = v.Color.Hex
				if v.Color.Hex2 != nil {
					looks[v.Title] += *v.Color.Hex2
				}
			}
		}
		return looks
	}
	if got := looks(); got["Lạ"] != "#112233#ffffff" || got["Đen"] != "#1a1a1a" {
		t.Errorf("variants look like %v", got)
	}
	path := fmt.Sprintf("/v1/colors/%d", color.ID)
	b.want(200, "PATCH", path, `{"hex2":null}`).decode(t, &color)
	if color.Hex2 != nil {
		t.Errorf("still two colors: %s", *color.Hex2)
	}
	b.want(204, "DELETE", path, "")
	if got := looks(); got["Lạ"] != "" {
		t.Errorf("a deleted color still shows: %v", got)
	}
}
