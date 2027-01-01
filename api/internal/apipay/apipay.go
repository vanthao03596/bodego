// Package apipay watches the shop's bank account through ApiPay, which reports the money that arrives there and lists it.
// See https://docs.apipay.vn.
package apipay

import (
	"bytes"
	"cmp"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/vanthao03596/bodego/api/internal/payment"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Watcher is ApiPay as the shop uses it.
func Watcher() payment.Watcher {
	return payment.Watcher{
		ID: "apipay", Name: "ApiPay", Website: "https://my.apipay.vn",
		WhatItNeeds: msg.ApipayWhatItNeeds(), WhereToFindKeys: msg.ApipayWhereToFindKeys(),
		URL: "https://app.apipay.vn", TestKey: testKey,
		Open: func(in payment.Login) payment.Watch { return &client{in} },
	}
}

// client talks to ApiPay with the keys of one shop.
type client struct{ payment.Login }

// testKey is how the access keys of the sandbox start.
const testKey = "ak_test_"

const pageSize = 100 // The most transfers that it lists at once.

// vietnam is how ApiPay counts days, wherever the shop is.
var vietnam = time.FixedZone("Vietnam", 7*60*60)

// transfer is what a report and the list have in common.
type transfer struct {
	Amount          json.Number `json:"amount"` // Written as a text.
	Content         *string     `json:"content"`
	ReferenceCode   *string     `json:"referenceCode"`
	TransactionDate time.Time   `json:"transactionDate"`
}

func (t transfer) read(id string) (payment.Money, error) {
	amount, err := t.Amount.Int64()
	if err != nil || amount <= 0 || id == "" {
		return payment.Money{}, fmt.Errorf("apipay: transaction %q of %q", id, t.Amount)
	}
	return payment.Money{Reference: id, BankReference: orEmpty(t.ReferenceCode), Amount: amount, Content: orEmpty(t.Content), SentAt: t.TransactionDate}, nil
}

func orEmpty(text *string) string {
	if text == nil {
		return ""
	}
	return *text
}

// signed is whether a report is ApiPay's.
func (c *client) signed(body []byte, signature string) bool {
	mac := hmac.New(sha256.New, []byte(c.WebhookSecret))
	_, _ = mac.Write(body)
	got, err := hex.DecodeString(signature)
	return err == nil && c.WebhookSecret != "" && hmac.Equal(got, mac.Sum(nil))
}

func (c *client) Reported(header http.Header, body []byte, account string) (*payment.Money, error) {
	if !c.signed(body, header.Get("ApiPay-Signature")) {
		return nil, payment.ErrNotSigned
	}
	var event struct {
		Event   string `json:"event"`
		Sandbox bool   `json:"sandbox"`
		Data    struct {
			TransactionID string `json:"transactionId"`
			BankID        string `json:"bankAccountPublicId"`
			transfer
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &event); err != nil {
		return nil, err
	}
	// The dashboard can send tests to a live shop. No money moves in those.
	if event.Event != "transaction.in" || event.Sandbox != strings.HasPrefix(c.AccessKey, testKey) || event.Data.BankID != account {
		return nil, nil
	}
	m, err := event.Data.read(event.Data.TransactionID)
	return &m, err
}

func (c *client) Arrived(ctx context.Context, account string, from time.Time) (all []payment.Money, err error) {
	for page := 1; ; page++ {
		var answer struct {
			Data struct {
				Data []struct {
					ID        string    `json:"id"`
					Status    string    `json:"status"`
					CreatedAt time.Time `json:"createdAt"`
					transfer
				} `json:"data"`
			} `json:"data"`
		}
		if err := c.call(ctx, http.MethodGet, "/v1/client/metrics/transactions?"+url.Values{
			"type": {"IN"}, "bankPublicId": {account},
			"period": {"custom"}, "dateFrom": {from.In(vietnam).Format(time.DateOnly)}, "dateTo": {time.Now().In(vietnam).Format(time.DateOnly)},
			// The oldest first, so that one that arrives meanwhile doesn't move another to a page that was read already.
			"sortBy": {"createdAt"}, "sortOrder": {"asc"}, "limit": {strconv.Itoa(pageSize)}, "page": {strconv.Itoa(page)},
			"withTotal": {"false"}, // Otherwise the list can be an older one.
		}.Encode(), nil, &answer); err != nil {
			return nil, err
		}
		for _, one := range answer.Data.Data {
			if one.Status != "SUCCESS" || one.CreatedAt.Before(from) {
				continue
			}
			m, err := one.read(one.ID)
			if err != nil {
				return nil, err
			}
			all = append(all, m)
		}
		if len(answer.Data.Data) < pageSize {
			return all, nil
		}
	}
}

// bankAccount is one that the shop has linked at ApiPay.
type bankAccount struct {
	ID      string  `json:"publicId"`
	Bank    string  `json:"bankShortName"`
	Number  string  `json:"accountNumber"`
	Virtual *string `json:"vaNumber"` // Some banks only report money that was sent to this number.
	Holder  string  `json:"accountName"`
	Status  string  `json:"status"` // ACTIVE, INACTIVE or PENDING
}

func (b bankAccount) read() payment.BankAccount {
	return payment.BankAccount{ID: b.ID, Bank: b.Bank, Number: cmp.Or(orEmpty(b.Virtual), b.Number), Holder: b.Holder, Active: b.Status == "ACTIVE"}
}

func (c *client) Accounts(ctx context.Context) (all []payment.BankAccount, err error) {
	var answer struct {
		Data struct {
			Message []bankAccount `json:"message"`
		} `json:"data"`
	}
	err = c.call(ctx, http.MethodGet, "/v1/client/banks?limit=50", nil, &answer)
	for _, one := range answer.Data.Message {
		all = append(all, one.read())
	}
	return all, err
}

func (c *client) Account(ctx context.Context, id string) (found payment.BankAccount, err error) {
	var answer struct {
		Data struct {
			Message *bankAccount `json:"message"`
		} `json:"data"`
	}
	if err := c.call(ctx, http.MethodGet, "/v1/client/banks/"+url.PathEscape(id), nil, &answer); err != nil {
		return found, err
	}
	if answer.Data.Message == nil {
		return found, payment.ErrNoAccount
	}
	if found = answer.Data.Message.read(); !found.Active {
		err = payment.ErrAccountOff
	}
	return found, err
}

func (c *client) StartReports(ctx context.Context, account, address string) (id, secret string, err error) {
	var answer struct {
		Data struct {
			ID     string `json:"id"`
			Secret string `json:"secret"`
		} `json:"data"`
	}
	err = c.call(ctx, http.MethodPost, "/v1/client/webhooks", map[string]any{
		"webhookUrl": address, "bankPublicIds": []string{account}, "events": []string{"transaction.in"},
	}, &answer)
	if err == nil && (answer.Data.ID == "" || answer.Data.Secret == "") {
		err = errors.New("apipay: the webhook has no secret")
	}
	if err != nil {
		return "", "", err
	}
	return answer.Data.ID, answer.Data.Secret, nil
}

func (c *client) StopReports(ctx context.Context, id string) error {
	return c.call(ctx, http.MethodDelete, "/v1/client/webhooks/"+url.PathEscape(id), nil, nil)
}

func (c *client) call(ctx context.Context, method, path string, body, answer any) error {
	var sent bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&sent).Encode(body); err != nil {
			return err
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, c.URL+path, &sent)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+base64.StdEncoding.EncodeToString([]byte(c.AccessKey+":"+c.SecretKey)))
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := c.Requests.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	got, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return err
	}
	if res.StatusCode/100 != 2 {
		var problem struct {
			Code    string `json:"error"` // Such as PLAN_EXPIRED.
			Message string `json:"message"`
		}
		_ = json.Unmarshal(got, &problem) // A proxy on the way may answer something else.
		err := fmt.Errorf("apipay: %d %s %s", res.StatusCode, problem.Code, problem.Message)
		switch res.StatusCode {
		case http.StatusUnauthorized:
			return errors.Join(payment.ErrWrongKeys, err)
		case http.StatusForbidden:
			return errors.Join(payment.ErrNoPlan, err)
		}
		return err
	}
	if answer == nil {
		return nil
	}
	return json.Unmarshal(got, answer)
}
