package payment

import (
	"context"
	"net/http"
	"net/url"
	"strconv"

	"github.com/vanthao03596/bodego/api/internal/text"
)

// fake stands in for a real provider: its page has a button for a payment that
// works and one for a payment that fails, and no money moves. Anyone with a
// payment link can mark that order as paid, so it is not for a live shop.
type fake struct{}

func (fake) Name() string { return "fake" }

func (fake) Start(_ context.Context, a Attempt) (string, error) {
	return "/payments/fake?" + url.Values{
		"reference": {a.Reference}, "order": {a.OrderNumber}, "amount": {strconv.FormatInt(a.Amount, 10)}, "currency": {a.Currency}, "country": {a.Country}, "language": {string(a.Language)},
	}.Encode(), nil
}

func (fake) Routes(mux *http.ServeMux, settle Settle) {
	mux.HandleFunc("GET /payments/fake", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		language := text.Language(q.Get("language"))
		amount, err := strconv.ParseInt(q.Get("amount"), 10, 64)
		if err != nil {
			fail(w, r, language, ErrUnknownAttempt)
			return
		}
		render(w, r, http.StatusOK, "fake", struct {
			text.Language
			Title, Reference, Number, Currency, Country string
			Amount                                      int64
		}{language, language.Say("Cổng thanh toán thử"), q.Get("reference"), q.Get("order"), q.Get("currency"), q.Get("country"), amount})
	})
	// A real provider reports from its own servers, with a signature to check here.
	mux.HandleFunc("POST /payments/fake", func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, 4<<10)
		amount, _ := strconv.ParseInt(r.PostFormValue("amount"), 10, 64)
		next, err := settle(r.Context(), Result{
			Reference: r.PostFormValue("reference"), Amount: amount, Success: r.PostFormValue("outcome") == "success",
		})
		if err != nil {
			fail(w, r, text.Language(r.PostFormValue("language")), err)
			return
		}
		http.Redirect(w, r, next, http.StatusSeeOther)
	})
}
