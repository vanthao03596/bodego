package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/vanthao03596/bodego/api/internal/apipay/apipaytest"
	"github.com/vanthao03596/bodego/api/internal/payment"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// ledger is a watcher that only these tests know. As with pigeons, they all run with it.
var ledger = payment.Watcher{
	ID: "ledger", Name: "Ledger", Website: "https://ledger.test",
	WhatItNeeds: msg.ApipayWhatItNeeds(), WhereToFindKeys: msg.ApipayWhereToFindKeys(),
	URL:  "https://ledger.test",
	Open: func(in payment.Login) payment.Watch { return book{in} },
}

func init() { watchers = append(watchers, ledger) }

// book is the shop's account there. One transfer is in it, and says what the access key is.
type book struct{ payment.Login }

var page = payment.BankAccount{ID: "page-1", Bank: "ACB", Number: "555", Holder: "LEDGER", Active: true}

func (book) Accounts(context.Context) ([]payment.BankAccount, error) {
	return []payment.BankAccount{page}, nil
}

func (book) Account(context.Context, string) (payment.BankAccount, error) { return page, nil }

func (b book) Arrived(context.Context, string, time.Time) ([]payment.Money, error) {
	return []payment.Money{{Reference: "ledger-1", Amount: 140_000, Content: b.AccessKey, SentAt: time.Now()}}, nil
}

func (book) StartReports(context.Context, string, string) (id, secret string, err error) {
	return "hook", "sesame", nil
}

func (book) StopReports(context.Context, string) error { return nil }

func (b book) Reported(header http.Header, body []byte, _ string) (*payment.Money, error) {
	if header.Get("Ledger-Secret") != b.WebhookSecret {
		return nil, payment.ErrNotSigned
	}
	m := &payment.Money{}
	return m, json.Unmarshal(body, m)
}

func TestAnotherWatcher(t *testing.T) {
	bank := apipaytest.New(t)
	app := newTestApp(t, withApipay(bank))
	b, p, _ := openShopIn(t, app)
	b.says(200, "GET", connectionPath+"/watchers", "", `{"id":"apipay","name":"ApiPay","website":"https://my.apipay.vn","whatItNeeds":"Bạn cần một tài khoản ApiPay`)
	b.says(200, "GET", connectionPath+"/watchers", "", `"id":"ledger","name":"Ledger"`)
	first, code := owing(t, b, p)
	second, secondCode := owing(t, b, p)

	connectApipay(t, b, apipaytest.Key, apipaytest.Bank)
	connect := func(watcher, key string) string {
		return fmt.Sprintf(`{"watcher":%q,"accessKey":%q,"secretKey":%q,"bankId":"page-1","bankBin":"970416","bankName":"ACB"}`, watcher, key, key)
	}
	b.says(422, "PUT", connectionPath, connect("ledger", ""), "Ledger không nhận khóa này") // The keys there are ApiPay's.
	b.want(404, "PUT", connectionPath, connect("abacus", "x"))
	b.want(404, "POST", connectionPath+"/accounts", `{"watcher":"abacus","accessKey":"x","secretKey":"x"}`)
	b.says(200, "POST", connectionPath+"/accounts", `{"watcher":"ledger","accessKey":"x","secretKey":"x"}`, `{"id":"page-1","bank":"ACB","account":"555","holder":"LEDGER","active":true}`)

	// It takes the place of ApiPay, and the shop forgets that one.
	b.says(200, "PUT", connectionPath, connect("ledger", secondCode), `"watcher":"ledger","name":"Ledger","reportTo":"`+app.url+`/payments/ledger","connected":true`)
	b.says(200, "GET", "/v1/payment-settings", "", `"bankAccount":"555"`)
	b.says(200, "GET", "/v1/activity?subject=bank-connection", "", `"title":"Ledger"`)
	visitor := app.browser(t)
	visitor.want(404, "POST", "/payments/apipay", "{}")
	if hooks := bank.Webhooks(); len(hooks) != 0 {
		t.Errorf("ApiPay still reports: %v", hooks)
	}

	report := fmt.Sprintf(`{"Reference":"ledger-2","Amount":140000,"Content":"%s \u0000","SentAt":"2027-01-01T00:00:00Z"}`, code)
	visitor.want(400, "POST", "/payments/ledger", report, "Ledger-Secret", "guess")
	for range 2 {
		visitor.want(200, "POST", "/payments/ledger", report, "Ledger-Secret", "sesame")
	}
	if first = b.order(first.ID); first.Paid != 140_000 {
		t.Errorf("reported: %+v", first)
	}
	b.says(200, "POST", connectionPath+"/check", "", `"problem":""`)
	if second = b.order(second.ID); second.Paid != 140_000 {
		t.Errorf("asked for: %+v", second)
	}

	// The server doesn't have it anymore: as if it was never connected.
	app.exec(t, `UPDATE bank_connection SET watcher = 'abacus'`)
	b.says(200, "GET", connectionPath, "", `"watcher":"","name":"","reportTo":"","connected":false`)
	b.says(200, "POST", connectionPath+"/check", "", `"connected":false`)
	visitor.want(404, "POST", "/payments/ledger", report, "Ledger-Secret", "sesame")
	if c := connectApipay(t, b, apipaytest.Key, apipaytest.Bank); !c.Automatic || c.Watcher != "apipay" {
		t.Errorf("connected again: %+v", c)
	}
}
