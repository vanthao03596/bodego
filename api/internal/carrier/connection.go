package carrier

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Pickup is where a carrier gets what a location ships.
type Pickup struct {
	LocationID int64  `json:"locationId" minimum:"1"`
	PlaceID    int64  `json:"placeId" minimum:"1" doc:"The carrier's number for the place."`
	Name       string `json:"name" readOnly:"true"`
	Address    string `json:"address" readOnly:"true"`
}

// Defaults are what a new parcel starts with. Staff can change them for each one.
type Defaults struct {
	Inspection string `json:"inspection" enum:"CHOTHUHANG,CHOXEMHANGKHONGTHU,KHONGCHOXEMHANG" doc:"Whether the customer may try the products before paying, only look at them, or neither. The words are GHN's."`
	Length     int64  `json:"length" minimum:"1" maximum:"200" doc:"In centimeters, as the two others. Not every carrier asks for them."`
	Width      int64  `json:"width" minimum:"1" maximum:"200"`
	Height     int64  `json:"height" minimum:"1" maximum:"200"`
}

// Info is a carrier, as the panel needs to know it. Its texts are in the language of the person who asks.
type Info struct {
	About
	FullName         string `json:"fullName"`
	WhatItNeeds      string `json:"whatItNeeds" doc:"What to have at hand for connecting."`
	WhereToFindToken string `json:"whereToFindToken"`
}

// Connection is the shop's account at a carrier.
type Connection struct {
	Carrier   string `json:"carrier" doc:"The ID of the carrier."`
	Name      string `json:"name" db:"-" doc:"What people call the carrier."`
	Available bool   `json:"available" db:"-" doc:"Whether the server can keep the token. It needs SECRETS_KEY for that."`
	ReportTo  string `json:"reportTo" db:"-" doc:"The address to give the carrier, so that it reports changes right away. Otherwise the server asks every half hour. Empty for one that doesn't report."`
	Connected bool   `json:"connected"`
	Token     string `json:"token" doc:"The end of it, to recognize it by."`
	ShopCode  string `json:"shopCode" doc:"What the carrier calls the shop. Most don't ask for it."`
	Test      bool   `json:"test" doc:"It's an account of the carrier's staging, where nobody picks parcels up."`
	Defaults
	Pickups   []Pickup   `json:"pickups" nullable:"false"`
	Problem   string     `json:"problem" enum:",token,failed" doc:"Why the last check didn't work: the carrier doesn't take the token anymore, or something else, which can pass."`
	CheckedAt *time.Time `json:"checkedAt" doc:"When a check last worked."`
}

func (s *Service) read(ctx context.Context, db rest.DB, c Company) (Connection, error) {
	out, err := rest.Row[Connection](ctx, db, `SELECT carrier, true AS connected, token_hint AS token, shop_code, test, inspection, length, width, height, problem, checked_at,
		(SELECT coalesce(json_agg(json_build_object('locationId', location_id, 'placeId', place_id, 'name', name, 'address', address) ORDER BY location_id), '[]')
		 FROM carrier_pickup p WHERE p.carrier = c.carrier) AS pickups
		FROM carrier_connection c WHERE carrier = $1`, c.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		out, err = Connection{Carrier: c.ID, Pickups: []Pickup{}, Defaults: Defaults{c.Inspections[0], 20, 20, 10}}, nil
	}
	out.Name, out.Available = c.Name, s.secrets != nil
	if c.Reported != nil {
		out.ReportTo = s.baseURL + c.reportPath()
	}
	return out, err
}

// errNotConnected is for work that needs an account when there is none, or its token can't be read anymore.
var errNotConnected = errors.New("the carrier isn't connected")

func (s *Service) open(c Company, test bool, token, shopCode string) Account {
	in := Login{c.Live, token, shopCode, s.requests}
	if test {
		in.URL = c.Test
	}
	return c.Open(in)
}

// connected returns the shop's account.
func (s *Service) connected(ctx context.Context, c Company) (a Account, test bool, err error) {
	token, code, test, err := s.login(ctx, c)
	if err != nil {
		return nil, false, err
	}
	return s.open(c, test, token, code), test, nil
}

func (s *Service) login(ctx context.Context, c Company) (token, shopCode string, test bool, err error) {
	var sealed []byte
	err = s.pool.QueryRow(ctx, `SELECT token, shop_code, test FROM carrier_connection WHERE carrier = $1`, c.ID).Scan(&sealed, &shopCode, &test)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && s.secrets == nil {
		return "", "", false, errNotConnected
	}
	if err != nil {
		return "", "", false, err
	}
	opened, err := s.secrets.Open(sealed, c.ID)
	if err != nil { // SECRETS_KEY has changed.
		return "", "", false, errNotConnected
	}
	return string(opened), shopCode, test, nil
}

// entered is an account that an admin wants to connect.
type entered struct {
	Account
	Token  string
	Test   bool
	Places []Place
}

// enter finds out whether a token is of a live account or of staging: people copy it from either place.
func (s *Service) enter(ctx context.Context, c Company, in Token) (out entered, err error) {
	if s.secrets == nil {
		return out, rest.Conflict(msg.SecretsKeyIsMissing())
	}
	if c.NeedsShopCode && in.ShopCode == "" {
		return out, rest.Invalid("shopCode", msg.EnterShopCode(c.Name))
	}
	tries := []bool{false, true}
	if out.Token = strings.TrimSpace(in.Token); out.Token == "" {
		if out.Token, _, out.Test, err = s.login(ctx, c); err == nil {
			tries = []bool{out.Test}
		}
	}
	if err == nil {
		for _, out.Test = range tries {
			if out.Test && c.Test == "" || !out.Test && c.Live == "" {
				continue
			}
			out.Account = s.open(c, out.Test, out.Token, in.ShopCode)
			if out.Places, err = out.Account.Places(ctx); !errors.Is(err, ErrWrongToken) {
				break
			}
		}
	}
	switch {
	case (errors.Is(err, errNotConnected) || errors.Is(err, ErrWrongToken)) && c.NeedsShopCode:
		return out, rest.Invalid("token", msg.CarrierLoginIsWrong(c.Name))
	case errors.Is(err, errNotConnected), errors.Is(err, ErrWrongToken):
		return out, rest.Invalid("token", msg.CarrierTokenIsWrong(c.Name))
	case err != nil:
		return out, explain(ctx, c, err)
	}
	return out, nil
}

// explain says why a carrier didn't do something.
func explain(ctx context.Context, c Company, err error) error {
	var r *Refused
	switch {
	case errors.Is(err, errNotConnected):
		return rest.Conflict(msg.CarrierIsNotConnected(c.Name))
	case errors.Is(err, ErrWrongToken):
		return rest.Conflict(msg.CarrierTokenStoppedWorking(c.Name))
	case errors.Is(err, ErrNoDelivery):
		return rest.Conflict(msg.CarrierDoesntDeliverThere(c.Name))
	case errors.As(err, &r) && r.Reason != "":
		return rest.Conflict(msg.CarrierRefused(c.Name, r.Reason))
	}
	slog.ErrorContext(ctx, "carrier", "carrier", c.ID, "err", err)
	return rest.Conflict(msg.CarrierDidntAnswer(c.Name))
}

// Places are where a carrier picks up parcels of an account.
type Places struct {
	Test  bool    `json:"test"`
	Items []Place `json:"items" nullable:"false"`
}

// Token is what an admin copies from the carrier.
type Token struct {
	Token    string `json:"token" maxLength:"200" doc:"Empty: the one that is connected."`
	ShopCode string `json:"shopCode" maxLength:"100" required:"false" doc:"For carriers with needsShopCode."`
}

// NewConnection connects an account, or changes how it's used.
type NewConnection struct {
	Token
	Defaults
	Pickups []Pickup `json:"pickups" minItems:"1" maxItems:"100" nullable:"false" doc:"A location without one can't ship with the carrier."`
}

const (
	only    = 1 // Each carrier has one connection.
	subject = "carriers"
)

func (s *Service) reader(c Company) func(context.Context, rest.DB, int64) (Connection, error) {
	return func(ctx context.Context, db rest.DB, _ int64) (Connection, error) { return s.read(ctx, db, c) }
}

func (s *Service) connect(ctx context.Context, c Company, in NewConnection) (*rest.Output[Connection], error) {
	in.ShopCode = strings.TrimSpace(in.ShopCode)
	account, err := s.enter(ctx, c, in.Token)
	if err != nil {
		return nil, err
	}
	phones := make([]string, len(in.Pickups))
	for i, p := range in.Pickups {
		at := slices.IndexFunc(account.Places, func(place Place) bool { return place.ID == p.PlaceID })
		if at < 0 || slices.ContainsFunc(in.Pickups[:i], func(other Pickup) bool { return other.LocationID == p.LocationID }) {
			return nil, rest.Invalid("pickups", msg.ChoosePickups(c.Name))
		}
		in.Pickups[i].Name, in.Pickups[i].Address, phones[i] = account.Places[at].Name, account.Places[at].Address, account.Places[at].Phone
	}
	var wards []Ward
	if c.Wards != nil {
		if wards, err = c.Wards(ctx, account.Account, in.Pickups[0].PlaceID); err != nil {
			return nil, explain(ctx, c, err)
		}
	}
	before, err := s.read(ctx, s.pool, c)
	if err != nil {
		return nil, err
	}
	id := int64(0)
	if before.Connected {
		id = only
	}
	return activity.Save(ctx, s.pool, subject, id, func(tx pgx.Tx) (int64, error) {
		if c.Wards != nil {
			if before.Test != account.Test { // The numbers of the other system can mean other wards.
				if _, err := tx.Exec(ctx, `DELETE FROM carrier_ward WHERE carrier = $1`, c.ID); err != nil {
					return 0, err
				}
			}
			if err := saveWards(ctx, tx, c, wards); err != nil {
				return 0, err
			}
		}
		if _, err := tx.Exec(ctx, `INSERT INTO carrier_connection (carrier, token, token_hint, shop_code, test, inspection, length, width, height, checked_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
			ON CONFLICT (carrier) DO UPDATE SET token = EXCLUDED.token, token_hint = EXCLUDED.token_hint, shop_code = EXCLUDED.shop_code, test = EXCLUDED.test, inspection = EXCLUDED.inspection,
				length = EXCLUDED.length, width = EXCLUDED.width, height = EXCLUDED.height, checked_at = now(), problem = ''`,
			c.ID, s.secrets.Seal([]byte(account.Token), c.ID), hint(account.Token), in.ShopCode, account.Test, in.Inspection, in.Length, in.Width, in.Height); err != nil {
			return 0, err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM carrier_pickup WHERE carrier = $1`, c.ID); err != nil {
			return 0, err
		}
		for i, p := range in.Pickups {
			if err := rest.Changed(tx.Exec(ctx, `INSERT INTO carrier_pickup (carrier, location_id, place_id, name, address, phone) SELECT $2, id, $3, $4, $5, $6 FROM location WHERE id = $1`,
				p.LocationID, c.ID, p.PlaceID, p.Name, p.Address, phones[i])); err != nil {
				return 0, err
			}
		}
		return only, nil
	}, s.reader(c))
}

// hint is enough of a token to recognize it by, and of no use to anyone else.
func hint(token string) string { return "••••" + token[max(0, len(token)-4):] }

// check finds out whether the connection works, and takes over the carrier's list of wards as it is now.
func (s *Service) check(ctx context.Context, c Company) (problem string, err error) {
	account, _, err := s.connected(ctx, c)
	if errors.Is(err, errNotConnected) {
		return s.checked(ctx, c, err)
	}
	if err != nil {
		return "", err
	}
	places, err := account.Places(ctx)
	if err == nil && len(places) > 0 && c.Wards != nil {
		var wards []Ward
		if wards, err = c.Wards(ctx, account, places[0].ID); err == nil {
			err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error { return saveWards(ctx, tx, c, wards) })
		}
	}
	return s.checked(ctx, c, err)
}

// checked keeps how a check went, for the settings page.
func (s *Service) checked(ctx context.Context, c Company, err error) (problem string, _ error) {
	switch {
	case errors.Is(err, errNotConnected), errors.Is(err, ErrWrongToken):
		problem = "token"
	case err != nil:
		problem = "failed"
	}
	tag, failed := s.pool.Exec(ctx, `UPDATE carrier_connection SET problem = $2, checked_at = CASE WHEN $2 = '' THEN now() ELSE checked_at END WHERE carrier = $1`, c.ID, problem)
	if problem != "" && tag.RowsAffected() > 0 { // Most shops never connect a carrier.
		slog.WarnContext(ctx, "connection to a carrier", "carrier", c.ID, "problem", problem, "err", err)
	}
	return problem, failed
}

type (
	which struct {
		Carrier string `path:"carrier" maxLength:"40"`
	}
	companies struct {
		Items []Info `json:"items" nullable:"false"`
	}
	connections struct {
		Items []Connection `json:"items" nullable:"false"`
	}
)

func (s *Service) registerConnections(api huma.API) {
	rest.Handle(api, http.MethodGet, "/v1/carriers/companies", "List the companies that can deliver parcels", func(ctx context.Context, _ *struct{}) (*rest.Output[companies], error) {
		out, language := companies{}, text.Of(ctx)
		for _, c := range s.companies {
			out.Items = append(out.Items, Info{c.About, c.FullName.In(language), c.WhatItNeeds.In(language), c.WhereToFindToken.In(language)})
		}
		return rest.Reply(out, nil)
	}, auth.Everyone)
	rest.Handle(api, http.MethodGet, "/v1/carriers", "List the shop's account at each of these companies, connected or not", func(ctx context.Context, _ *struct{}) (*rest.Output[connections], error) {
		out := connections{}
		for _, c := range s.companies {
			one, err := s.read(ctx, s.pool, c)
			if err != nil {
				return nil, err
			}
			out.Items = append(out.Items, one)
		}
		return rest.Reply(out, nil)
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPost, "/v1/carriers/{carrier}/places", "List where a carrier can pick parcels up", func(ctx context.Context, in *struct {
		Carrier string `path:"carrier" maxLength:"40"`
		Body    Token
	}) (*rest.Output[Places], error) {
		c, err := s.company(in.Carrier)
		if err != nil {
			return nil, err
		}
		in.Body.ShopCode = strings.TrimSpace(in.Body.ShopCode)
		found, err := s.enter(ctx, c, in.Body)
		return rest.Reply(Places{found.Test, append([]Place{}, found.Places...)}, err)
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPut, "/v1/carriers/{carrier}", "Connect the shop's account at a carrier", func(ctx context.Context, in *struct {
		Carrier string `path:"carrier" maxLength:"40"`
		Body    NewConnection
	}) (*rest.Output[Connection], error) {
		c, err := s.company(in.Carrier)
		if err != nil {
			return nil, err
		}
		return s.connect(ctx, c, in.Body)
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPost, "/v1/carriers/{carrier}/check", "Check whether the connection to a carrier works", func(ctx context.Context, in *which) (*rest.Output[Connection], error) {
		c, err := s.company(in.Carrier)
		if err != nil {
			return nil, err
		}
		if _, err := s.check(ctx, c); err != nil {
			return nil, err
		}
		return rest.Reply(s.read(ctx, s.pool, c))
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/carriers/{carrier}", "Disconnect the shop's account at a carrier", func(ctx context.Context, in *which) (*struct{}, error) {
		c, err := s.company(in.Carrier)
		if err != nil {
			return nil, err
		}
		return activity.Delete(ctx, s.pool, subject, only, func(tx pgx.Tx) error {
			return rest.Changed(tx.Exec(ctx, `DELETE FROM carrier_connection WHERE carrier = $1`, c.ID))
		}, s.reader(c))
	}, auth.Needs(auth.SettingsEdit))
}
