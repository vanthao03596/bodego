package payment

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Connection is the shop's account at a Watcher, which tells it about bank transfers. Admins connect it in the panel.
// There is one at a time, for the one account that customers pay to.
type Connection struct {
	Available bool       `json:"available" db:"-" doc:"Whether the server can keep keys. It needs SECRETS_KEY for that."`
	Watcher   string     `json:"watcher" doc:"The ID of the watcher. Empty without a connection."`
	Name      string     `json:"name" db:"-" doc:"What people call the watcher."`
	ReportTo  string     `json:"reportTo" db:"-" doc:"The address where the watcher reports transfers. Empty without a connection."`
	Connected bool       `json:"connected"`
	Automatic bool       `json:"automatic" doc:"Transfers that arrive pay for their order by themselves. Otherwise staff record them."`
	Key       string     `json:"key" doc:"Enough of the access key to recognize it."`
	Test      bool       `json:"test" doc:"It's a key of the sandbox, where the money isn't real."`
	Bank      string     `json:"bank"`
	Account   string     `json:"account" doc:"The number that customers have to send their money to, or it isn't reported."`
	Holder    string     `json:"holder"`
	Reports   bool       `json:"reports" doc:"The watcher reports a transfer right away. Otherwise the server asks every minute, because the watcher can't reach reportTo."`
	Problem   string     `json:"problem" enum:",key,plan,account,inactive,failed" doc:"Why the last check didn't work: the key is wrong, the plan has ended, the watcher doesn't have the bank account anymore, it's off there, or something else, which can pass."`
	CheckedAt *time.Time `json:"checkedAt" doc:"When a check last worked."`
}

// connected is the only row of bank_connection.
type connected struct {
	Watcher   string
	Keys      []byte
	BankID    string
	Account   string
	WebhookID *string
	Since     *time.Time
	CheckedAt *time.Time
	Problem   string
}

func (s *Service) readConnection(ctx context.Context, db rest.DB, _ int64) (c Connection, err error) {
	c, err = rest.Row[Connection](ctx, db, `SELECT watcher, true AS connected, since IS NOT NULL AS automatic, key_hint AS key, test, bank, account, holder,
		webhook_id IS NOT NULL AS reports, problem, checked_at FROM bank_connection`)
	if err == nil {
		var w Watcher
		if w, err = s.watcher(c.Watcher); err == nil {
			c.Name, c.ReportTo = w.Name, s.baseURL+w.reportPath()
		}
	}
	if errors.Is(err, pgx.ErrNoRows) {
		c, err = Connection{}, nil
	}
	c.Available = s.secrets != nil
	return c, err
}

// connected is nil when there is no connection, or its watcher isn't there anymore.
func (s *Service) connected(ctx context.Context) (*connected, Watcher, error) {
	c, err := rest.Row[connected](ctx, s.pool, `SELECT watcher, keys, bank_id, account, webhook_id, since, checked_at, problem FROM bank_connection`)
	var w Watcher
	if err == nil {
		w, err = s.watcher(c.Watcher)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, w, nil
	}
	return &c, w, err
}

func (s *Service) unlock(c *connected) (keys WatcherKeys, err error) {
	if s.secrets == nil {
		return keys, errLostKeys
	}
	data, err := s.secrets.Open(c.Keys, c.Watcher)
	if err != nil {
		return keys, errLostKeys
	}
	return keys, json.Unmarshal(data, &keys)
}

// maxCatchUp is how far back the shop asks, if it couldn't for a long time.
const maxCatchUp = 30 * 24 * time.Hour

// CatchUp asks for the money whose report didn't get here. Without an error the shop knows of everything that has
// arrived, or staff record transfers by hand.
func (s *Service) CatchUp(ctx context.Context) error {
	c, w, err := s.connected(ctx)
	if err != nil || c == nil || c.Since == nil {
		return err
	}
	return s.checkConnection(ctx, w, c)
}

// checkConnection finds out whether it works, and does CatchUp if it's on.
func (s *Service) checkConnection(ctx context.Context, w Watcher, c *connected) error {
	now := time.Now()
	account, err := s.ask(ctx, w, c, now)
	problem := problemOf(err)
	if problem != "" && problem != c.Problem {
		slog.WarnContext(ctx, "connection to a watcher", "watcher", w.ID, "problem", problem, "err", err)
	}
	// Someone may have connected another account meanwhile.
	_, saveErr := s.pool.Exec(ctx, `UPDATE bank_connection SET problem = $2, checked_at = CASE WHEN $2 = '' THEN $3 ELSE checked_at END, account = coalesce(nullif($4, ''), account) WHERE keys = $1`,
		c.Keys, problem, now, account.Number)
	return errors.Join(err, saveErr)
}

func (s *Service) ask(ctx context.Context, w Watcher, c *connected, now time.Time) (account BankAccount, err error) {
	keys, err := s.unlock(c)
	if err != nil {
		return account, err
	}
	watch := s.watch(w, keys)
	if account, err = watch.Account(ctx, c.BankID); err != nil || c.Since == nil {
		return account, err
	}
	from := now.Add(-maxCatchUp)
	if c.CheckedAt != nil && c.CheckedAt.Add(-24*time.Hour).After(from) {
		from = c.CheckedAt.Add(-24 * time.Hour) // A bank can be hours late.
	}
	if c.Since.After(from) {
		from = *c.Since
	}
	all, err := watch.Arrived(ctx, c.BankID, from)
	if err != nil {
		return account, err
	}
	return account, s.recordNew(ctx, all)
}

func problemOf(err error) string {
	switch {
	case err == nil:
		return ""
	case errors.Is(err, errLostKeys), errors.Is(err, ErrWrongKeys):
		return "key"
	case errors.Is(err, ErrNoPlan):
		return "plan"
	case errors.Is(err, ErrNoAccount):
		return "account"
	case errors.Is(err, ErrAccountOff):
		return "inactive"
	}
	return "failed"
}

// explain says it to who tries to connect.
func explain(ctx context.Context, w Watcher, err error) error {
	switch problemOf(err) {
	case "key":
		return rest.Invalid("secretKey", msg.WatcherKeyIsWrong(w.Name))
	case "plan":
		return rest.Conflict(msg.WatcherNeedsAPlan(w.Name))
	case "account", "inactive":
		return rest.Invalid("bankId", msg.WatcherAccountIsOff(w.Name))
	}
	slog.ErrorContext(ctx, "connecting a watcher", "watcher", w.ID, "err", err)
	return rest.Conflict(msg.WatcherDidntAnswer(w.Name))
}

// Keys are what an admin copies from a watcher.
type Keys struct {
	Watcher   string `json:"watcher" maxLength:"40" doc:"The ID of the watcher."`
	AccessKey string `json:"accessKey" maxLength:"200" doc:"Empty: the ones that are connected."`
	SecretKey string `json:"secretKey" maxLength:"200"`
}

// enter returns the watcher and the keys that an admin wants to connect.
func (s *Service) enter(ctx context.Context, in Keys) (w Watcher, keys WatcherKeys, err error) {
	if w, err = s.watcher(in.Watcher); err != nil {
		return w, keys, err
	}
	if s.secrets == nil {
		return w, keys, rest.Conflict(msg.SecretsKeyIsMissing())
	}
	keys = WatcherKeys{AccessKey: strings.TrimSpace(in.AccessKey), SecretKey: strings.TrimSpace(in.SecretKey)}
	if keys.AccessKey != "" && keys.SecretKey != "" {
		return w, keys, nil
	}
	if keys.AccessKey == "" && keys.SecretKey == "" {
		if c, _, err := s.connected(ctx); err != nil {
			return w, keys, err
		} else if c != nil && c.Watcher == w.ID {
			if keys, err = s.unlock(c); err == nil {
				return w, keys, nil
			}
		}
	}
	return w, keys, rest.Invalid("secretKey", msg.WatcherKeyIsWrong(w.Name))
}

func (w Watcher) isTest(accessKey string) bool {
	return w.TestKey != "" && strings.HasPrefix(accessKey, w.TestKey)
}

// NewConnection is the bank account to connect.
type NewConnection struct {
	Keys
	BankID   string `json:"bankId" minLength:"1" maxLength:"100"`
	BankBin  string `json:"bankBin" pattern:"^([0-9]{6})?$" doc:"The bank's six digits in VietQR. Customers get the QR code of this account from now on, unless it's a test."`
	BankName string `json:"bankName" maxLength:"100"`
}

func (s *Service) connect(ctx context.Context, in NewConnection) (*rest.Output[Connection], error) {
	w, keys, err := s.enter(ctx, in.Keys)
	if err != nil {
		return nil, err
	}
	watch, test := s.watch(w, keys), w.isTest(keys.AccessKey)
	account, err := watch.Account(ctx, in.BankID)
	if err != nil {
		return nil, explain(ctx, w, err)
	}
	if !test && in.BankBin == "" {
		return nil, rest.Invalid("bankBin", msg.ChooseBank())
	}
	before, old, err := s.connected(ctx)
	if err != nil {
		return nil, err
	}
	id := int64(0)
	if before != nil {
		id = only
	}
	webhook, secret, err := watch.StartReports(ctx, account.ID, s.baseURL+w.reportPath())
	if err != nil { // Such as a server that isn't on the internet. It can still ask.
		slog.WarnContext(ctx, "the watcher doesn't report", "watcher", w.ID, "err", err)
	}
	keys.WebhookSecret = secret
	sealed, err := json.Marshal(keys) //nolint:gosec // It's encrypted below.
	if err != nil {
		return nil, err
	}
	out, err := activity.Save(ctx, s.pool, "bank-connection", id, func(tx pgx.Tx) (int64, error) {
		// What arrived before it was on, or on another account, was for staff to record.
		if _, err := tx.Exec(ctx, `INSERT INTO bank_connection (watcher, keys, key_hint, test, bank_id, bank, account, holder, webhook_id, since) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, nullif($9, ''), now())
			ON CONFLICT (id) DO UPDATE SET watcher = EXCLUDED.watcher, keys = EXCLUDED.keys, key_hint = EXCLUDED.key_hint, test = EXCLUDED.test, bank_id = EXCLUDED.bank_id, bank = EXCLUDED.bank, account = EXCLUDED.account, holder = EXCLUDED.holder,
				webhook_id = EXCLUDED.webhook_id, since = CASE WHEN bank_connection.since IS NULL OR (bank_connection.watcher, bank_connection.bank_id) = (EXCLUDED.watcher, EXCLUDED.bank_id) THEN bank_connection.since ELSE now() END, checked_at = NULL, problem = ''`,
			w.ID, s.secrets.Seal(sealed, w.ID), w.hint(keys.AccessKey), test, account.ID, account.Bank, account.Number, account.Holder, webhook); err != nil {
			return 0, err
		}
		if test {
			return only, nil
		}
		was, err := readSettings(ctx, tx, only)
		if err != nil {
			return 0, err
		}
		if _, err := tx.Exec(ctx, `UPDATE payment_setting SET bank_bin = $1, bank_name = $2, bank_account = $3, bank_holder = $4`, in.BankBin, in.BankName, account.Number, account.Holder); err != nil {
			return 0, err
		}
		is, err := readSettings(ctx, tx, only)
		if err != nil {
			return 0, err
		}
		return only, activity.Changed(ctx, tx, "payment-settings", only, was, is)
	}, s.readConnection)
	if err != nil {
		stopReports(ctx, w, watch, webhook)
		return nil, err
	}
	s.forget(ctx, old, before)
	return out, nil
}

// hint is "ak_test_…1a2b".
func (w Watcher) hint(key string) string {
	start := ""
	if w.isTest(key) {
		start = w.TestKey
	}
	return start + "…" + key[max(len(start), len(key)-4):]
}

// forget stops the reports of a connection that is over. If that fails, they're refused for their signature.
func (s *Service) forget(ctx context.Context, w Watcher, c *connected) {
	if c == nil || c.WebhookID == nil {
		return
	}
	if keys, err := s.unlock(c); err == nil {
		stopReports(ctx, w, s.watch(w, keys), *c.WebhookID)
	}
}

func stopReports(ctx context.Context, w Watcher, watch Watch, webhook string) {
	if webhook == "" {
		return
	}
	if err := watch.StopReports(ctx, webhook); err != nil {
		slog.WarnContext(ctx, "a watcher still reports to an old address", "watcher", w.ID, "webhook", webhook, "err", err)
	}
}

func (s *Service) registerConnection(api huma.API) {
	const path = "/v1/bank-connection"
	rest.Handle(api, http.MethodGet, path, "Get the connection that confirms bank transfers", func(ctx context.Context, _ *struct{}) (*rest.Output[Connection], error) {
		return rest.Reply(s.readConnection(ctx, s.pool, only))
	}, auth.Needs(auth.PaymentsEdit))

	type watcherInfo struct {
		ID              string `json:"id"`
		Name            string `json:"name" doc:"What people call it."`
		Website         string `json:"website" doc:"Where a shop has its account."`
		WhatItNeeds     string `json:"whatItNeeds" doc:"What to have at hand for connecting."`
		WhereToFindKeys string `json:"whereToFindKeys"`
	}
	type watchers struct {
		Items []watcherInfo `json:"items" nullable:"false"`
	}
	rest.Handle(api, http.MethodGet, path+"/watchers", "List the companies that can confirm bank transfers", func(ctx context.Context, _ *struct{}) (*rest.Output[watchers], error) {
		out, language := watchers{[]watcherInfo{}}, text.Of(ctx)
		for _, w := range s.watchers {
			out.Items = append(out.Items, watcherInfo{w.ID, w.Name, w.Website, w.WhatItNeeds.In(language), w.WhereToFindKeys.In(language)})
		}
		return rest.Reply(out, nil)
	}, auth.Needs(auth.PaymentsEdit))

	type accounts struct {
		Items []BankAccount `json:"items" nullable:"false"`
		Test  bool          `json:"test"`
	}
	rest.Handle(api, http.MethodPost, path+"/accounts", "List the bank accounts that a key can connect", func(ctx context.Context, in *rest.Input[Keys]) (*rest.Output[accounts], error) {
		w, keys, err := s.enter(ctx, in.Body)
		if err != nil {
			return nil, err
		}
		all, err := s.watch(w, keys).Accounts(ctx)
		if err != nil {
			return nil, explain(ctx, w, err)
		}
		return rest.Reply(accounts{append([]BankAccount{}, all...), w.isTest(keys.AccessKey)}, nil)
	}, auth.Needs(auth.PaymentsEdit))

	rest.Handle(api, http.MethodPut, path, "Connect a bank account at a watcher", func(ctx context.Context, in *rest.Input[NewConnection]) (*rest.Output[Connection], error) {
		return s.connect(ctx, in.Body)
	}, auth.Needs(auth.PaymentsEdit))

	type onOff struct {
		Automatic bool `json:"automatic"`
	}
	rest.Handle(api, http.MethodPatch, path, "Turn it on or off", func(ctx context.Context, in *rest.Input[onOff]) (*rest.Output[Connection], error) {
		return activity.Save(ctx, s.pool, "bank-connection", only, func(tx pgx.Tx) (int64, error) {
			return only, rest.Changed(tx.Exec(ctx, `UPDATE bank_connection SET since = CASE WHEN $1 THEN coalesce(since, now()) END`, in.Body.Automatic))
		}, s.readConnection)
	}, auth.Needs(auth.PaymentsEdit))

	rest.Handle(api, http.MethodPost, path+"/check", "Check the connection, and ask for transfers that weren't reported", func(ctx context.Context, _ *struct{}) (*rest.Output[Connection], error) {
		c, w, err := s.connected(ctx)
		if err != nil {
			return nil, err
		}
		if c != nil {
			_ = s.checkConnection(ctx, w, c) // It's in what this answers.
		}
		return rest.Reply(s.readConnection(ctx, s.pool, only))
	}, auth.Needs(auth.PaymentsEdit))

	rest.Handle(api, http.MethodDelete, path, "Disconnect the watcher and forget its keys", func(ctx context.Context, _ *struct{}) (*struct{}, error) {
		c, w, err := s.connected(ctx)
		if err != nil {
			return nil, err
		}
		if _, err := activity.Delete(ctx, s.pool, "bank-connection", only, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM bank_connection`))
		}, s.readConnection); err != nil {
			return nil, err
		}
		s.forget(ctx, w, c)
		return nil, nil
	}, auth.Needs(auth.PaymentsEdit))
}

// TransferArgs is the job that asks for transfers that weren't reported.
type TransferArgs struct{}

// Kind names the job in the queue.
func (TransferArgs) Kind() string { return "bank_transfer_check" }

// TransferWorker runs TransferArgs jobs.
type TransferWorker struct {
	river.WorkerDefaults[TransferArgs]
	service *Service
}

// NewTransferWorker returns a worker for the transfers of s.
func NewTransferWorker(s *Service) *TransferWorker { return &TransferWorker{service: s} }

// betweenChecks is how often the shop asks, although the watcher reports.
const betweenChecks = 10 * time.Minute

// Work asks if it's time to. When that fails, the next job tries again.
func (w *TransferWorker) Work(ctx context.Context, _ *river.Job[TransferArgs]) error {
	c, watcher, err := w.service.connected(ctx)
	if err != nil || c == nil || c.Since == nil || c.WebhookID != nil && c.CheckedAt != nil && time.Since(*c.CheckedAt) < betweenChecks {
		return err
	}
	_ = w.service.checkConnection(ctx, watcher, c) // It's in the log and in the panel.
	return nil
}
