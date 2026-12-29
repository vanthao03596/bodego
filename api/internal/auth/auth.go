// Package auth logs users in through an OpenID Connect provider and keeps them
// logged in with a server-side session.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/dbgen"
	"golang.org/x/oauth2"
)

// Config describes the identity provider and this API's own address.
type Config struct {
	Issuer       string
	ClientID     string
	ClientSecret string
	BaseURL      string // Public URL of this API. HTTPS turns on secure cookies.
	// FirstAdminEmail may log in while nobody else ever has, and becomes an admin.
	FirstAdminEmail string
	SessionTTL      time.Duration
}

// Service handles login, logout and session checks.
type Service struct {
	q        *dbgen.Queries
	oauth    oauth2.Config
	verifier *oidc.IDTokenVerifier
	client   *http.Client
	cfg      Config
	secure   bool
}

// New contacts the identity provider to read its settings, so it fails early if
// the issuer is wrong or unreachable.
func New(ctx context.Context, pool *pgxpool.Pool, cfg Config) (*Service, error) {
	client := &http.Client{Timeout: 10 * time.Second}
	provider, err := oidc.NewProvider(oidc.ClientContext(ctx, client), cfg.Issuer)
	if err != nil {
		return nil, fmt.Errorf("identity provider: %w", err)
	}
	return &Service{
		q: dbgen.New(pool),
		oauth: oauth2.Config{
			ClientID:     cfg.ClientID,
			ClientSecret: cfg.ClientSecret,
			Endpoint:     provider.Endpoint(),
			RedirectURL:  cfg.BaseURL + "/auth/callback",
			Scopes:       []string{oidc.ScopeOpenID, "email", "profile"},
		},
		verifier: provider.Verifier(&oidc.Config{ClientID: cfg.ClientID}),
		client:   client,
		cfg:      cfg,
		secure:   strings.HasPrefix(cfg.BaseURL, "https://"),
	}, nil
}

// signIn trades the provider's one-time code for a verified identity, stores
// the user and returns a new session token.
func (s *Service) signIn(ctx context.Context, code string, f flow) (token string, expires time.Time, err error) {
	ctx = oidc.ClientContext(ctx, s.client)
	tokens, err := s.oauth.Exchange(ctx, code, oauth2.VerifierOption(f.Verifier))
	if err != nil {
		return "", time.Time{}, fmt.Errorf("exchange code: %w", err)
	}
	raw, ok := tokens.Extra("id_token").(string)
	if !ok {
		return "", time.Time{}, errors.New("provider returned no id_token")
	}
	id, err := s.verifier.Verify(ctx, raw)
	if err != nil {
		return "", time.Time{}, fmt.Errorf("verify id_token: %w", err)
	}
	if id.Nonce != f.Nonce {
		return "", time.Time{}, errors.New("nonce mismatch")
	}
	var claims struct {
		Email         string `json:"email"`
		EmailVerified bool   `json:"email_verified"`
		// Microsoft Entra has no email_verified. This says that the address is on a domain that its tenant has verified.
		DomainVerified any    `json:"xms_edov"`
		Name           string `json:"name"`
	}
	if err := id.Claims(&claims); err != nil {
		return "", time.Time{}, fmt.Errorf("read claims: %w", err)
	}
	domainVerified := fmt.Sprint(claims.DomainVerified) // a boolean, but some tokens have it as 1 or "1"
	verified := claims.EmailVerified || domainVerified == "true" || domainVerified == "1"
	user, err := s.findUser(ctx, id, claims.Email, verified, claims.Name)
	if err != nil {
		return "", time.Time{}, err
	}
	if user.Status != "active" {
		return "", time.Time{}, fmt.Errorf("%w: account is %s", errNoAccess, user.Status)
	}

	token = rand.Text()
	expires = time.Now().Add(s.cfg.SessionTTL)
	err = s.q.CreateSession(ctx, dbgen.CreateSessionParams{
		TokenHash: hash(token), UserID: user.ID, ExpiresAt: expires,
	})
	if err != nil {
		return "", time.Time{}, fmt.Errorf("save session: %w", err)
	}
	return token, expires, nil
}

// account is the part of a user that decides whether they get in.
type account struct {
	ID     int64
	Status string
}

// findUser returns the account of the person who just proved who they are. An
// identity alone is not enough: an admin must have added their email address.
func (s *Service) findUser(ctx context.Context, id *oidc.IDToken, email string, verified bool, name string) (account, error) {
	known, err := s.q.SignInKnownUser(ctx, dbgen.SignInKnownUserParams{Issuer: id.Issuer, Subject: id.Subject})
	if !errors.Is(err, pgx.ErrNoRows) {
		return account(known), err
	}
	if email == "" || !verified {
		return account{}, fmt.Errorf("%w: the provider did not verify an email address", errNoAccess)
	}
	invited, err := s.q.AcceptInvitation(ctx, dbgen.AcceptInvitationParams{Issuer: id.Issuer, Subject: id.Subject, Email: email})
	if !errors.Is(err, pgx.ErrNoRows) {
		return account(invited), err
	}
	if s.cfg.FirstAdminEmail != "" && strings.EqualFold(email, s.cfg.FirstAdminEmail) {
		if name == "" {
			name = email
		}
		first, err := s.q.CreateFirstAdmin(ctx, dbgen.CreateFirstAdminParams{Email: email, Name: name, Issuer: id.Issuer, Subject: id.Subject})
		if !errors.Is(err, pgx.ErrNoRows) {
			return account(first), err
		}
	}
	return account{}, fmt.Errorf("%w: not on the staff list", errNoAccess)
}

var (
	errNoSession = errors.New("no valid session")
	errNoAccess  = errors.New("no access")
)

func (s *Service) userForToken(ctx context.Context, token string) (Person, error) {
	if token == "" {
		return Person{}, errNoSession
	}
	user, err := s.q.GetSessionUser(ctx, hash(token))
	if errors.Is(err, pgx.ErrNoRows) {
		return Person{}, errNoSession
	}
	return Person(user), err
}

func hash(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}
