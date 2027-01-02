// Package email tells customers about their order: that it was placed or paid, that a parcel is on its way, that it
// was cancelled, that they get money back, and what the shop decided about a return or an exchange they asked for.
//
// The SQL functions that change orders record what happened in order_event. Tell queues a job for each event
// that customers hear about, in the transaction that made it, and Worker writes the email from what the
// database says when it's sent.
package email

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/mail"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/rest"
	gomail "github.com/wneessen/go-mail"
)

// Queue is a queue of its own, for Args jobs: a slow mail server doesn't hold up other jobs.
const Queue = "email"

const (
	// maxAttempts gives a mail server about eleven hours to come back.
	maxAttempts = 12
	// timeout has to be shorter than what a shutdown waits for jobs.
	timeout = 10 * time.Second
)

// The types of order_event that customers hear about.
const (
	placed    = "order_placed"
	paid      = "order_sale_success" // Online. Then it's certain that the order goes on.
	shipped   = "order_fulfillment_success"
	cancelled = "order_cancelled"
	refunded  = "order_refund_success"
	approved  = "order_return_approved"
	declined  = "order_return_declined"
)

// Args is the job that sends one email.
type Args struct {
	EventID int64 `json:"event_id"` // Of order_event: what the email is about.
}

// Kind names the job in the queue.
func (Args) Kind() string { return "order_email" }

// InsertOpts puts the job in its queue.
func (Args) InsertOpts() river.InsertOpts {
	return river.InsertOpts{Queue: Queue, MaxAttempts: maxAttempts}
}

// Tell returns the function for store.Store that queues emails about what its transaction did to an order.
// Doing the same thing again does nothing, so it doesn't queue anything either.
func Tell(jobs *river.Client[pgx.Tx]) func(ctx context.Context, tx pgx.Tx, orderID int64) error {
	return func(ctx context.Context, tx pgx.Tx, orderID int64) error {
		// now() is when the transaction started, and so the time of every event it made.
		events, err := rest.Rows[struct{ ID int64 }](ctx, tx, `SELECT e.id FROM order_event e JOIN orders o ON o.id = e.order_id
			WHERE e.order_id = $1 AND e.created_at = now() AND e.type = ANY ($2) AND o.email IS NOT NULL ORDER BY e.id`,
			orderID, []string{placed, paid, shipped, cancelled, refunded, approved, declined})
		if err != nil {
			return err
		}
		for _, event := range events {
			if _, err := jobs.InsertTx(ctx, tx, Args{EventID: event.ID}, nil); err != nil {
				return err
			}
		}
		return nil
	}
}

// Config says how to send emails, and what they say about the shop.
type Config struct {
	Host     string
	Port     int
	Username string // Empty when the server asks for none.
	Password string
	From     mail.Address  // Its name is the shop's.
	ReplyTo  *mail.Address // Nil when nobody reads the answers.
	WebURL   string        // The shop's website, for links and photos.
	// How long customers have to pay in advance before the order is cancelled. 0 = as long as they like.
	PayWithin time.Duration
}

// Worker runs Args jobs.
type Worker struct {
	river.WorkerDefaults[Args]
	pool   *pgxpool.Pool
	config Config
	server *gomail.Client
}

// NewWorker returns a worker that uses pool. It doesn't connect to the mail server yet.
func NewWorker(pool *pgxpool.Pool, config Config) (*Worker, error) {
	options := []gomail.Option{gomail.WithPort(config.Port), gomail.WithTimeout(timeout)}
	switch {
	case config.Port == 465:
		options = append(options, gomail.WithSSL())
	case config.Username != "": // Never send the password where others can read it.
		options = append(options, gomail.WithTLSPolicy(gomail.TLSMandatory))
	default:
		options = append(options, gomail.WithTLSPolicy(gomail.TLSOpportunistic))
	}
	if config.Username != "" {
		options = append(options, gomail.WithSMTPAuth(gomail.SMTPAuthAutoDiscover), gomail.WithUsername(config.Username), gomail.WithPassword(config.Password))
	}
	server, err := gomail.NewClient(config.Host, options...)
	if err != nil {
		return nil, err
	}
	return &Worker{pool: pool, config: config, server: server}, nil
}

// Work sends the email, unless it was sent already or there is nothing to tell anymore.
func (w *Worker) Work(ctx context.Context, job *river.Job[Args]) error {
	n, err := w.read(ctx, job.Args.EventID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	l, err := w.write(ctx, n)
	if err != nil || l == nil {
		return err
	}
	wrong, err := w.send(ctx, n, l)
	switch {
	case err == nil:
		w.note(ctx, "order_email_sent", n)
		return nil
	case wrong:
		w.note(ctx, "order_email_failed", n)
		return river.JobCancel(err)
	case job.Attempt >= job.MaxAttempts:
		w.note(ctx, "order_email_failed", n)
	}
	return err
}

// send hands the email to the mail server. wrong means that trying again won't help: there is no such address.
func (w *Worker) send(ctx context.Context, n news, l *letter) (wrong bool, err error) {
	html, text, err := l.render()
	if err != nil {
		return false, err
	}
	m := gomail.NewMsg()
	m.FromMailAddress(&w.config.From)
	if w.config.ReplyTo != nil {
		m.ReplyToMailAddress(w.config.ReplyTo)
	}
	if err := m.To(n.Email); err != nil {
		return true, errors.New("not an email address")
	}
	m.Subject(l.Subject)
	m.SetDate()
	// The same one when it's sent again, so that a mailbox can drop the second.
	_, domain, _ := strings.Cut(w.config.From.Address, "@")
	m.SetMessageIDWithValue(fmt.Sprintf("order-event-%d@%s", n.ID, domain))
	m.SetGenHeader("Auto-Submitted", "auto-generated") // Keeps away "I'm on holiday".
	m.SetBodyString(gomail.TypeTextPlain, text)
	m.AddAlternativeString(gomail.TypeTextHTML, html)

	err = w.server.DialAndSendWithContext(ctx, m)
	if err == nil || m.IsDelivered() {
		return false, nil
	}
	var refused *gomail.SendError
	wrong = errors.As(err, &refused) && refused.Reason == gomail.ErrSMTPRcptTo && !refused.IsTemp()
	// The log and the queue keep errors, but not who the customers are.
	return wrong, errors.New(strings.ReplaceAll(err.Error(), n.Email, "the customer"))
}

// note tells staff on the page of the order. The email is out, so a failure here must not send it again.
func (w *Worker) note(ctx context.Context, result string, n news) {
	if _, err := w.pool.Exec(ctx, `INSERT INTO order_event (order_id, type, payload)
		VALUES ($1, $2, jsonb_build_object('event', $3::bigint, 'about', $4::text, 'to', $5::text))`, n.OrderID, result, n.ID, n.Type, n.Email); err != nil {
		slog.ErrorContext(ctx, "email not noted", "event", n.ID, "result", result, "err", err)
	}
}
