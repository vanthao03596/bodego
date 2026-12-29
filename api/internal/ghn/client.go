package ghn

import (
	"bytes"
	"cmp"
	"context"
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

// The addresses of GHN's API: https://developer.ghn.vn/en/docs/getting-started/overview. An account of staging is
// another one, with a token of its own, and nobody comes to pick up its parcels.
const (
	liveURL = "https://online-gateway.ghn.vn"
	testURL = "https://dev-online-gateway.ghn.vn"
)

// client talks to GHN with one token.
type client struct {
	url   string
	token string
	http  *http.Client
}

// refused is what GHN answers when it won't do something.
type refused struct {
	Status int
	Code   string // Such as PHONE_INVALID. Often empty.
	Reason string // In words, mostly Vietnamese.
}

func (r *refused) Error() string {
	return fmt.Sprintf("GHN refused (%d %s): %s", r.Status, r.Code, r.Reason)
}

// wrongToken says whether the answer was that GHN doesn't know the token.
func wrongToken(err error) bool {
	var r *refused
	return errors.As(err, &r) && r.Status == http.StatusUnauthorized
}

// maxAnswer is far more than any answer has.
const maxAnswer = 8 << 20

// call sends body as JSON, or a GET without one, and reads the data of the answer. shop is the pickup location that
// it's about, 0 for none.
func (c *client) call(ctx context.Context, path string, shop int64, body, data any) error {
	method, payload := http.MethodGet, []byte(nil)
	if body != nil {
		var err error
		if payload, err = json.Marshal(body); err != nil {
			return err
		}
		method = http.MethodPost
	}
	req, err := http.NewRequestWithContext(ctx, method, c.url+"/shiip/public-api/"+path, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Token", c.token)
	if shop != 0 {
		req.Header.Set("ShopId", strconv.FormatInt(shop, 10))
	}
	res, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxAnswer))
	if err != nil {
		return err
	}
	var answer struct {
		Code        int             `json:"code"`
		Message     string          `json:"message"`
		CodeMessage string          `json:"code_message"`
		Display     string          `json:"code_message_value"`
		Data        json.RawMessage `json:"data"`
	}
	if err := json.Unmarshal(raw, &answer); err != nil || res.StatusCode >= http.StatusInternalServerError {
		return fmt.Errorf("GHN answered %s to %s", res.Status, path)
	}
	if res.StatusCode != http.StatusOK || answer.Code != http.StatusOK {
		status := res.StatusCode
		if status == http.StatusOK {
			status = answer.Code
		}
		return &refused{status, answer.CodeMessage, cmp.Or(answer.Display, answer.Message)}
	}
	if data == nil {
		return nil
	}
	return json.Unmarshal(answer.Data, data)
}

// shop is a place where GHN picks parcels up.
type shop struct {
	ID      int64  `json:"_id"`
	Name    string `json:"name"`
	Phone   string `json:"phone"`
	Address string `json:"address"`
	Status  int    `json:"status"`
}

func (c *client) shops(ctx context.Context) ([]shop, error) {
	var list struct {
		Shops []shop `json:"shops"`
	}
	if err := c.call(ctx, "v2/shop/all?offset=0&limit=200", 0, nil, &list); err != nil {
		return nil, err
	}
	open := []shop{}
	for _, s := range list.Shops {
		if s.Status == inUse {
			open = append(open, s)
		}
	}
	return open, nil
}

// unit is a province or a ward in GHN's list.
type unit struct {
	ID     int64  `json:"_id"`
	Name   string `json:"name"`
	Status int    `json:"status"`
}

func (c *client) provinces(ctx context.Context, shop int64) (list []unit, err error) {
	return list, c.call(ctx, "v3/master-data/province/all", shop, nil, &list)
}

// wards of a province. The largest has 168, so they fit in one answer.
func (c *client) wards(ctx context.Context, shop, province int64) (list []unit, err error) {
	if err := c.call(ctx, "v3/master-data/ward/all-by-province-id?limit=200&province_id="+strconv.FormatInt(province, 10), shop, nil, &list); err != nil {
		return nil, err
	}
	if len(list) == 0 { // How it says that it doesn't know the province.
		return nil, fmt.Errorf("GHN has no wards for its province %d", province)
	}
	return list, nil
}

// orderRequest makes a waybill. See https://developer.ghn.vn/en/docs/order/create. The sender is the pickup location.
type orderRequest struct {
	ToName         string        `json:"to_name"`
	ToPhone        string        `json:"to_phone"`
	ToAddress      string        `json:"to_address"`
	ToWardName     string        `json:"to_ward_name"`
	ToProvinceName string        `json:"to_province_name"`
	IsNewToAddress bool          `json:"is_new_to_address"` // Without a district, as addresses are since July 2025.
	ClientCode     string        `json:"client_order_code,omitempty"`
	Content        string        `json:"content"`
	Items          []requestItem `json:"items,omitempty"`
	Weight         int64         `json:"weight"`
	Length         int64         `json:"length"`
	Width          int64         `json:"width"`
	Height         int64         `json:"height"`
	ServiceType    int           `json:"service_type_id"`
	PaymentType    int           `json:"payment_type_id"`
	Inspection     string        `json:"required_note"`
	Note           string        `json:"note,omitempty"`
	COD            int64         `json:"cod_amount"`
	Insurance      int64         `json:"insurance_value"`
}

type requestItem struct {
	Name     string `json:"name"`
	Quantity int64  `json:"quantity"`
	Weight   int64  `json:"weight"`
	Length   int64  `json:"length"`
	Width    int64  `json:"width"`
	Height   int64  `json:"height"`
}

const (
	light   = 2 // Service for parcels below heavyFrom.
	heavy   = 5 // From there on. It wants the size of each item.
	shopPay = 1 // The shop pays GHN. What the customer pays for shipping is part of the order.

	heavyFrom = 20_000 // Grams.
)

type orderAnswer struct {
	Code     string `json:"order_code"`
	Fee      amount `json:"total_fee"`
	Expected moment `json:"expected_delivery_time"`
}

// amount is a number that GHN writes as 20900 in one place and as "20900" in another.
type amount int64

func (a *amount) UnmarshalJSON(data []byte) error {
	n, err := strconv.ParseInt(strings.Trim(string(data), `"`), 10, 64)
	*a = amount(n)
	return err
}

// moment is a time, or nothing when GHN doesn't know: it leaves the text empty then.
type moment struct{ *time.Time }

func (m *moment) UnmarshalJSON(data []byte) error {
	if t, err := time.Parse(time.RFC3339, strings.Trim(string(data), `"`)); err == nil && t.Year() > 2000 {
		m.Time = &t
	}
	return nil
}

// preview says what create would do, and does nothing.
func (c *client) preview(ctx context.Context, shop int64, in orderRequest) (out orderAnswer, err error) {
	return out, c.call(ctx, "v2/shipping-order/preview", shop, in, &out)
}

// create makes a waybill. With the ClientCode of an earlier one it returns that instead of making another.
func (c *client) create(ctx context.Context, shop int64, in orderRequest) (out orderAnswer, err error) {
	if err := c.call(ctx, "v2/shipping-order/create", shop, in, &out); err != nil {
		return out, err
	}
	if out.Code == "" {
		return out, errors.New("GHN made a waybill without a code")
	}
	return out, nil
}

// cancel stops a waybill, which GHN allows until it has picked the parcel up.
func (c *client) cancel(ctx context.Context, shop int64, code string) error {
	var results []struct {
		Code    string `json:"order_code"`
		Result  bool   `json:"result"`
		Message string `json:"message"`
	}
	if err := c.call(ctx, "v2/switch-status/cancel", shop, map[string][]string{"order_codes": {code}}, &results); err != nil {
		return err
	}
	if len(results) != 1 || !results[0].Result {
		reason := ""
		if len(results) == 1 {
			reason = results[0].Message
		}
		return &refused{Status: http.StatusConflict, Reason: reason}
	}
	return nil
}

type detail struct {
	Status   string `json:"status"`
	Expected moment `json:"leadtime"`
}

func (c *client) detail(ctx context.Context, shop int64, code string) (out detail, err error) {
	if err := c.call(ctx, "v2/shipping-order/detail?order_code="+url.QueryEscape(code), shop, nil, &out); err != nil {
		return out, err
	}
	if out.Status == "" {
		return out, errors.New("GHN answered without a status")
	}
	return out, nil
}

// The pages with a label to print, by its size.
var labels = map[string]string{"a5": "printA5", "80x80": "print80x80", "52x70": "print52x70"}

// label returns the address of a page to print from. It works for half an hour.
func (c *client) label(ctx context.Context, shop int64, code, size string) (string, error) {
	var out struct {
		Token string `json:"token"`
	}
	if err := c.call(ctx, "v2/a5/gen-token", shop, map[string][]string{"order_codes": {code}}, &out); err != nil {
		return "", err
	}
	return c.url + "/a5/public-api/" + labels[size] + "?token=" + url.QueryEscape(out.Token), nil
}
