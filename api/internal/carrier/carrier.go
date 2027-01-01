// Package carrier has companies pick up the shop's parcels and deliver them. It makes waybills, finds the ward that a
// company means by an address, and follows what becomes of a parcel. Admins connect the shop's accounts in the panel.
// The packages ghn and ghtk talk to one company each.
package carrier

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/secret"
	"github.com/vanthao03596/bodego/api/internal/store"
)

// Company is one that delivers parcels.
type Company struct {
	ID   string // In addresses and in the database, such as ghn.
	Name string // What people say, such as GHN.

	// The addresses of its API. An account of Test is another one, whose parcels nobody picks up. An empty address
	// isn't tried.
	Live, Test string

	Open func(Login) Account

	// NeedsShopCode is for a company that wants to hear whose token it is.
	NeedsShopCode bool

	// Wards reads the company's list of wards, if it only delivers to addresses that are written as in there.
	Wards func(ctx context.Context, a Account, place int64) ([]Ward, error)

	// Reported finds out which waybill a report of the company is about.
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
	Code string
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

// New returns the service. secrets may be nil: then nobody can connect.
func New(pool *pgxpool.Pool, shop *store.Store, baseURL string, secrets *secret.Box, companies ...Company) *Service {
	return &Service{pool, shop, baseURL, secrets, companies, &http.Client{Timeout: 8 * time.Second}}
}

// company returns the one with an ID. The API's addresses only take those that exist.
func (s *Service) company(id string) Company {
	for _, c := range s.companies {
		if c.ID == id {
			return c
		}
	}
	return Company{}
}
