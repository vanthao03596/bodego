// Package ghn has Giao Hàng Nhanh (GHN) pick up parcels and deliver them: it makes waybills, finds the ward that GHN
// means by an address, and follows what becomes of a parcel. Admins connect the shop's account in the panel.
package ghn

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
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/secret"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Service is the shop's side of GHN. Make one with New.
type Service struct {
	pool     *pgxpool.Pool
	shop     *store.Store
	baseURL  string
	secrets  *secret.Box
	live     string
	test     string
	requests *http.Client
}

// New returns the service. secrets may be nil: then nobody can connect. apiURL is empty for the real GHN; any other
// address takes the place of its staging.
func New(pool *pgxpool.Pool, shop *store.Store, baseURL string, secrets *secret.Box, apiURL string) *Service {
	s := &Service{pool, shop, baseURL, secrets, liveURL, testURL, &http.Client{Timeout: 8 * time.Second}}
	if apiURL != "" {
		s.live, s.test = "", apiURL
	}
	return s
}

func (s *Service) client(test bool, token string) *client {
	if test {
		return &client{s.test, token, s.requests}
	}
	return &client{s.live, token, s.requests}
}

// Pickup is where GHN gets what a location ships.
type Pickup struct {
	LocationID int64  `json:"locationId" minimum:"1"`
	ShopID     int64  `json:"shopId" minimum:"1" doc:"What GHN calls the place."`
	Name       string `json:"name" readOnly:"true"`
	Address    string `json:"address" readOnly:"true"`
}

// Defaults are what a new parcel starts with. Staff can change them for each one.
type Defaults struct {
	Inspection string `json:"inspection" enum:"CHOTHUHANG,CHOXEMHANGKHONGTHU,KHONGCHOXEMHANG" doc:"Whether the customer may try the products before paying, only look at them, or neither."`
	Length     int64  `json:"length" minimum:"1" maximum:"200" doc:"In centimeters, as the two others."`
	Width      int64  `json:"width" minimum:"1" maximum:"200"`
	Height     int64  `json:"height" minimum:"1" maximum:"200"`
}

// Connection is the shop's account at GHN.
type Connection struct {
	Available bool   `json:"available" db:"-" doc:"Whether the server can keep the token. It needs SECRETS_KEY for that."`
	ReportTo  string `json:"reportTo" db:"-" doc:"The address to give GHN, so that it reports changes right away. Otherwise the server asks every half hour."`
	Connected bool   `json:"connected"`
	Token     string `json:"token" doc:"The end of it, to recognize it by."`
	Test      bool   `json:"test" doc:"It's an account of GHN's staging, where nobody picks parcels up."`
	Defaults
	Pickups   []Pickup   `json:"pickups" nullable:"false"`
	Problem   string     `json:"problem" enum:",token,failed" doc:"Why the last check didn't work: GHN doesn't take the token anymore, or something else, which can pass."`
	CheckedAt *time.Time `json:"checkedAt" doc:"When a check last worked."`
}

const only = 1 // The only row of ghn_connection.

func (s *Service) read(ctx context.Context, db rest.DB, _ int64) (Connection, error) {
	c, err := rest.Row[Connection](ctx, db, `SELECT true AS connected, token_hint AS token, test, inspection, length, width, height, problem, checked_at,
		(SELECT coalesce(json_agg(json_build_object('locationId', location_id, 'shopId', shop_id, 'name', name, 'address', address) ORDER BY location_id), '[]') FROM ghn_pickup) AS pickups
		FROM ghn_connection`)
	if errors.Is(err, pgx.ErrNoRows) {
		c, err = Connection{Pickups: []Pickup{}, Defaults: Defaults{"CHOXEMHANGKHONGTHU", 20, 20, 10}}, nil
	}
	c.Available, c.ReportTo = s.secrets != nil, s.baseURL+reportPath
	return c, err
}

// sealedFor is the purpose that the token is encrypted for.
const sealedFor = "ghn"

// errNotConnected is for work that needs an account when there is none, or its token can't be read anymore.
var errNotConnected = errors.New("ghn: not connected")

// connected returns the client of the shop's account.
func (s *Service) connected(ctx context.Context) (c *client, test bool, err error) {
	var sealed []byte
	err = s.pool.QueryRow(ctx, `SELECT token, test FROM ghn_connection`).Scan(&sealed, &test)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && s.secrets == nil {
		return nil, false, errNotConnected
	}
	if err != nil {
		return nil, false, err
	}
	token, err := s.secrets.Open(sealed, sealedFor)
	if err != nil { // SECRETS_KEY has changed.
		return nil, false, errNotConnected
	}
	return s.client(test, string(token)), test, nil
}

// enter finds out whether a token is of a live account or of staging: people copy it from either place.
func (s *Service) enter(ctx context.Context, token string) (c *client, test bool, shops []shop, err error) {
	if s.secrets == nil {
		return nil, false, nil, rest.Conflict(msg.SecretsKeyIsMissing())
	}
	if token = strings.TrimSpace(token); token == "" {
		if c, test, err = s.connected(ctx); err == nil {
			shops, err = c.shops(ctx)
		}
	} else {
		for _, test = range []bool{false, true} {
			if c = s.client(test, token); c.url == "" {
				continue
			}
			if shops, err = c.shops(ctx); !wrongToken(err) {
				break
			}
		}
	}
	switch {
	case errors.Is(err, errNotConnected), wrongToken(err):
		return nil, false, nil, rest.Invalid("token", msg.GhnTokenIsWrong())
	case err != nil:
		return nil, false, nil, explain(ctx, err)
	}
	return c, test, shops, nil
}

// explain says why GHN didn't do something.
func explain(ctx context.Context, err error) error {
	var r *refused
	switch {
	case errors.Is(err, errNotConnected):
		return rest.Conflict(msg.GhnIsNotConnected())
	case wrongToken(err):
		return rest.Conflict(msg.GhnTokenStoppedWorking())
	case errors.As(err, &r) && r.Reason != "":
		return rest.Conflict(msg.GhnRefused(r.Reason))
	}
	slog.ErrorContext(ctx, "GHN", "err", err)
	return rest.Conflict(msg.GhnDidntAnswer())
}

// Shops are the places where GHN picks up parcels of an account.
type Shops struct {
	Test  bool   `json:"test"`
	Items []Shop `json:"items" nullable:"false"`
}

// Shop is one of them.
type Shop struct {
	ID      int64  `json:"id"`
	Name    string `json:"name"`
	Phone   string `json:"phone"`
	Address string `json:"address"`
}

// Token is what an admin copies from GHN.
type Token struct {
	Token string `json:"token" maxLength:"200" doc:"Empty: the one that is connected."`
}

// NewConnection connects an account, or changes how it's used.
type NewConnection struct {
	Token
	Defaults
	Pickups []Pickup `json:"pickups" minItems:"1" maxItems:"100" nullable:"false" doc:"A location without one can't ship with GHN."`
}

func (s *Service) connect(ctx context.Context, in NewConnection) (*rest.Output[Connection], error) {
	c, test, shops, err := s.enter(ctx, in.Token.Token)
	if err != nil {
		return nil, err
	}
	for i, p := range in.Pickups {
		at := slices.IndexFunc(shops, func(s shop) bool { return s.ID == p.ShopID })
		if at < 0 || slices.ContainsFunc(in.Pickups[:i], func(other Pickup) bool { return other.LocationID == p.LocationID }) {
			return nil, rest.Invalid("pickups", msg.ChooseGhnPickups())
		}
		in.Pickups[i].Name, in.Pickups[i].Address = shops[at].Name, shops[at].Address
	}
	wards, err := c.loadWards(ctx, in.Pickups[0].ShopID)
	if err != nil {
		return nil, explain(ctx, err)
	}
	before, err := s.read(ctx, s.pool, only)
	if err != nil {
		return nil, err
	}
	id := int64(0)
	if before.Connected {
		id = only
	}
	return activity.Save(ctx, s.pool, "ghn-settings", id, func(tx pgx.Tx) (int64, error) {
		if before.Test != test { // The numbers of the other system can mean other wards.
			if _, err := tx.Exec(ctx, `DELETE FROM ghn_ward`); err != nil {
				return 0, err
			}
		}
		if err := saveWards(ctx, tx, wards); err != nil {
			return 0, err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO ghn_connection (token, token_hint, test, inspection, length, width, height, checked_at) VALUES ($1, $2, $3, $4, $5, $6, $7, now())
			ON CONFLICT (id) DO UPDATE SET token = EXCLUDED.token, token_hint = EXCLUDED.token_hint, test = EXCLUDED.test, inspection = EXCLUDED.inspection,
				length = EXCLUDED.length, width = EXCLUDED.width, height = EXCLUDED.height, checked_at = now(), problem = ''`,
			s.secrets.Seal([]byte(c.token), sealedFor), hint(c.token), test, in.Inspection, in.Length, in.Width, in.Height); err != nil {
			return 0, err
		}
		if _, err := tx.Exec(ctx, `DELETE FROM ghn_pickup`); err != nil {
			return 0, err
		}
		for _, p := range in.Pickups {
			if err := rest.Changed(tx.Exec(ctx, `INSERT INTO ghn_pickup (location_id, shop_id, name, address) SELECT id, $2, $3, $4 FROM location WHERE id = $1`, p.LocationID, p.ShopID, p.Name, p.Address)); err != nil {
				return 0, err
			}
		}
		return only, nil
	}, s.read)
}

// hint is enough of a token to recognize it by, and of no use to anyone else.
func hint(token string) string { return "••••" + token[max(0, len(token)-4):] }

// check finds out whether the connection works, and takes over GHN's list of wards as it is now.
func (s *Service) check(ctx context.Context) (problem string, err error) {
	c, _, err := s.connected(ctx)
	if errors.Is(err, errNotConnected) {
		return s.checked(ctx, err)
	}
	if err != nil {
		return "", err
	}
	shops, err := c.shops(ctx)
	if err == nil && len(shops) > 0 {
		var wards []Ward
		if wards, err = c.loadWards(ctx, shops[0].ID); err == nil {
			err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error { return saveWards(ctx, tx, wards) })
		}
	}
	return s.checked(ctx, err)
}

// checked keeps how a check went, for the settings page.
func (s *Service) checked(ctx context.Context, err error) (problem string, _ error) {
	switch {
	case errors.Is(err, errNotConnected), wrongToken(err):
		problem = "token"
	case err != nil:
		problem = "failed"
	}
	tag, failed := s.pool.Exec(ctx, `UPDATE ghn_connection SET problem = $1, checked_at = CASE WHEN $1 = '' THEN now() ELSE checked_at END`, problem)
	if problem != "" && tag.RowsAffected() > 0 { // Most shops never connect GHN.
		slog.WarnContext(ctx, "connection to GHN", "problem", problem, "err", err)
	}
	return problem, failed
}

func (s *Service) registerConnection(api huma.API) {
	rest.Handle(api, http.MethodGet, "/v1/ghn-settings", "Get the shop's account at GHN", func(ctx context.Context, _ *struct{}) (*rest.Output[Connection], error) {
		return rest.Reply(s.read(ctx, s.pool, only))
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPost, "/v1/ghn-settings/shops", "List where GHN can pick parcels up", func(ctx context.Context, in *rest.Input[Token]) (*rest.Output[Shops], error) {
		_, test, shops, err := s.enter(ctx, in.Body.Token)
		out := Shops{Test: test, Items: []Shop{}}
		for _, s := range shops {
			out.Items = append(out.Items, Shop{s.ID, s.Name, s.Phone, s.Address})
		}
		return rest.Reply(out, err)
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPut, "/v1/ghn-settings", "Connect the shop's account at GHN", func(ctx context.Context, in *rest.Input[NewConnection]) (*rest.Output[Connection], error) {
		return s.connect(ctx, in.Body)
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodPost, "/v1/ghn-settings/check", "Check whether the connection to GHN works", func(ctx context.Context, _ *struct{}) (*rest.Output[Connection], error) {
		if _, err := s.check(ctx); err != nil {
			return nil, err
		}
		return rest.Reply(s.read(ctx, s.pool, only))
	}, auth.Needs(auth.SettingsEdit))
	rest.Handle(api, http.MethodDelete, "/v1/ghn-settings", "Disconnect the shop's account at GHN", func(ctx context.Context, _ *struct{}) (*struct{}, error) {
		return activity.Delete(ctx, s.pool, "ghn-settings", only, func(tx pgx.Tx) error {
			_, err := tx.Exec(ctx, `DELETE FROM ghn_pickup`)
			if err == nil {
				err = rest.Changed(tx.Exec(ctx, `DELETE FROM ghn_connection`))
			}
			return err
		}, s.read)
	}, auth.Needs(auth.SettingsEdit))
}
