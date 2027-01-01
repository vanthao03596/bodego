// Package ghtk talks to Giao Hàng Tiết Kiệm (GHTK), which picks parcels up and delivers them.
package ghtk

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/vanthao03596/bodego/api/internal/carrier"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// Company is GHTK as the shop uses it. Test is its staging: https://api.ghtk.vn/docs/submit-order/logistic-overview.
func Company() carrier.Company {
	return carrier.Company{
		About: carrier.About{
			ID: "ghtk", Name: "GHTK", AccountPage: "https://khachhang.giaohangtietkiem.vn/web/thong-tin-shop/cau-hinh-api",
			NeedsShopCode:    true,
			AsksForTransport: true,
			Inspections:      []string{"CHOXEMHANGKHONGTHU", "KHONGCHOXEMHANG"}, // It has no word for trying products on.
			Insurance:        carrier.Insurance{Min: 1, Max: 100_000_000},
			LabelSizes:       []string{"a6", "a5"},
			Tracking:         "https://i.ghtk.vn/",
		},
		FullName: msg.GhtkName(), WhatItNeeds: msg.GhtkWhatItNeeds(), WhereToFindToken: msg.GhtkWhereToFindToken(),
		Live: "https://services.giaohangtietkiem.vn", Test: "https://services-staging.ghtklab.com",
		Open:     func(in carrier.Login) carrier.Account { return &client{in} },
		Reported: reported,
	}
}

// client talks to GHTK with one token.
type client struct{ carrier.Login }

// maxAnswer is far more than any answer has.
const maxAnswer = 8 << 20

// call reads an answer into data. A file comes as it is, when data is a *[]byte. body is nil for none.
func (c *client) call(ctx context.Context, method, path string, body, data any) error {
	var payload []byte
	if body != nil {
		var err error
		if payload, err = json.Marshal(body); err != nil {
			return err
		}
	}
	req, err := http.NewRequestWithContext(ctx, method, c.URL+path, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Token", c.Token)
	req.Header.Set("X-Client-Source", c.ShopCode)
	res, err := c.Requests.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	raw, err := io.ReadAll(io.LimitReader(res.Body, maxAnswer))
	if err != nil {
		return err
	}
	if file, ok := data.(*[]byte); ok && res.StatusCode == http.StatusOK && bytes.HasPrefix(raw, []byte("%PDF")) {
		*file = raw
		return nil
	}
	var answer struct {
		Success   bool   `json:"success"`
		Message   string `json:"message"`
		ErrorCode text   `json:"error_code"`
		Error     struct {
			Code text `json:"code"`
		} `json:"error"`
	}
	broken := json.Unmarshal(raw, &answer)
	code := string(cmp.Or(answer.Error.Code, answer.ErrorCode))
	switch {
	// Their docs say 401. People who use it say 403, which is also for what a shop hasn't ordered: that has another code.
	case res.StatusCode == http.StatusUnauthorized, strings.HasPrefix(code, "201"), res.StatusCode == http.StatusForbidden && code == "":
		return carrier.ErrWrongToken
	case broken != nil, res.StatusCode >= http.StatusInternalServerError:
		return fmt.Errorf("GHTK answered %s to %s: %s", res.Status, path, answer.Message)
	case !answer.Success:
		return &carrier.Refused{Status: res.StatusCode, Code: code, Reason: answer.Message}
	case data == nil:
		return nil
	}
	return json.Unmarshal(raw, data)
}

// text is what GHTK writes as "5" in one place and as 5 in another.
type text string

func (t *text) UnmarshalJSON(data []byte) error {
	*t = text(strings.Trim(string(data), `"`))
	if *t == "null" {
		*t = ""
	}
	return nil
}

func (t text) amount() int64 {
	n, _ := strconv.ParseFloat(string(t), 64)
	return int64(n)
}

var day = regexp.MustCompile(`\d{4}-\d{2}-\d{2}`)

// moment finds the day in a text such as "Chiều 2027-01-05", at noon in Vietnam. Nil when GHTK doesn't say.
func (t text) moment() *time.Time {
	at, err := time.ParseInLocation(time.DateOnly, day.FindString(string(t)), time.FixedZone("", 7*60*60))
	if err != nil {
		return nil
	}
	at = at.Add(12 * time.Hour)
	return &at
}

func (c *client) Places(ctx context.Context) ([]carrier.Place, error) {
	var out struct {
		Data []struct {
			ID      text   `json:"pick_address_id"`
			Name    string `json:"pick_name"`
			Phone   string `json:"pick_tel"`
			Address string `json:"address"`
		} `json:"data"`
	}
	if err := c.call(ctx, http.MethodGet, "/services/shipment/list_pick_add", nil, &out); err != nil {
		return nil, err
	}
	places := make([]carrier.Place, len(out.Data))
	for i, p := range out.Data {
		id, err := strconv.ParseInt(string(p.ID), 10, 64)
		if err != nil {
			return nil, fmt.Errorf("GHTK has a place with the number %q", p.ID)
		}
		places[i] = carrier.Place{ID: id, Name: p.Name, Phone: p.Phone, Address: p.Address}
	}
	return places, nil
}

var aWard = regexp.MustCompile("(?i)^(" + strings.Join([]string{"phường", "xã", "đặc khu"}, "|") + ") ")

// where finds the ward and the province in the address of a place. GHTK goes by the number of the place, but its docs
// ask for these too.
func where(address string) (ward, province string) {
	for part := range strings.SplitSeq(address, ",") {
		if part = strings.TrimSpace(part); part == "" {
			continue
		}
		if ward == "" && aWard.MatchString(part) {
			ward = part
		}
		province = part
	}
	return ward, province
}

// Quote asks for the price. Its fee has everything in it: delivery, insurance and what comes on top.
func (c *client) Quote(ctx context.Context, s carrier.Shipment) (carrier.Quote, error) {
	ward, province := where(s.From.Address)
	query := url.Values{
		"pick_address_id": {strconv.FormatInt(s.From.ID, 10)}, "pick_province": {province}, "pick_ward": {ward},
		"address": {s.To.Street}, "province": {s.To.Province}, "ward": {s.To.Ward},
		"weight": {strconv.FormatInt(s.Weight, 10)}, "value": {strconv.FormatInt(declared(s), 10)}, "transport": {transport(s)},
	}
	var out struct {
		Fee struct {
			Fee      text  `json:"fee"`
			Delivery *bool `json:"delivery"`
		} `json:"fee"`
	}
	if err := c.call(ctx, http.MethodGet, "/services/shipment/fee?"+query.Encode(), nil, &out); err != nil {
		return carrier.Quote{}, err
	}
	if out.Fee.Delivery != nil && !*out.Fee.Delivery {
		return carrier.Quote{}, carrier.ErrNoDelivery
	}
	return carrier.Quote{Fee: out.Fee.Fee.amount()}, nil
}

// declared is what GHTK pays when it loses the parcel. It doesn't take zero.
func declared(s carrier.Shipment) int64 { return max(1, s.Insurance) }

func transport(s carrier.Shipment) string { return cmp.Or(s.Transport, "road") }

type (
	orderRequest struct {
		Products []product `json:"products"`
		Order    parcel    `json:"order"`
	}
	product struct {
		Name     string  `json:"name"`
		Weight   float64 `json:"weight"` // In kilograms.
		Quantity int     `json:"quantity"`
	}
	// parcel is https://api.ghtk.vn/docs/submit-order/submit-order-express. Without a district, as addresses are since
	// July 2025.
	parcel struct {
		ID            string `json:"id"`
		PickAddressID string `json:"pick_address_id"`
		PickName      string `json:"pick_name"`
		PickPhone     string `json:"pick_tel"`
		PickAddress   string `json:"pick_address"`
		PickProvince  string `json:"pick_province"`
		PickWard      string `json:"pick_ward"`
		COD           int64  `json:"pick_money"`
		Name          string `json:"name"`
		Phone         string `json:"tel"`
		Address       string `json:"address"`
		Province      string `json:"province"`
		Ward          string `json:"ward"`
		Hamlet        string `json:"hamlet"`
		Note          string `json:"note,omitempty"`
		ShopPays      int    `json:"is_freeship"` // What the customer pays for shipping is part of the order, so it's in COD.
		Value         int64  `json:"value"`
		Transport     string `json:"transport"`
		PickOption    string `json:"pick_option"`
		Tags          []int  `json:"tags,omitempty"`
	}
)

const (
	noHamlet = "Khác" // What GHTK wants to read when the address has none.
	mayLook  = 10     // The tag that lets the customer look at the products before paying. It has none for trying them.
)

// Create gets the waybill of an earlier request with the same Ref when GHTK says that it has one.
func (c *client) Create(ctx context.Context, s carrier.Shipment) (carrier.Made, error) {
	ward, province := where(s.From.Address)
	in := orderRequest{
		Products: []product{{s.Content, float64(s.Weight) / 1000, 1}},
		Order: parcel{
			ID: s.Ref, PickAddressID: strconv.FormatInt(s.From.ID, 10), PickName: s.From.Name, PickPhone: s.From.Phone, PickAddress: s.From.Address, PickProvince: province, PickWard: ward,
			COD: s.COD, Name: s.To.Name, Phone: s.To.Phone, Address: s.To.Street, Province: s.To.Province, Ward: s.To.Ward, Hamlet: noHamlet,
			Note: s.Note, ShopPays: 1, Value: declared(s), Transport: transport(s), PickOption: "cod",
		},
	}
	if s.Inspection != "KHONGCHOXEMHANG" {
		in.Order.Tags = []int{mayLook}
	}
	var out struct {
		Order struct {
			Label    string `json:"label"`
			Fee      text   `json:"fee"`
			Expected text   `json:"estimated_deliver_time"`
		} `json:"order"`
	}
	err := c.call(ctx, http.MethodPost, "/services/shipment/order/?ver=1.5", in, &out)
	var r *carrier.Refused
	if errors.As(err, &r) && (r.Code == "ORDER_ID_EXIST" || r.Code == "30107") {
		earlier, err := c.detail(ctx, "partner_id:"+s.Ref)
		return carrier.Made{Code: earlier.Label, Quote: carrier.Quote{Fee: earlier.Fee.amount(), ExpectedAt: earlier.Expected.moment()}}, err
	}
	if err != nil {
		return carrier.Made{}, err
	}
	if out.Order.Label == "" {
		return carrier.Made{}, errors.New("GHTK made a waybill without a code")
	}
	return carrier.Made{Code: out.Order.Label, Quote: carrier.Quote{Fee: out.Order.Fee.amount(), ExpectedAt: out.Order.Expected.moment()}}, nil
}

// Cancel works until GHTK has picked the parcel up.
func (c *client) Cancel(ctx context.Context, _ int64, code string) error {
	err := c.call(ctx, http.MethodPost, "/services/shipment/cancel/"+url.PathEscape(code), nil, nil)
	var r *carrier.Refused
	if errors.As(err, &r) {
		r.Status = http.StatusConflict
	}
	return err
}

type detail struct {
	Label    string `json:"label_id"`
	Status   text   `json:"status"`
	Fee      text   `json:"ship_money"`
	Expected text   `json:"deliver_date"`
	COD      text   `json:"pick_money"`
}

func (c *client) detail(ctx context.Context, code string) (detail, error) {
	var out struct {
		Order detail `json:"order"`
	}
	if err := c.call(ctx, http.MethodGet, "/services/shipment/v2/"+url.PathEscape(code), nil, &out); err != nil {
		return detail{}, err
	}
	if out.Order.Label == "" || out.Order.Status == "" {
		return detail{}, errors.New("GHTK answered without a status")
	}
	return out.Order, nil
}

// words says GHTK's statuses the way the shop does for every carrier: https://api.ghtk.vn/docs/submit-order/webhook.
var words = map[text]string{
	"-1": carrier.Cancelled,
	"1":  "ready_to_pick",
	"2":  "ready_to_pick",
	"3":  "storing",
	"4":  "delivering",
	"5":  "delivered",
	"6":  "delivered",       // And the money is on its way to the shop.
	"7":  carrier.Cancelled, // GHTK gave up on picking it up.
	"8":  "ready_to_pick",   // They come later.
	"9":  "waiting_to_return",
	"10": "delivery_fail", // They try again.
	"11": "returned",
	"12": "picking",
	"13": "compensated",
	"20": "returning",
	"21": "returned",
	// What a courier has said, and GHTK hasn't confirmed yet.
	"123": "picking",
	"127": "picking",
	"128": "picking",
	"45":  "delivering",
	"49":  "delivering",
	"410": "delivering",
}

func (c *client) Follow(ctx context.Context, _ int64, code string) (carrier.State, error) {
	now, err := c.detail(ctx, code)
	if err != nil {
		return carrier.State{}, err
	}
	state := carrier.State{Status: cmp.Or(words[now.Status], "ghtk_"+string(now.Status)), ExpectedAt: now.Expected.moment()}
	if now.COD != "" {
		state.COD = new(now.COD.amount())
	}
	return state, nil
}

// Label returns a file. GHTK only gives it to those who have the token, so there is no page to open.
func (c *client) Label(ctx context.Context, _ int64, code, size string) (out carrier.Label, err error) {
	if err := c.call(ctx, http.MethodGet, "/services/label/"+url.PathEscape(code)+"?original=portrait&page_size="+strings.ToUpper(size), nil, &out.PDF); err != nil {
		return out, err
	}
	if len(out.PDF) == 0 {
		return out, errors.New("GHTK answered without a label")
	}
	return out, nil
}

// reported reads a report, which GHTK sends as a form or as JSON: the shop chooses on its page.
func reported(r *http.Request) (string, error) {
	if kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); kind == "application/x-www-form-urlencoded" {
		err := r.ParseForm()
		return r.PostForm.Get("label_id"), err
	}
	var body struct {
		Label string `json:"label_id"`
	}
	err := json.NewDecoder(r.Body).Decode(&body)
	return body.Label, err
}
