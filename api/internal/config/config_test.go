package config

import (
	"maps"
	"strings"
	"testing"
	"time"
)

func env(kv map[string]string) func(string) string { return func(k string) string { return kv[k] } }

func valid() map[string]string {
	return map[string]string{
		"BASE_URL":           "https://api.example.com/",
		"DATABASE_URL":       "postgres://localhost/app",
		"OIDC_ISSUER":        "https://id.example.com",
		"OIDC_CLIENT_ID":     "id",
		"OIDC_CLIENT_SECRET": "secret",
	}
}

func TestLoadDefaults(t *testing.T) {
	cfg, err := Load(env(valid()))
	if err != nil {
		t.Fatal(err)
	}
	if cfg.Addr != ":8080" || cfg.SessionTTL != 168*time.Hour || cfg.BaseURL != "https://api.example.com" ||
		cfg.Shop.CancelUnpaidAfter != 24*time.Hour {
		t.Errorf("unexpected defaults: %+v", cfg)
	}
}

func TestLoadReportsEveryProblem(t *testing.T) {
	kv := valid()
	delete(kv, "DATABASE_URL")
	kv["BASE_URL"] = "api.example.com"
	kv["SESSION_TTL"] = "a week"
	kv["LOG_LEVEL"] = "loud"
	_, err := Load(env(kv))
	if err == nil {
		t.Fatal("want an error")
	}
	for _, want := range []string{"DATABASE_URL", "BASE_URL", "SESSION_TTL", "LOG_LEVEL"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error does not mention %s: %v", want, err)
		}
	}
}

func TestCancelUnpaidMinutes(t *testing.T) {
	for value, want := range map[string]time.Duration{"0": 0, "1440": 24 * time.Hour, "-1": -1, "24h": -1, "99999999999999": -1} {
		kv := valid()
		kv["SHOP_CANCEL_UNPAID_MINUTES"] = value
		cfg, err := Load(env(kv))
		if want < 0 {
			if err == nil || !strings.Contains(err.Error(), "SHOP_CANCEL_UNPAID_MINUTES") {
				t.Errorf("%q: want an error, got %v", value, err)
			}
			continue
		}
		if err != nil || cfg.Shop.CancelUnpaidAfter != want {
			t.Errorf("%q: %v, %v", value, cfg.Shop.CancelUnpaidAfter, err)
		}
	}
}

func TestEmailSettings(t *testing.T) {
	with := func(change map[string]string) (Config, error) {
		kv := valid()
		for key, value := range map[string]string{"SMTP_HOST": "smtp.example.com", "EMAIL_FROM": "Tiệm Áo <don@example.com>", "SHOP_WEB_URL": "https://shop.example.com/"} {
			kv[key] = value
		}
		for key, value := range change {
			kv[key] = value
		}
		return Load(env(kv))
	}
	cfg, err := with(map[string]string{"EMAIL_REPLY_TO": "hoi@example.com"})
	if err != nil || cfg.Email.Port != 587 || cfg.Email.From.Name != "Tiệm Áo" || cfg.Email.ReplyTo.Address != "hoi@example.com" || cfg.Shop.WebURL != "https://shop.example.com" {
		t.Errorf("%+v, %v", cfg, err)
	}
	for name, value := range map[string]string{
		"EMAIL_FROM": "don@example.com", "SHOP_WEB_URL": "", "SMTP_PORT": "smtp", "EMAIL_REPLY_TO": "hoi",
	} {
		if _, err := with(map[string]string{name: value}); err == nil || !strings.Contains(err.Error(), name) {
			t.Errorf("%s=%q: %v", name, value, err)
		}
	}
	// A shop without a mail server has none of this to fill in.
	if cfg, err := with(map[string]string{"SMTP_HOST": "", "EMAIL_FROM": "", "SHOP_WEB_URL": ""}); err != nil || cfg.Email.Host != "" {
		t.Errorf("without: %+v, %v", cfg.Email, err)
	}
}

func TestPaymentSettings(t *testing.T) {
	const web = "https://shop.example.com"
	for name, c := range map[string]struct {
		change map[string]string
		want   string // What the error says, or empty if there is none.
	}{
		"off":                         {map[string]string{}, ""},
		"without a website":           {map[string]string{"PAYMENT_GATEWAY": "fake"}, "SHOP_WEB_URL"},
		"to try it out":               {map[string]string{"PAYMENT_GATEWAY": "stripe", "SHOP_WEB_URL": web, "STRIPE_SECRET_KEY": "sk_test_1"}, ""},
		"without a key":               {map[string]string{"PAYMENT_GATEWAY": "stripe", "SHOP_WEB_URL": web}, "STRIPE_SECRET_KEY"},
		"the public key":              {map[string]string{"PAYMENT_GATEWAY": "stripe", "SHOP_WEB_URL": web, "STRIPE_SECRET_KEY": "pk_test_1"}, "STRIPE_SECRET_KEY"},
		"live without reports":        {map[string]string{"PAYMENT_GATEWAY": "stripe", "SHOP_WEB_URL": web, "STRIPE_SECRET_KEY": "rk_live_1"}, "STRIPE_WEBHOOK_SECRET"},
		"something else as secret":    {map[string]string{"PAYMENT_GATEWAY": "stripe", "SHOP_WEB_URL": web, "STRIPE_SECRET_KEY": "sk_live_1", "STRIPE_WEBHOOK_SECRET": "we_1"}, "STRIPE_WEBHOOK_SECRET"},
		"to keep keys":                {map[string]string{"SECRETS_KEY": strings.Repeat("A", 43) + "="}, ""},
		"a short key to keep them":    {map[string]string{"SECRETS_KEY": "c2hvcnQ="}, "SECRETS_KEY"},
		"a key that isn't base64":     {map[string]string{"SECRETS_KEY": "my secret"}, "SECRETS_KEY"},
		"a carrier to try it with":    {map[string]string{"CARRIER_API_URLS": `{"ghn": "http://localhost:12113"}`}, ""},
		"a carrier without a name":    {map[string]string{"CARRIER_API_URLS": "http://localhost:12113"}, "CARRIER_API_URLS"},
		"a carrier without http":      {map[string]string{"CARRIER_API_URLS": `{"ghn": "localhost"}`}, "CARRIER_API_URLS"},
		"a watcher to try it with":    {map[string]string{"WATCHER_API_URLS": `{"apipay": "http://localhost:12112"}`}, ""},
		"a watcher without http":      {map[string]string{"WATCHER_API_URLS": `{"apipay": "localhost"}`}, "WATCHER_API_URLS"},
		"live with all that's needed": {map[string]string{"PAYMENT_GATEWAY": "stripe", "SHOP_WEB_URL": web, "STRIPE_SECRET_KEY": "sk_live_1", "STRIPE_WEBHOOK_SECRET": "whsec_1"}, ""},
	} {
		kv := valid()
		for key, value := range c.change {
			kv[key] = value
		}
		_, err := Load(env(kv))
		if c.want == "" && err != nil || c.want != "" && (err == nil || !strings.Contains(err.Error(), c.want)) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestImages(t *testing.T) {
	s3 := map[string]string{"IMAGES_STORE": "s3", "S3_ENDPOINT": "https://s3.ap-southeast-1.amazonaws.com/", "S3_BUCKET": "shop", "S3_ACCESS_KEY_ID": "id", "S3_SECRET_ACCESS_KEY": "key"}
	for name, c := range map[string]struct {
		set   map[string]string // After those of s3, if it has any.
		wrong string
	}{
		"s3":                    {map[string]string{"S3_REGION": "ap-southeast-1"}, ""},
		"only moved out of":     {map[string]string{"IMAGES_STORE": "local", "IMAGES_DIR": "/data"}, ""},
		"no folder":             {map[string]string{"IMAGES_STORE": "local"}, "IMAGES_DIR"},
		"no bucket":             {map[string]string{"S3_BUCKET": ""}, "S3_BUCKET"},
		"no key":                {map[string]string{"S3_SECRET_ACCESS_KEY": ""}, "S3_SECRET_ACCESS_KEY"},
		"bucket in the address": {map[string]string{"S3_ENDPOINT": "https://s3.example.com/shop"}, "S3_ENDPOINT"},
		"no address":            {map[string]string{"S3_ENDPOINT": "s3.example.com"}, "S3_ENDPOINT"},
		"unknown":               {map[string]string{"IMAGES_STORE": "ftp"}, "IMAGES_STORE"},
	} {
		kv := valid()
		maps.Copy(kv, s3)
		maps.Copy(kv, c.set)
		if _, err := Load(env(kv)); (err == nil) != (c.wrong == "") || err != nil && !strings.Contains(err.Error(), c.wrong) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if cfg, err := Load(env(valid())); err != nil || cfg.Images.Store != "database" {
		t.Errorf("without settings: %+v, %v", cfg.Images, err)
	}
}
