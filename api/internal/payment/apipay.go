package payment

import (
	"bytes"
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
)

// apipay reports the money that arrives on the shop's bank account, and lists it. It never holds any. See
// https://docs.apipay.vn.
type apipay struct {
	url    string
	keys   apipayKeys
	client *http.Client
}

type apipayKeys struct {
	AccessKey     string
	SecretKey     string
	WebhookSecret string // Signs the reports. Empty if there are none.
}

// isTest is whether the keys are of the sandbox, where the money isn't real.
func (k apipayKeys) isTest() bool { return strings.HasPrefix(k.AccessKey, "ak_test_") }

func newApipay(address string, keys apipayKeys) *apipay {
	if address == "" {
		address = "https://app.apipay.vn"
	}
	return &apipay{address, keys, &http.Client{Timeout: 8 * time.Second}}
}

const apipayPage = 100 // The most transfers that it lists at once.

// vietnam is how ApiPay counts days, wherever the shop is.
var vietnam = time.FixedZone("Vietnam", 7*60*60)

// money is a transfer that arrived.
type money struct {
	Reference     string
	BankReference string
	Amount        int64
	Content       string
	SentAt        time.Time
}

// apipayMoney is what a report and the list have in common.
type apipayMoney struct {
	Amount          json.Number `json:"amount"` // Written as a text.
	Content         *string     `json:"content"`
	ReferenceCode   *string     `json:"referenceCode"`
	TransactionDate time.Time   `json:"transactionDate"`
}

func (m apipayMoney) read(id string) (money, error) {
	amount, err := m.Amount.Int64()
	if err != nil || amount <= 0 || id == "" {
		return money{}, fmt.Errorf("apipay: transaction %q of %q", id, m.Amount)
	}
	return money{id, plain(m.ReferenceCode), amount, plain(m.Content), m.TransactionDate}, nil
}

// plain is without the zero bytes that Postgres refuses.
func plain(text *string) string {
	if text == nil {
		return ""
	}
	return strings.ReplaceAll(*text, "\x00", "")
}

// signed is whether a report is ApiPay's.
func (k apipayKeys) signed(body []byte, signature string) bool {
	mac := hmac.New(sha256.New, []byte(k.WebhookSecret))
	_, _ = mac.Write(body)
	got, err := hex.DecodeString(signature)
	return err == nil && k.WebhookSecret != "" && hmac.Equal(got, mac.Sum(nil))
}

// received reads a report. It's nil when the report isn't about money for this account.
func (k apipayKeys) received(body []byte, bankID string) (*money, error) {
	var event struct {
		Event   string `json:"event"`
		Sandbox bool   `json:"sandbox"`
		Data    struct {
			TransactionID string `json:"transactionId"`
			BankID        string `json:"bankAccountPublicId"`
			apipayMoney
		} `json:"data"`
	}
	if err := json.Unmarshal(body, &event); err != nil {
		return nil, err
	}
	// The dashboard can send tests to a live shop. No money moves in those.
	if event.Event != "transaction.in" || event.Sandbox != k.isTest() || event.Data.BankID != bankID {
		return nil, nil
	}
	m, err := event.Data.read(event.Data.TransactionID)
	return &m, err
}

// arrived lists the money that ApiPay noticed on an account from a time on.
func (a *apipay) arrived(ctx context.Context, bankID string, from time.Time) (all []money, err error) {
	for page := 1; ; page++ {
		var answer struct {
			Data struct {
				Data []struct {
					ID        string    `json:"id"`
					Status    string    `json:"status"`
					CreatedAt time.Time `json:"createdAt"`
					apipayMoney
				} `json:"data"`
			} `json:"data"`
		}
		if err := a.call(ctx, http.MethodGet, "/v1/client/metrics/transactions?"+url.Values{
			"type": {"IN"}, "bankPublicId": {bankID},
			"period": {"custom"}, "dateFrom": {from.In(vietnam).Format(time.DateOnly)}, "dateTo": {time.Now().In(vietnam).Format(time.DateOnly)},
			// The oldest first, so that one that arrives meanwhile doesn't move another to a page that was read already.
			"sortBy": {"createdAt"}, "sortOrder": {"asc"}, "limit": {strconv.Itoa(apipayPage)}, "page": {strconv.Itoa(page)},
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
		if len(answer.Data.Data) < apipayPage {
			return all, nil
		}
	}
}

// apipayAccount is a bank account that the shop has connected at ApiPay.
type apipayAccount struct {
	ID      string  `json:"publicId"`
	Bank    string  `json:"bankShortName"`
	Number  string  `json:"accountNumber"`
	Virtual *string `json:"vaNumber"` // Some banks only report money that was sent to this number.
	Holder  string  `json:"accountName"`
	Status  string  `json:"status"` // ACTIVE, INACTIVE or PENDING
}

// payTo is the number that customers have to send their money to.
func (a apipayAccount) payTo() string {
	if a.Virtual != nil && *a.Virtual != "" {
		return *a.Virtual
	}
	return a.Number
}

func (a *apipay) accounts(ctx context.Context) ([]apipayAccount, error) {
	var answer struct {
		Data struct {
			Message []apipayAccount `json:"message"`
		} `json:"data"`
	}
	err := a.call(ctx, http.MethodGet, "/v1/client/banks?limit=50", nil, &answer)
	return answer.Data.Message, err
}

// The ways in which a connection doesn't work.
var (
	errLostKeys  = errors.New("the keys were encrypted with another SECRETS_KEY")
	errNoAccount = errors.New("apipay: the bank account isn't there anymore")
	errInactive  = errors.New("apipay: the bank account isn't active")
	errNoSecret  = errors.New("apipay: the webhook has no secret")
)

// account finds one that works.
func (a *apipay) account(ctx context.Context, id string) (found apipayAccount, err error) {
	var answer struct {
		Data struct {
			Message *apipayAccount `json:"message"`
		} `json:"data"`
	}
	if err := a.call(ctx, http.MethodGet, "/v1/client/banks/"+url.PathEscape(id), nil, &answer); err != nil {
		return found, err
	}
	if answer.Data.Message == nil {
		return found, errNoAccount
	}
	if answer.Data.Message.Status != "ACTIVE" {
		err = errInactive
	}
	return *answer.Data.Message, err
}

// startReports makes ApiPay tell address about money that arrives on the account.
func (a *apipay) startReports(ctx context.Context, bankID, address string) (id, secret string, err error) {
	var answer struct {
		Data struct {
			ID     string `json:"id"`
			Secret string `json:"secret"`
		} `json:"data"`
	}
	err = a.call(ctx, http.MethodPost, "/v1/client/webhooks", map[string]any{
		"webhookUrl": address, "bankPublicIds": []string{bankID}, "events": []string{"transaction.in"},
	}, &answer)
	if err == nil && (answer.Data.ID == "" || answer.Data.Secret == "") {
		err = errNoSecret
	}
	if err != nil {
		return "", "", err
	}
	return answer.Data.ID, answer.Data.Secret, nil
}

func (a *apipay) stopReports(ctx context.Context, id string) error {
	return a.call(ctx, http.MethodDelete, "/v1/client/webhooks/"+url.PathEscape(id), nil, nil)
}

// apipayError is why ApiPay didn't do something.
type apipayError struct {
	Status  int    `json:"-"`
	Code    string `json:"error"` // Such as PLAN_EXPIRED.
	Message string `json:"message"`
}

func (e *apipayError) Error() string {
	return fmt.Sprintf("apipay: %d %s %s", e.Status, e.Code, e.Message)
}

func (a *apipay) call(ctx context.Context, method, path string, body, answer any) error {
	var sent bytes.Buffer
	if body != nil {
		if err := json.NewEncoder(&sent).Encode(body); err != nil {
			return err
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, a.url+path, &sent)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+base64.StdEncoding.EncodeToString([]byte(a.keys.AccessKey+":"+a.keys.SecretKey)))
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := a.client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	got, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return err
	}
	if res.StatusCode/100 != 2 {
		failure := apipayError{}
		_ = json.Unmarshal(got, &failure) // A proxy on the way may answer something else.
		failure.Status = res.StatusCode
		return &failure
	}
	if answer == nil {
		return nil
	}
	return json.Unmarshal(got, answer)
}
