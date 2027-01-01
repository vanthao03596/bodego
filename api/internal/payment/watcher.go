package payment

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// Watcher is a company that watches the shop's bank account and tells it about money that arrives. It never holds any.
// To add one, write a package like apipay and add it in cmd/api/main.go: neither this package nor the panel has a list
// of watchers.
type Watcher struct {
	ID      string // In addresses and in the database, such as apipay.
	Name    string // What people say, such as ApiPay.
	Website string // Where a shop has its account.

	WhatItNeeds     *text.Message // For a shop that wants to connect, such as an account.
	WhereToFindKeys *text.Message

	URL     string // The address of its API.
	TestKey string // How the access keys of its sandbox start, where the money isn't real. Empty without a sandbox.

	Open func(Login) Watch
}

// Login is what a watcher knows the shop by.
type Login struct {
	URL      string
	Requests *http.Client
	WatcherKeys
}

// WatcherKeys are saved encrypted, under these names.
type WatcherKeys struct {
	AccessKey     string
	SecretKey     string
	WebhookSecret string // From StartReports. Empty if there are no reports.
}

// Watch is what the shop can do at a watcher. Its errors are ErrWrongKeys, ErrNoPlan, ErrNoAccount, ErrAccountOff, or
// anything else when the watcher doesn't answer. An account is what the watcher calls a bank account.
type Watch interface {
	Accounts(ctx context.Context) ([]BankAccount, error)
	// Account returns one, also with ErrAccountOff.
	Account(ctx context.Context, account string) (BankAccount, error)
	// Arrived lists the money that the watcher noticed on an account from a time on.
	Arrived(ctx context.Context, account string, from time.Time) ([]Money, error)
	// StartReports makes the watcher tell address about money that arrives on the account.
	StartReports(ctx context.Context, account, address string) (id, secret string, err error)
	StopReports(ctx context.Context, id string) error
	// Reported reads a report. It's nil when the report isn't about money for the account, and ErrNotSigned is for one
	// that the watcher didn't send.
	Reported(header http.Header, body []byte, account string) (*Money, error)
}

// The ways in which a connection doesn't work.
var (
	ErrWrongKeys  = errors.New("the watcher doesn't take the keys")
	ErrNoPlan     = errors.New("the shop has no plan at the watcher")
	ErrNoAccount  = errors.New("the bank account isn't at the watcher anymore")
	ErrAccountOff = errors.New("the bank account is off at the watcher")
	errLostKeys   = errors.New("the keys were encrypted with another SECRETS_KEY")
)

// ErrNotSigned is that someone else sent a report.
var ErrNotSigned = errors.New("the watcher didn't sign the report")

// BankAccount is one that the shop has linked at a watcher.
type BankAccount struct {
	ID     string `json:"id"`
	Bank   string `json:"bank"`
	Number string `json:"account" doc:"The number that customers have to send their money to."`
	Holder string `json:"holder"`
	Active bool   `json:"active"`
}

// Money is a transfer that arrived.
type Money struct {
	Reference     string // The watcher's, unlike those of any other watcher. The same one is recorded once.
	BankReference string // The bank's, as on the statement.
	Amount        int64  // In đồng, more than nothing.
	Content       string // What the customer wrote, with what the banks added.
	SentAt        time.Time
}

// watcher returns the one with an ID, or pgx.ErrNoRows, which clients see as 404.
func (s *Service) watcher(id string) (Watcher, error) {
	for _, w := range s.watchers {
		if w.ID == id {
			return w, nil
		}
	}
	return Watcher{}, pgx.ErrNoRows
}

func (s *Service) watch(w Watcher, keys WatcherKeys) Watch {
	return w.Open(Login{w.URL, s.requests, keys})
}

// reportPath is where a watcher reports.
func (w Watcher) reportPath() string { return "/payments/" + w.ID }
