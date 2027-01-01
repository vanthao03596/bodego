// Package ghn talks to Giao Hàng Nhanh (GHN), which picks parcels up and delivers them.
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
	"unicode/utf8"

	"github.com/vanthao03596/bodego/api/internal/carrier"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Company is GHN as the shop uses it. Test is its staging: https://developer.ghn.vn/en/docs/getting-started/overview.
func Company() carrier.Company {
	return carrier.Company{
		About: carrier.About{
			ID: "ghn", Name: "GHN", AccountPage: "https://developer.ghn.vn",
			AsksForSize: true,
			Inspections: []string{"CHOXEMHANGKHONGTHU", "CHOTHUHANG", "KHONGCHOXEMHANG"},
			Insurance:   carrier.Insurance{Min: 0, Max: 5_000_000},
			LabelSizes:  []string{"a5", "80x80", "52x70"},
			Tracking:    "https://donhang.ghn.vn/?order_code=",
		},
		FullName: msg.GhnName(), WhatItNeeds: msg.GhnWhatItNeeds(), WhereToFindToken: msg.GhnWhereToFindToken(),
		Live: "https://online-gateway.ghn.vn", Test: "https://dev-online-gateway.ghn.vn",
		Open: func(in carrier.Login) carrier.Account { return &client{in.URL, in.Token, in.Requests} },
		Wards: func(ctx context.Context, a carrier.Account, place int64) ([]carrier.Ward, error) {
			return a.(*client).loadWards(ctx, place)
		},
		Reported: func(r *http.Request) (string, error) {
			var body struct{ OrderCode string }
			err := json.NewDecoder(r.Body).Decode(&body)
			return body.OrderCode, err
		},
	}
}

// client talks to GHN with one token.
type client struct {
	url   string
	token string
	http  *http.Client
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
		if status == http.StatusUnauthorized {
			return carrier.ErrWrongToken
		}
		return &carrier.Refused{Status: status, Code: answer.CodeMessage, Reason: cmp.Or(answer.Display, answer.Message)}
	}
	if data == nil {
		return nil
	}
	return json.Unmarshal(answer.Data, data)
}

// Places are what GHN calls shops.
func (c *client) Places(ctx context.Context) ([]carrier.Place, error) {
	var list struct {
		Shops []struct {
			ID      int64  `json:"_id"`
			Name    string `json:"name"`
			Phone   string `json:"phone"`
			Address string `json:"address"`
			Status  int    `json:"status"`
		} `json:"shops"`
	}
	if err := c.call(ctx, "v2/shop/all?offset=0&limit=200", 0, nil, &list); err != nil {
		return nil, err
	}
	var open []carrier.Place
	for _, s := range list.Shops {
		if s.Status == inUse {
			open = append(open, carrier.Place{ID: s.ID, Name: s.Name, Phone: s.Phone, Address: s.Address})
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

// describe writes a parcel down as GHN wants it.
func describe(s carrier.Shipment) orderRequest {
	out := orderRequest{
		ToName: s.To.Name, ToPhone: s.To.Phone, ToAddress: strings.Join([]string{s.To.Street, s.To.Ward, s.To.Province}, ", "),
		ToWardName: s.To.Ward, ToProvinceName: s.To.Province, IsNewToAddress: true,
		ClientCode: s.Ref, Content: cut(s.Content, 1000), Weight: s.Weight, Length: s.Length, Width: s.Width, Height: s.Height,
		ServiceType: light, PaymentType: shopPay, Inspection: s.Inspection, Note: s.Note, COD: s.COD, Insurance: s.Insurance,
	}
	if s.Weight >= heavyFrom {
		out.ServiceType = heavy
		out.Items = []requestItem{{cut(out.Content, 200), 1, s.Weight, s.Length, s.Width, s.Height}}
	}
	return out
}

func cut(text string, most int) string {
	if utf8.RuneCountInString(text) <= most {
		return text
	}
	return string([]rune(text)[:most-1]) + "…"
}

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

func (c *client) Quote(ctx context.Context, s carrier.Shipment) (carrier.Quote, error) {
	var out orderAnswer
	err := c.call(ctx, "v2/shipping-order/preview", s.From.ID, describe(s), &out)
	return carrier.Quote{Fee: int64(out.Fee), ExpectedAt: out.Expected.Time}, err
}

// Create gets the same waybill again with the ClientCode of an earlier one.
func (c *client) Create(ctx context.Context, s carrier.Shipment) (carrier.Made, error) {
	var out orderAnswer
	if err := c.call(ctx, "v2/shipping-order/create", s.From.ID, describe(s), &out); err != nil {
		return carrier.Made{}, err
	}
	if out.Code == "" {
		return carrier.Made{}, errors.New("GHN made a waybill without a code")
	}
	return carrier.Made{Code: out.Code, Quote: carrier.Quote{Fee: int64(out.Fee), ExpectedAt: out.Expected.Time}}, nil
}

// Cancel works until GHN has picked the parcel up.
func (c *client) Cancel(ctx context.Context, shop int64, code string) error {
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
		return &carrier.Refused{Status: http.StatusConflict, Reason: reason}
	}
	return nil
}

func (c *client) Follow(ctx context.Context, shop int64, code string) (carrier.State, error) {
	var out struct {
		Status   string `json:"status"`
		Expected moment `json:"leadtime"`
		COD      *int64 `json:"cod_amount"`
	}
	if err := c.call(ctx, "v2/shipping-order/detail?order_code="+url.QueryEscape(code), shop, nil, &out); err != nil {
		return carrier.State{}, err
	}
	if out.Status == "" {
		return carrier.State{}, errors.New("GHN answered without a status")
	}
	return carrier.State{Status: out.Status, ExpectedAt: out.Expected.Time, COD: out.COD}, nil
}

// The pages with a label to print, by its size.
var labels = map[string]string{"a5": "printA5", "80x80": "print80x80", "52x70": "print52x70"}

// Label returns a page of GHN, which works for half an hour.
func (c *client) Label(ctx context.Context, shop int64, code, size string) (carrier.Label, error) {
	var out struct {
		Token string `json:"token"`
	}
	if err := c.call(ctx, "v2/a5/gen-token", shop, map[string][]string{"order_codes": {code}}, &out); err != nil {
		return carrier.Label{}, err
	}
	return carrier.Label{URL: c.url + "/a5/public-api/" + labels[size] + "?token=" + url.QueryEscape(out.Token)}, nil
}
