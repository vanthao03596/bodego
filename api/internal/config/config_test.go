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
		cfg.Shop.TaxRateBps != 1000 || !cfg.Shop.TaxIncluded {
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
