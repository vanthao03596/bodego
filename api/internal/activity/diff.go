package activity

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/vanthao03596/bodego/api/internal/address"
)

// Change is one difference between a record before and after.
type Change struct {
	Field string `json:"field" doc:"As the API calls it, such as price."`
	Item  string `json:"item,omitempty" doc:"The part of the record it's about, such as a variant, or what was added or removed."`
	Kind  string `json:"kind" enum:"changed,added,removed,edited" doc:"edited: it's different, but the values aren't kept."`
	From  any    `json:"from,omitempty"`
	To    any    `json:"to,omitempty"`
}

const (
	maxChanges = 50
	maxText    = 200
)

// Fields that the server works out, or that say the same as another one.
var derived = map[string]bool{
	"id": true, "available": true, "inventoryItemId": true, "optionValues": true, "basePrice": true, "productTitle": true,
	"orderCount": true, "spent": true, "memberCount": true, "productCount": true, "usedCount": true, "lastLoginAt": true,
	"rebuiltAt": true, "products": true, "total": true, "roleId": true, "admin": true,
	"supplierId": true, "toLocationId": true, "transferId": true, "productId": true, "orderedAt": true, "goods": true, "tax": true,
	"bankBin": true, "currencyFixed": true, "currencyDigits": true, "locale": true,
	"subtotal": true, "landedUnitCost": true, "received": true, "rejected": true, "cancelled": true,
	"titleOutdated": true, "descriptionOutdated": true, "suggested": true,
}

// compare lists the fields that differ.
func compare(subject string, before, after map[string]any) Details {
	changes := compareFields(before, after, "")
	if subject == "discounts" {
		for i, c := range changes {
			// Basis points or an amount, depending on another field.
			if c.Field == "value" && before["valueType"] != after["valueType"] {
				changes[i] = Change{Field: c.Field, Kind: "edited"}
			} else if c.Field == "value" && after["valueType"] == "percentage" {
				changes[i].Field = "percentage"
			}
		}
	}
	if subject == "customers" {
		// The default one is also in the list of addresses.
		changes = slices.DeleteFunc(changes, func(c Change) bool { return c.Field == "address" })
		// The log outlives a customer who asked to be forgotten.
		for i, c := range changes {
			if c.Field != "state" {
				changes[i] = Change{Field: c.Field, Kind: "edited"}
			}
		}
		changes = slices.CompactFunc(changes, func(a, b Change) bool { return a.Kind == "edited" && b.Kind == "edited" && a.Field == b.Field })
	}
	if subject == "purchase-orders" {
		// Adds up what the lines say.
		changes = slices.DeleteFunc(changes, func(c Change) bool { return c.Field == "quantity" && c.Item == "" })
	}
	more := max(0, len(changes)-maxChanges)
	return Details{Changes: changes[:len(changes)-more], More: more}
}

func compareFields(before, after map[string]any, item string) []Change {
	all := maps.Clone(after)
	if all == nil {
		all = map[string]any{}
	}
	for field := range before {
		if _, ok := all[field]; !ok {
			all[field] = nil
		}
	}
	var changes []Change
	for _, field := range slices.Sorted(maps.Keys(all)) {
		from, to := before[field], after[field]
		if derived[field] || reflect.DeepEqual(from, to) || isEmpty(from) && isEmpty(to) {
			continue
		}
		oldParts, ok1 := partsOf(from)
		newParts, ok2 := partsOf(to)
		switch {
		case ok1 && ok2:
			changes = append(changes, compareParts(field, oldParts, newParts)...)
		case isPlain(field, from) && isPlain(field, to):
			changes = append(changes, Change{Field: field, Item: item, Kind: "changed", From: from, To: to})
		default:
			changes = append(changes, Change{Field: field, Item: item, Kind: "edited"})
		}
	}
	return changes
}

// part is one element of a list that people know by a name.
type part struct {
	key, name string
	fields    map[string]any // Nil for a list of texts.
}

func compareParts(field string, before, after []part) []Change {
	find := func(in []part, key string) (part, bool) {
		i := slices.IndexFunc(in, func(p part) bool { return p.key == key })
		if i < 0 {
			return part{}, false
		}
		return in[i], true
	}
	var changes []Change
	for _, was := range before {
		if is, ok := find(after, was.key); !ok {
			changes = append(changes, Change{Field: field, Item: was.name, Kind: "removed"})
		} else {
			changes = append(changes, compareFields(was.fields, is.fields, was.name)...)
		}
	}
	for _, is := range after {
		if _, ok := find(before, is.key); !ok {
			changes = append(changes, Change{Field: field, Item: is.name, Kind: "added"})
		}
	}
	if len(changes) == 0 {
		// The same parts in another order.
		changes = append(changes, Change{Field: field, Kind: "edited"})
	}
	return changes
}

// partsOf is false for a list whose elements have no name. An empty list goes
// with any other.
func partsOf(value any) ([]part, bool) {
	list, ok := value.([]any)
	if !ok {
		return nil, value == nil
	}
	parts := make([]part, len(list))
	for i, element := range list {
		switch e := element.(type) {
		case string:
			parts[i] = part{key: e, name: e}
		case map[string]any:
			name := titleOf(e, "")
			if variant, ok := e["variantTitle"].(string); ok {
				name = variant
			}
			if product, ok := e["productTitle"].(string); ok {
				name = product + " / " + name
			}
			id := e["id"]
			if id == nil {
				id = e["variantId"]
			}
			if name == "" || id == nil {
				return nil, false
			}
			parts[i] = part{key: fmt.Sprint(e["type"], id, e["minQty"]), name: name, fields: e}
		default:
			return nil, false
		}
	}
	return parts, true
}

// isPlain is whether a value can be shown as it is.
func isPlain(field string, value any) bool {
	if strings.HasSuffix(field, "Id") {
		return false
	}
	switch v := value.(type) {
	case nil, bool, float64:
		return true
	case string:
		return utf8.RuneCountInString(v) <= maxText && !strings.Contains(v, "<")
	}
	return false
}

func isEmpty(value any) bool {
	switch v := value.(type) {
	case nil:
		return true
	case string:
		return v == ""
	case []any:
		return len(v) == 0
	case map[string]any:
		return len(v) == 0
	}
	return false
}

// titleOf is what people call the record, in the shop's country. A customer may have none.
func titleOf(fields map[string]any, shop string) string {
	for _, field := range []string{"title", "name", "label"} {
		if text, _ := fields[field].(string); text != "" {
			return text
		}
	}
	last, _ := fields["lastName"].(string)
	first, _ := fields["firstName"].(string)
	return address.Address{FirstName: first, LastName: last, Country: shop}.FullName()
}
