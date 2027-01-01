package payment

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// orderCode finds the order in what the customer wrote: transfer_reference in storefront/messages, in either language.
// Banks put their own text around it, and may drop the space.
var orderCode = regexp.MustCompile(`(?i)(?:DH|ORDER) *([0-9]+)`)

// orderNumbers are those that a transfer names.
func orderNumbers(content string) []string {
	numbers := []string{}
	for _, found := range orderCode.FindAllStringSubmatch(content, -1) {
		numbers = append(numbers, "#"+found[1])
	}
	return numbers
}

// record saves money that arrived, once however often it's reported. If it names one order it pays for that, and
// otherwise staff find out what it's for. Only a shop that sells in đồng has any use for it.
func (s *Service) record(ctx context.Context, m Money) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		var id int64
		err := tx.QueryRow(ctx, `INSERT INTO bank_transfer (reference, bank_reference, amount, content, sent_at)
			SELECT $1, $2, $3, $4, $5 FROM regional_setting WHERE currency = 'VND' ON CONFLICT (reference) DO NOTHING RETURNING id`,
			m.Reference, plain(m.BankReference), m.Amount, plain(m.Content), m.SentAt).Scan(&id)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		orders, err := rest.Rows[struct{ ID int64 }](ctx, tx, `SELECT id FROM orders WHERE number = ANY ($1)`, orderNumbers(m.Content))
		if err != nil || len(orders) != 1 {
			return err
		}
		return s.shop.MatchTransfer(ctx, tx, id, orders[0].ID, 0)
	})
}

// plain is without the zero bytes that Postgres refuses.
func plain(text string) string { return strings.ReplaceAll(text, "\x00", "") }

// recordNew records the transfers that the shop doesn't know yet.
func (s *Service) recordNew(ctx context.Context, all []Money) error {
	references := make([]string, len(all))
	for i, m := range all {
		references[i] = m.Reference
	}
	type row struct{ Reference string }
	known, err := rest.Rows[row](ctx, s.pool, `SELECT reference FROM bank_transfer WHERE reference = ANY ($1)`, references)
	if err != nil {
		return err
	}
	var errs []error
	for _, m := range all {
		if !slices.Contains(known, row{m.Reference}) {
			errs = append(errs, s.record(ctx, m))
		}
	}
	return errors.Join(errs...)
}

// report takes what a watcher says about money that arrived.
func (s *Service) report(from Watcher) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
		if err != nil {
			http.Error(w, "too long", http.StatusBadRequest)
			return
		}
		c, _, err := s.connected(r.Context())
		if err == nil && (c == nil || c.Watcher != from.ID) {
			http.NotFound(w, r)
			return
		}
		if err == nil {
			err = s.take(r.Context(), from, c, r.Header, body)
		}
		if errors.Is(err, ErrNotSigned) {
			http.Error(w, "wrong signature", http.StatusBadRequest)
			return
		}
		if err != nil { // The watcher sends it again, and CatchUp finds it later.
			slog.ErrorContext(r.Context(), "report of a watcher", "watcher", from.ID, "err", err)
			http.Error(w, "try again", http.StatusInternalServerError)
		}
	}
}

// take records the money that a report is about.
func (s *Service) take(ctx context.Context, from Watcher, c *connected, header http.Header, body []byte) error {
	keys, err := s.unlock(c)
	if err != nil {
		return err
	}
	m, err := s.watch(from, keys).Reported(header, body, c.BankID)
	if err != nil || m == nil || c.Since == nil {
		return err
	}
	return s.record(ctx, *m)
}

// ReceivedTransfer is money that arrived on the shop's account.
type ReceivedTransfer struct {
	ID            int64     `json:"id"`
	SentAt        time.Time `json:"sentAt"`
	Amount        int64     `json:"amount"`
	Content       string    `json:"content" doc:"What the customer wrote, with what the banks added."`
	BankReference string    `json:"bankReference"`
	OrderID       *int64    `json:"orderId" doc:"What it paid for. Null while nobody knows."`
	OrderNumber   *string   `json:"orderNumber"`
	Ignored       bool      `json:"ignored" doc:"Staff said that it isn't for an order."`
}

const selectTransfer = `SELECT b.id, b.sent_at, b.amount, b.content, b.bank_reference, o.id AS order_id, o.number AS order_number, b.ignored
	FROM bank_transfer b LEFT JOIN payment_transaction p ON p.id = b.transaction_id LEFT JOIN orders o ON o.id = p.order_id`

func readTransfer(ctx context.Context, db rest.DB, id int64) (ReceivedTransfer, error) {
	b, err := rest.Row[ReceivedTransfer](ctx, db, selectTransfer+` WHERE b.id = $1`, id)
	customer.HideContacts(ctx, "", &b.Content) // Also the number of their account.
	return b, err
}

func (s *Service) registerTransfers(mux *http.ServeMux, api huma.API) {
	for _, w := range s.watchers {
		mux.HandleFunc("POST "+w.reportPath(), s.report(w))
	}

	type listInput struct {
		rest.ListQuery
		State string `query:"state" enum:"waiting,matched,ignored" doc:"waiting: nobody knows yet which order they're for."`
	}
	activity.List(api, s.pool, "/v1/bank-transfers", "List the bank transfers that arrived", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[ReceivedTransfer]], error) {
		page, err := rest.Find[ReceivedTransfer](ctx, s.pool, in.ListQuery, rest.List{
			// Who can't see a phone number in it can't look for one either.
			SQL: selectTransfer + ` WHERE ` + rest.Found(`concat_ws(' ', o.number, b.bank_reference, b.amount, CASE WHEN @contacts THEN b.content END)`) + `
				AND CASE @state WHEN 'waiting' THEN b.transaction_id IS NULL AND NOT b.ignored WHEN 'matched' THEN b.transaction_id IS NOT NULL WHEN 'ignored' THEN b.ignored ELSE true END`,
			Args:  pgx.NamedArgs{"state": in.State, "contacts": auth.Can(ctx, auth.ContactsView)},
			Sorts: map[string]string{"": "sent_at", "sentAt": "sent_at", "amount": "amount"},
		})
		for i := range page.Items {
			customer.HideContacts(ctx, "", &page.Items[i].Content)
		}
		return rest.Reply(page, err)
	}, auth.Needs(auth.OrdersView))

	type matchingOrder struct {
		OrderID int64 `json:"orderId" minimum:"1"`
	}
	rest.Handle(api, http.MethodPost, "/v1/bank-transfers/{id}/order", "Record which order a bank transfer is for", func(ctx context.Context, in *rest.Change[matchingOrder]) (*rest.Output[ReceivedTransfer], error) {
		return activity.Save(ctx, s.pool, "bank-transfers", in.ID, func(tx pgx.Tx) (int64, error) {
			return in.ID, s.shop.MatchTransfer(ctx, tx, in.ID, in.Body.OrderID, auth.User(ctx).ID)
		}, readTransfer)
	}, auth.Needs(auth.OrdersPay))

	type ignoredTransfer struct {
		Ignored bool `json:"ignored"`
	}
	rest.Handle(api, http.MethodPatch, "/v1/bank-transfers/{id}", "Say that a bank transfer isn't for an order, or may be after all", func(ctx context.Context, in *rest.Change[ignoredTransfer]) (*rest.Output[ReceivedTransfer], error) {
		return activity.Save(ctx, s.pool, "bank-transfers", in.ID, func(tx pgx.Tx) (int64, error) {
			tag, err := tx.Exec(ctx, `UPDATE bank_transfer SET ignored = $2 WHERE id = $1 AND transaction_id IS NULL`, in.ID, in.Body.Ignored)
			if err == nil && tag.RowsAffected() == 0 {
				err = rest.Conflict(msg.BankTransferHasOrder())
			}
			return in.ID, err
		}, readTransfer)
	}, auth.Needs(auth.OrdersPay))
}
