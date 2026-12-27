package config

import (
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
		cfg.Shop.TaxRateBps != 1000 || !cfg.Shop.TaxIncluded || cfg.Shop.CancelUnpaidAfter != 24*time.Hour {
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
	for value, want := range map[string]time.Duration{"0": 0, "30": 30 * time.Minute, "1440": 24 * time.Hour, "-1": -1, "24h": -1, "1.5": -1, "99999999999999": -1} {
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
