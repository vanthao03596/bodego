package rest

import (
	"net/http"
	"slices"

	"github.com/vanthao03596/bodego/api/internal/text"
)

// Problem is an error as clients get it (RFC 9457). A message of ours is said when it's sent, in the language of
// who asked, and comes with its name as the code.
type Problem struct {
	Title  string   `json:"title,omitempty" doc:"The HTTP status in words."`
	Status int      `json:"status,omitempty" doc:"The HTTP status."`
	Detail string   `json:"detail,omitempty" doc:"What went wrong, for people. It's in their language."`
	Code   string   `json:"code,omitempty" doc:"The same for programs, such as sku_taken."`
	Errors []*Wrong `json:"errors,omitempty" doc:"The parts of the request that are wrong."`

	message *text.Message // Instead of Detail and Code, until it's said.
}

// Wrong says what is wrong with one part of a request.
type Wrong struct {
	Location string `json:"location,omitempty" doc:"Such as body.items[3].tags or path.id."`
	Message  string `json:"message,omitempty" doc:"What is wrong with it, for people."`
	Code     string `json:"code,omitempty" doc:"The same for programs."`
	Value    any    `json:"value,omitempty" doc:"What was sent."`

	message *text.Message // Instead of Message and Code, until it's said.
}

// NewProblem has a message about one field of the request body, or about none.
func NewProblem(status int, field string, message *text.Message) *Problem {
	p := &Problem{Title: http.StatusText(status), Status: status, message: message}
	if field != "" {
		p.Errors = []*Wrong{NewWrong("body."+field, message)}
	}
	return p
}

// NewWrong has a message about a part of the request.
func NewWrong(location string, message *text.Message) *Wrong {
	return &Wrong{Location: location, message: message}
}

// In says it in a language.
func (p *Problem) In(l text.Language) *Problem {
	said := *p // It can be a variable that the next person gets too.
	if m := p.message; m != nil {
		said.Detail, said.Code, said.message = m.In(l), m.Name(), nil
	}
	said.Errors = slices.Clone(p.Errors)
	for i, e := range p.Errors {
		if m := e.message; m != nil {
			said.Errors[i] = &Wrong{Location: e.Location, Message: m.In(l), Code: m.Name(), Value: e.Value}
		}
	}
	return &said
}

func (p *Problem) Error() string { return p.In(text.Vietnamese).Detail }

// GetStatus is for Huma.
func (p *Problem) GetStatus() int { return p.Status }

// ContentType is for Huma, too.
func (p *Problem) ContentType(string) string { return "application/problem+json" }

// Refuse is an error with a message for who asked.
func Refuse(status int, message *text.Message) error { return NewProblem(status, "", message) }

// Invalid is a 422 that points at one field of the request body.
func Invalid(field string, message *text.Message) error {
	return NewProblem(http.StatusUnprocessableEntity, field, message)
}

// Conflict is a 409.
func Conflict(message *text.Message) error { return Refuse(http.StatusConflict, message) }

// Forbidden is a 403.
func Forbidden(message *text.Message) error { return Refuse(http.StatusForbidden, message) }
