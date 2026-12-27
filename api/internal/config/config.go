// Package config reads settings from environment variables.
package config

import (
	"errors"
	"fmt"
	"log/slog"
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
}

// Shop holds the settings of the shop itself.
type Shop struct {
	Currency   string // ISO 4217 code. Amounts are in its smallest unit.
	Timezone   string // Decides when a day starts in reports.
	TaxRateBps int64  // 1000 = 10%. 0 = no VAT on orders.
	// Whether prices include the tax, or it's added on top of them.
	TaxIncluded bool
	// Orders to be paid in advance are cancelled when they aren't by then. 0 = never.
	CancelUnpaidAfter time.Duration
	// The sales channel of the shop's website: what is on sale there, at which prices.
	WebChannel string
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
			Currency: optional("SHOP_CURRENCY", "VND"),
			Timezone: optional("SHOP_TIMEZONE", "Asia/Ho_Chi_Minh"),

			WebChannel: optional("SHOP_WEB_CHANNEL", "Website"),
		},
	}
	if u, err := url.Parse(cfg.BaseURL); cfg.BaseURL != "" &&
		(err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https")) {
		errs = append(errs, errors.New("BASE_URL must look like https://api.example.com"))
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
	if _, err := time.LoadLocation(cfg.Shop.Timezone); err != nil {
		errs = append(errs, errors.New("SHOP_TIMEZONE must be a name such as Asia/Ho_Chi_Minh"))
	}
	if cfg.Shop.TaxIncluded, err = strconv.ParseBool(optional("SHOP_TAX_INCLUDED", "true")); err != nil {
		errs = append(errs, errors.New("SHOP_TAX_INCLUDED must be true or false"))
	}
	if cfg.Shop.TaxRateBps, err = strconv.ParseInt(optional("SHOP_TAX_RATE_BPS", "1000"), 10, 64); err != nil || cfg.Shop.TaxRateBps < 0 || cfg.Shop.TaxRateBps > 10_000 {
		errs = append(errs, errors.New("SHOP_TAX_RATE_BPS must be between 0 and 10000 (1000 = 10%)"))
	}
	minutes, err := strconv.ParseInt(optional("SHOP_CANCEL_UNPAID_MINUTES", "1440"), 10, 64)
	if err != nil || minutes < 0 || minutes > maxUnpaidMinutes {
		errs = append(errs, fmt.Errorf("SHOP_CANCEL_UNPAID_MINUTES must be a whole number of minutes up to %d, such as 1440 for a day, or 0 for never", maxUnpaidMinutes))
	}
	cfg.Shop.CancelUnpaidAfter = time.Duration(minutes) * time.Minute
	return cfg, errors.Join(errs...)
}
