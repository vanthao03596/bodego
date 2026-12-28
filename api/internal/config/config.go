// Package config reads settings from environment variables.
package config

import (
	"errors"
	"fmt"
	"log/slog"
	"net/mail"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Config holds every setting the API needs. See .env.example for documentation.
type Config struct {
	Addr             string
	BaseURL          string
	DatabaseURL      string
	OIDCIssuer       string
	OIDCClientID     string
	OIDCClientSecret string
	SessionTTL       time.Duration
	LogLevel         slog.Level
	FirstAdminEmail  string
	WebDir           string
	PaymentGateway   string // Empty turns online payments off.
	Shop             Shop
	Email            Email
}

// Shop holds the settings of the shop itself.
type Shop struct {
	Currency string // ISO 4217 code. Amounts are in its smallest unit.
	// Orders to be paid in advance are cancelled when they aren't by then. 0 = never.
	CancelUnpaidAfter time.Duration
	// The sales channel of the shop's website: what is on sale there, at which prices.
	WebChannel string
	// The address of the shop's website, without a slash at the end.
	WebURL string
}

// Email is the server that sends emails to customers.
type Email struct {
	Host     string // Empty turns emails off.
	Port     int
	Username string // Empty when the server asks for none.
	Password string
	From     mail.Address  // Its name is the shop's.
	ReplyTo  *mail.Address // Nil when nobody reads the answers.
}

// maxUnpaidMinutes is a year. More is a typing mistake.
const maxUnpaidMinutes = 365 * 24 * 60

// Load reads the settings through getenv (usually os.Getenv) and reports every
// problem at once.
func Load(getenv func(string) string) (Config, error) {
	var errs []error
	required := func(key string) string {
		v := getenv(key)
		if v == "" {
			errs = append(errs, fmt.Errorf("%s is required", key))
		}
		return v
	}
	optional := func(key, fallback string) string {
		if v := getenv(key); v != "" {
			return v
		}
		return fallback
	}

	cfg := Config{
		Addr:             optional("ADDR", ":8080"),
		BaseURL:          strings.TrimRight(required("BASE_URL"), "/"),
		DatabaseURL:      required("DATABASE_URL"),
		OIDCIssuer:       required("OIDC_ISSUER"),
		OIDCClientID:     required("OIDC_CLIENT_ID"),
		OIDCClientSecret: required("OIDC_CLIENT_SECRET"),
		FirstAdminEmail:  optional("FIRST_ADMIN_EMAIL", ""),
		WebDir:           optional("WEB_DIR", ""),
		PaymentGateway:   optional("PAYMENT_GATEWAY", ""),
		Shop: Shop{
			Currency:   optional("SHOP_CURRENCY", "VND"),
			WebChannel: optional("SHOP_WEB_CHANNEL", "Website"),
			WebURL:     strings.TrimRight(optional("SHOP_WEB_URL", ""), "/"),
		},
		Email: Email{Host: optional("SMTP_HOST", ""), Username: optional("SMTP_USERNAME", ""), Password: optional("SMTP_PASSWORD", "")},
	}
	if cfg.BaseURL != "" && !isWebAddress(cfg.BaseURL) {
		errs = append(errs, errors.New("BASE_URL must look like https://api.example.com"))
	}
	if cfg.Shop.WebURL != "" && !isWebAddress(cfg.Shop.WebURL) {
		errs = append(errs, errors.New("SHOP_WEB_URL must look like https://shop.example.com"))
	}
	if cfg.Email.Host != "" {
		errs = append(errs, cfg.loadEmail(optional)...)
	}
	var err error
	if cfg.SessionTTL, err = time.ParseDuration(optional("SESSION_TTL", "168h")); err != nil || cfg.SessionTTL <= 0 {
		errs = append(errs, errors.New("SESSION_TTL must be a positive duration such as 168h"))
	}
	if err := cfg.LogLevel.UnmarshalText([]byte(optional("LOG_LEVEL", "info"))); err != nil {
		errs = append(errs, errors.New("LOG_LEVEL must be debug, info, warn or error"))
	}
	if len(cfg.Shop.Currency) != 3 {
		errs = append(errs, errors.New("SHOP_CURRENCY must be a three-letter code such as VND"))
	}
	minutes, err := strconv.ParseInt(optional("SHOP_CANCEL_UNPAID_MINUTES", "1440"), 10, 64)
	if err != nil || minutes < 0 || minutes > maxUnpaidMinutes {
		errs = append(errs, fmt.Errorf("SHOP_CANCEL_UNPAID_MINUTES must be a whole number of minutes up to %d, such as 1440 for a day, or 0 for never", maxUnpaidMinutes))
	}
	cfg.Shop.CancelUnpaidAfter = time.Duration(minutes) * time.Minute
	return cfg, errors.Join(errs...)
}

func isWebAddress(address string) bool {
	u, err := url.Parse(address)
	return err == nil && u.Host != "" && (u.Scheme == "http" || u.Scheme == "https")
}

// loadEmail reads what is only needed when there is a server for emails.
func (cfg *Config) loadEmail(optional func(key, fallback string) string) (errs []error) {
	if cfg.Shop.WebURL == "" {
		errs = append(errs, errors.New("SHOP_WEB_URL is required with SMTP_HOST: emails link to the website"))
	}
	var err error
	if cfg.Email.Port, err = strconv.Atoi(optional("SMTP_PORT", "587")); err != nil || cfg.Email.Port < 1 || cfg.Email.Port > 65535 {
		errs = append(errs, errors.New("SMTP_PORT must be a port such as 587"))
	}
	if from, err := mail.ParseAddress(optional("EMAIL_FROM", "")); err != nil || from.Name == "" {
		errs = append(errs, errors.New("EMAIL_FROM must be the shop's name and address, like Shop <orders@example.com>"))
	} else {
		cfg.Email.From = *from
	}
	if text := optional("EMAIL_REPLY_TO", ""); text != "" {
		if cfg.Email.ReplyTo, err = mail.ParseAddress(text); err != nil {
			errs = append(errs, errors.New("EMAIL_REPLY_TO must be an email address"))
		}
	}
	return errs
}
