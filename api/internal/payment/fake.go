package payment

import (
	"context"
	"net/http"
	"net/url"
	"strconv"
	"time"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// fake stands in for a real provider: its page has a button for a payment that
// works and one for a payment that fails, and no money moves. Anyone with a
// payment link can mark that order as paid, so it is not for a live shop.
type fake struct{ baseURL string }

// Fake is the provider for trying online payments out. baseURL is where customers reach this API.
func Fake(baseURL string) Provider {
	return Provider{ID: "fake", Name: "Fake", Test: true, Gateway: fake{baseURL}}
}

func (f fake) Open(_ context.Context, a Attempt) (Page, error) {
	return Page{ID: a.Reference, Expires: time.Now().Add(time.Hour), URL: f.baseURL + "/payments/fake?" + url.Values{
		"reference": {a.Reference}, "order": {a.OrderNumber}, "amount": {strconv.FormatInt(a.Amount, 10)}, "currency": {a.Currency}, "country": {a.Country}, "language": {string(a.Language)},
	}.Encode()}, nil
}

// Its buttons report right away, so when someone has to ask, nobody paid.
func (fake) Look(_ context.Context, id string) (Result, error) {
	return Result{Reference: id, Outcome: Closed}, nil
}

func (f fake) Close(ctx context.Context, id string) (Result, error) { return f.Look(ctx, id) }

func (fake) Refund(context.Context, Refund) (string, error) { return uuid.New().String(), nil }

func (fake) Routes(mux *http.ServeMux, desk Desk) {
	mux.HandleFunc("GET /payments/fake", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		language := text.Language(q.Get("language"))
		amount, err := strconv.ParseInt(q.Get("amount"), 10, 64)
		if err != nil {
			Fail(w, r, language, ErrUnknownAttempt)
			return
		}
		render(w, r, http.StatusOK, "fake", struct {
			text.Language
			Title, Reference, Number, Currency, Country string
			Amount                                      int64
		}{language, msg.PayTestGateway().In(language), q.Get("reference"), q.Get("order"), q.Get("currency"), q.Get("country"), amount})
	})
	// A real provider reports from its own servers, with a signature to check here.
	mux.HandleFunc("POST /payments/fake", func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
		amount, _ := strconv.ParseInt(r.PostFormValue("amount"), 10, 64)
		result := Result{Reference: r.PostFormValue("reference"), Outcome: Failed, Amount: amount, Currency: r.PostFormValue("currency"), PaymentID: r.PostFormValue("reference")}
		if r.PostFormValue("outcome") == "success" {
			result.Outcome = Paid
		}
		next, err := desk.Settle(r.Context(), result)
		if err != nil {
			Fail(w, r, text.Language(r.PostFormValue("language")), err)
			return
		}
		http.Redirect(w, r, next, http.StatusSeeOther)
	})
}
