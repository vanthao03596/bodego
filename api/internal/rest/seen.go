package rest

import (
	"reflect"

	"github.com/danielgtaylor/huma/v2"
)

// Seen has the fields of a record as they were when someone opened it to edit,
// for the fields they send. Without it a save writes over whatever is there.
type Seen map[string]any

// Schema describes it as an object with any fields, or null.
func (Seen) Schema(huma.Registry) *huma.Schema {
	return &huma.Schema{
		Type: huma.TypeObject, Nullable: true, AdditionalProperties: true,
		Description: "The same fields as they were in the record when it was opened. If one has changed since, nothing is saved and the answer is a 409.",
	}
}

// moving changes without anyone editing the record: stock, and names and prices
// that belong to other records.
var moving = map[string]bool{"available": true, "basePrice": true, "productTitle": true, "label": true}

// Check compares it with the record as it is now.
func (s Seen) Check(now map[string]any) error {
	for field, value := range s {
		if !same(value, now[field]) {
			const message = "Người khác vừa sửa phần này sau khi bạn mở trang. Xem bản mới rồi sửa lại."
			return huma.Error409Conflict(message, &huma.ErrorDetail{Location: "body.seen", Message: message})
		}
	}
	return nil
}

// same ignores what the client left out, because it may not know every field.
func same(seen, now any) bool {
	switch seen := seen.(type) {
	case map[string]any:
		now, ok := now.(map[string]any)
		if !ok {
			return false
		}
		for field, value := range seen {
			if !moving[field] && !same(value, now[field]) {
				return false
			}
		}
		return true
	case []any:
		now, ok := now.([]any)
		if !ok || len(now) != len(seen) {
			return false
		}
		for i := range seen {
			if !same(seen[i], now[i]) {
				return false
			}
		}
		return true
	}
	return reflect.DeepEqual(seen, now)
}
