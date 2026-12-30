// Package config reads settings from environment variables.
package config

import (
	"cmp"
	"encoding/base64"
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
	Stripe           Stripe
	// Encrypts the keys that admins enter in the panel. Empty: they can't.
	SecretsKey []byte
	GHNURL     string // Empty for the real one, as the next.
	GHTKURL    string
	ApipayURL  string
	Shop       Shop
	Email      Email
	Images     Images
}

// Images says where the files of images are.
type Images struct {
	Store string // database, local or s3.
	Dir   string // For local.
	S3    S3
}

// S3 is a bucket at Amazon, or at a service that works the same.
type S3 struct {
	Endpoint, Region, Bucket, AccessKeyID, SecretAccessKey string
}

// Shop holds the settings of the shop itself.
type Shop struct {
	// Orders to be paid in advance are cancelled when they aren't by then. 0 = never.
	CancelUnpaidAfter time.Duration
	// The sales channel of the shop's website: what is on sale there, at which prices.
	WebChannel string
	// The address of the shop's website, without a slash at the end.
	WebURL string
}

// Stripe is the shop's account there, for the gateway of that name.
type Stripe struct {
	SecretKey     string
	WebhookSecret string // Empty when Stripe doesn't report payments.
	APIURL        string // Empty for the real one.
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

	cfg := Config{
		Addr:             cmp.Or(getenv("ADDR"), ":8080"),
		BaseURL:          strings.TrimRight(required("BASE_URL"), "/"),
		DatabaseURL:      required("DATABASE_URL"),
		OIDCIssuer:       required("OIDC_ISSUER"),
		OIDCClientID:     required("OIDC_CLIENT_ID"),
		OIDCClientSecret: required("OIDC_CLIENT_SECRET"),
		FirstAdminEmail:  getenv("FIRST_ADMIN_EMAIL"),
		WebDir:           getenv("WEB_DIR"),
		PaymentGateway:   getenv("PAYMENT_GATEWAY"),
		Stripe:           Stripe{SecretKey: getenv("STRIPE_SECRET_KEY"), WebhookSecret: getenv("STRIPE_WEBHOOK_SECRET"), APIURL: getenv("STRIPE_API_URL")},
		GHNURL:           getenv("GHN_API_URL"),
		GHTKURL:          getenv("GHTK_API_URL"),
		ApipayURL:        getenv("APIPAY_API_URL"),
		Shop: Shop{
			WebChannel: cmp.Or(getenv("SHOP_WEB_CHANNEL"), "Website"),
			WebURL:     strings.TrimRight(getenv("SHOP_WEB_URL"), "/"),
		},
		Email: Email{Host: getenv("SMTP_HOST"), Username: getenv("SMTP_USERNAME"), Password: getenv("SMTP_PASSWORD")},
		Images: Images{Store: cmp.Or(getenv("IMAGES_STORE"), "database"), Dir: getenv("IMAGES_DIR"), S3: S3{
			Endpoint: strings.TrimRight(getenv("S3_ENDPOINT"), "/"), Region: cmp.Or(getenv("S3_REGION"), "us-east-1"), Bucket: getenv("S3_BUCKET"),
			AccessKeyID: getenv("S3_ACCESS_KEY_ID"), SecretAccessKey: getenv("S3_SECRET_ACCESS_KEY"),
		}},
	}
	if cfg.BaseURL != "" && !isWebAddress(cfg.BaseURL) {
		errs = append(errs, errors.New("BASE_URL must look like https://api.example.com"))
	}
	if cfg.Shop.WebURL != "" && !isWebAddress(cfg.Shop.WebURL) {
		errs = append(errs, errors.New("SHOP_WEB_URL must look like https://shop.example.com"))
	}
	if cfg.PaymentGateway != "" && cfg.Shop.WebURL == "" {
		errs = append(errs, errors.New("SHOP_WEB_URL is required with PAYMENT_GATEWAY: customers get back to the website after paying"))
	}
	if cfg.PaymentGateway == "stripe" {
		errs = append(errs, cfg.Stripe.check()...)
	}
	for name, address := range map[string]string{"GHN_API_URL": cfg.GHNURL, "GHTK_API_URL": cfg.GHTKURL} {
		if address != "" && !isWebAddress(address) {
			errs = append(errs, fmt.Errorf("%s must look like http://localhost:12113", name))
		}
	}
	if cfg.ApipayURL != "" && !isWebAddress(cfg.ApipayURL) {
		errs = append(errs, errors.New("APIPAY_API_URL must look like http://localhost:12112"))
	}
	if cfg.Email.Host != "" {
		errs = append(errs, cfg.loadEmail(getenv)...)
	}
	errs = append(errs, cfg.Images.check()...)
	var err error
	if cfg.SecretsKey, err = base64.StdEncoding.DecodeString(getenv("SECRETS_KEY")); err != nil || len(cfg.SecretsKey)%32 != 0 || len(cfg.SecretsKey) > 32 {
		errs = append(errs, errors.New("SECRETS_KEY must be 32 random bytes in base64: openssl rand -base64 32"))
	}
	if cfg.SessionTTL, err = time.ParseDuration(cmp.Or(getenv("SESSION_TTL"), "168h")); err != nil || cfg.SessionTTL <= 0 {
		errs = append(errs, errors.New("SESSION_TTL must be a positive duration such as 168h"))
	}
	if err := cfg.LogLevel.UnmarshalText([]byte(cmp.Or(getenv("LOG_LEVEL"), "info"))); err != nil {
		errs = append(errs, errors.New("LOG_LEVEL must be debug, info, warn or error"))
	}
	minutes, err := strconv.ParseInt(cmp.Or(getenv("SHOP_CANCEL_UNPAID_MINUTES"), "1440"), 10, 64)
	if err != nil || minutes < 0 || minutes > maxUnpaidMinutes {
		errs = append(errs, fmt.Errorf("SHOP_CANCEL_UNPAID_MINUTES must be a whole number of minutes up to %d, such as 1440 for a day, or 0 for never", maxUnpaidMinutes))
	}
	cfg.Shop.CancelUnpaidAfter = time.Duration(minutes) * time.Minute
	return cfg, errors.Join(errs...)
}

// check wants all that a live shop needs. To try it out, a test key is enough.
func (s Stripe) check() (errs []error) {
	if !strings.HasPrefix(s.SecretKey, "sk_") && !strings.HasPrefix(s.SecretKey, "rk_") {
		errs = append(errs, errors.New("STRIPE_SECRET_KEY must be a secret or restricted key, which starts with sk_ or rk_"))
	}
	switch {
	case s.WebhookSecret == "" && strings.Contains(s.SecretKey, "_live_"):
		errs = append(errs, errors.New("STRIPE_WEBHOOK_SECRET is required with a live key: Stripe reports payments and failed refunds with it"))
	case s.WebhookSecret != "" && !strings.HasPrefix(s.WebhookSecret, "whsec_"):
		errs = append(errs, errors.New("STRIPE_WEBHOOK_SECRET must be a signing secret, which starts with whsec_"))
	}
	if s.APIURL != "" && !isWebAddress(s.APIURL) {
		errs = append(errs, errors.New("STRIPE_API_URL must look like http://localhost:12111"))
	}
	return errs
}

// check also looks at a place that files are only moved out of.
func (i Images) check() (errs []error) {
	switch i.Store {
	case "database":
	case "local":
		if i.Dir == "" {
			errs = append(errs, errors.New("IMAGES_DIR is required with IMAGES_STORE=local"))
		}
	case "s3":
		if i.S3.Bucket == "" {
			errs = append(errs, errors.New("S3_BUCKET is required with IMAGES_STORE=s3"))
		}
	default:
		errs = append(errs, errors.New("IMAGES_STORE must be database, local or s3"))
	}
	if i.S3.Bucket != "" {
		if u, err := url.Parse(i.S3.Endpoint); err != nil || !isWebAddress(i.S3.Endpoint) || u.Path != "" {
			errs = append(errs, errors.New("S3_ENDPOINT must be the address of the service without the bucket, like https://s3.ap-southeast-1.amazonaws.com"))
		}
		if i.S3.AccessKeyID == "" || i.S3.SecretAccessKey == "" {
			errs = append(errs, errors.New("S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are required with S3_BUCKET"))
		}
	}
	return errs
}

func isWebAddress(address string) bool {
	u, err := url.Parse(address)
	return err == nil && u.Host != "" && (u.Scheme == "http" || u.Scheme == "https")
}

// loadEmail reads what is only needed when there is a server for emails.
func (cfg *Config) loadEmail(getenv func(string) string) (errs []error) {
	if cfg.Shop.WebURL == "" {
		errs = append(errs, errors.New("SHOP_WEB_URL is required with SMTP_HOST: emails link to the website"))
	}
	var err error
	if cfg.Email.Port, err = strconv.Atoi(cmp.Or(getenv("SMTP_PORT"), "587")); err != nil || cfg.Email.Port < 1 || cfg.Email.Port > 65535 {
		errs = append(errs, errors.New("SMTP_PORT must be a port such as 587"))
	}
	if from, err := mail.ParseAddress(getenv("EMAIL_FROM")); err != nil || from.Name == "" {
		errs = append(errs, errors.New("EMAIL_FROM must be the shop's name and address, like Shop <orders@example.com>"))
	} else {
		cfg.Email.From = *from
	}
	if text := getenv("EMAIL_REPLY_TO"); text != "" {
		if cfg.Email.ReplyTo, err = mail.ParseAddress(text); err != nil {
			errs = append(errs, errors.New("EMAIL_REPLY_TO must be an email address"))
		}
	}
	return errs
}
