// Package carrier has companies pick up the shop's parcels and deliver them. It makes waybills, finds the ward that a
// company means by an address, and follows what becomes of a parcel. Admins connect the shop's accounts in the panel.
// The packages ghn and ghtk talk to one company each, and say everything about it that the shop needs to know. For
// another one, write a package like them and add it in cmd/api/main.go: neither this package nor the panel nor the
// website has a list of companies.
package carrier

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/secret"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text"
)

// About is how a company differs from the others, for people and for forms.
type About struct {
	ID   string `json:"id" doc:"In addresses and in the database, such as ghn."`
	Name string `json:"name" doc:"What people say, such as GHN."`

	AccountPage   string `json:"accountPage" doc:"Where a shop finds its token."`
	NeedsShopCode bool   `json:"needsShopCode" doc:"It wants to hear whose token it is."`

	AsksForSize      bool      `json:"asksForSize" doc:"It wants to know how big a parcel is."`
	AsksForTransport bool      `json:"asksForTransport" doc:"The shop chooses between road and fly."`
	Inspections      []string  `json:"inspections" nullable:"false" doc:"What the shop can let customers do before they pay, in the words of Defaults. New connections start with the first."`
	Insurance        Insurance `json:"insurance"`
	LabelSizes       []string  `json:"labelSizes" nullable:"false" doc:"The papers that it has labels for, such as a5 or 80x80 (in millimeters)."`
	Tracking         string    `json:"tracking" doc:"Where anyone can follow a parcel, once its code is added at the end. Empty without such a page."`
}

// Insurance is what a shop can declare that a parcel is worth.
type Insurance struct {
	Min int64 `json:"min"`
	Max int64 `json:"max"`
}

// Company is one that delivers parcels.
type Company struct {
	About
	FullName         *text.Message // Such as Giao Hàng Nhanh (GHN).
	WhatItNeeds      *text.Message // For a shop that wants to connect, such as a token.
	WhereToFindToken *text.Message

	// The addresses of its API. An account of Test is another one, whose parcels nobody picks up. An empty address
	// isn't tried.
	Live, Test string

	Open func(Login) Account

	// Wards reads the company's list of wards, if it only delivers to addresses that are written as in there.
	Wards func(ctx context.Context, a Account, place int64) ([]Ward, error)

	// Reported finds out which waybill a report of the company is about. Nil for one that doesn't report: it's only
	// asked every half hour.
	Reported func(*http.Request) (code string, err error)
}

// Login is what a company knows an account by.
type Login struct {
	URL      string
	Token    string
	ShopCode string
	Requests *http.Client
}

// Account is what the shop can do at a company. Its errors are ErrWrongToken, ErrNoDelivery, a *Refused, or anything else when the
// company doesn't answer. A place is the company's number for where it picks up.
type Account interface {
	Places(ctx context.Context) ([]Place, error)
	// Quote asks what Create would cost, and does nothing.
	Quote(ctx context.Context, s Shipment) (Quote, error)
	// Create makes a waybill. For the Ref of an earlier one it returns that instead of making another.
	Create(ctx context.Context, s Shipment) (Made, error)
	// Cancel is refused with http.StatusConflict once it's too late.
	Cancel(ctx context.Context, place int64, code string) error
	Follow(ctx context.Context, place int64, code string) (State, error)
	Label(ctx context.Context, place int64, code, size string) (Label, error)
}

// ErrWrongToken is that the company doesn't know the token, or not anymore.
var ErrWrongToken = errors.New("the carrier doesn't take the token")

// ErrNoDelivery is that the company doesn't deliver to an address.
var ErrNoDelivery = errors.New("the carrier doesn't deliver there")

// Refused is what a company answers when it won't do something.
type Refused struct {
	Status int
	Code   string // Such as PHONE_INVALID. Often empty.
	Reason string // In words, mostly Vietnamese.
}

func (r *Refused) Error() string {
	return fmt.Sprintf("refused (%d %s): %s", r.Status, r.Code, r.Reason)
}

// Place is where a company picks parcels up. People enter them on its own pages.
type Place struct {
	ID      int64  `json:"id"`
	Name    string `json:"name"`
	Phone   string `json:"phone"`
	Address string `json:"address"`
}

// Shipment is a parcel to pick up.
type Shipment struct {
	Ref     string // What the shop calls it. Empty for a quote.
	From    Place
	To      Recipient
	Content string
	Parcel
}

// Recipient is who gets a parcel, and where.
type Recipient struct{ Name, Phone, Street, Ward, Province string }

// Quote is what a company says about a parcel before it's booked.
type Quote struct {
	Fee        int64      `json:"fee" doc:"What the carrier charges the shop."`
	ExpectedAt *time.Time `json:"expectedAt" doc:"When it should arrive. Null when the carrier doesn't say."`
}

// Made is a new waybill.
type Made struct {
	Code string // Unlike those of any other company.
	Quote
}

// State is where a parcel is.
type State struct {
	Status     string // One of GHN's words, or Cancelled.
	ExpectedAt *time.Time
	COD        *int64 // What the courier collects now: shops can change it on the company's page. Nil when it doesn't say.
}

// Label is what to print for a parcel: a page on the internet, or a file.
type Label struct {
	URL string `json:"url" doc:"A page to print from. It works for half an hour. Empty when there's a file."`
	PDF []byte `json:"pdf" nullable:"true" doc:"The file, in base64."`
}

// Cancelled is the status of a waybill that nobody will pick up.
const Cancelled = "cancel"

// final are the statuses that nothing comes after.
var final = map[string]bool{"delivered": true, "returned": true, "lost": true, "damage": true, "scrap": true, "compensated": true}

// delivery says what a status means for a parcel here. They are GHN's, since those are words:
// https://developer.ghn.vn/en/docs/master-data/order-status. Empty means that something is wrong with the parcel, and
// staff have to find out what.
func delivery(status string) string {
	switch status {
	case "delivered":
		return "delivered"
	case "return", "return_transporting", "return_sorting", "returning", "return_fail", "returned":
		return "refused"
	case "exception", "lost", "damage", "scrap", "compensated":
		return ""
	}
	return "in_transit"
}

// Service is the shop's side of the companies. Make one with New.
type Service struct {
	pool      *pgxpool.Pool
	shop      *store.Store
	baseURL   string
	secrets   *secret.Box
	companies []Company
	requests  *http.Client
}

// New returns the service. secrets may be nil: then nobody can connect. pretend has addresses to use instead of the
// real ones, by the ID of the company, for trying the shop without an account there.
func New(pool *pgxpool.Pool, shop *store.Store, baseURL string, secrets *secret.Box, pretend map[string]string, companies ...Company) *Service {
	companies = slices.Clone(companies)
	for i, c := range companies {
		if pretend[c.ID] != "" {
			companies[i].Live, companies[i].Test = "", pretend[c.ID]
		}
	}
	return &Service{pool, shop, baseURL, secrets, companies, &http.Client{Timeout: 8 * time.Second}}
}

// company returns the one with an ID, or pgx.ErrNoRows, which clients see as 404.
func (s *Service) company(id string) (Company, error) {
	for _, c := range s.companies {
		if c.ID == id {
			return c, nil
		}
	}
	return Company{}, pgx.ErrNoRows
}

// TrackingURL is where anyone can follow a parcel. Empty if the company has no such page, or isn't there anymore.
func (s *Service) TrackingURL(company, code string) string {
	c, err := s.company(company)
	if err != nil || c.Tracking == "" {
		return ""
	}
	return c.Tracking + url.QueryEscape(code)
}
