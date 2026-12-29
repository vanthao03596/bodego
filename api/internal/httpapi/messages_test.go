package httpapi

import (
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// Huma writes its values into names of messages. Each has to come out as that message, with the value in it.
func TestChecksHaveMessages(t *testing.T) {
	for _, written := range checks {
		name, value, _ := strings.Cut(written, " ")
		if value != "" {
			written = name + " " + value[:strings.Index(value, "%")] + "7"
		}
		w := wrong(&huma.ErrorDetail{Message: written})
		said := problem(422, "")
		said.Errors = append(said.Errors, w)
		got := said.In(text.English).Errors[0]
		if got.Code != name || got.Message == name || strings.Contains(got.Message, "nil") || (value != "") != strings.Contains(got.Message, "7") {
			t.Errorf("%q says %q (%s)", written, got.Message, got.Code)
		}
	}
}
