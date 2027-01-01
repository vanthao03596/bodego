// Package ghntest is a GHN for tests, written from https://developer.ghn.vn: it keeps waybills the way the real one does, and moves no parcels.
package ghntest

import (
	"encoding/json"
	"fmt"
	"html"
	"maps"
	"net/http"
	"net/http/httptest"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// Key is the only token that the server knows, and Shop the only place where it picks parcels up.
const (
	Key  = "token-of-the-shop"
	Shop = 885
)

// Units are the provinces and their wards that a new server has, by name.
var Units = map[string][]string{
	"Hà Nội":           {"Phường Ba Đình", "Phường Hoàn Kiếm", "Phường Cửa Nam", "Xã Sóc Sơn"},
	"Thành phố Huế":    {"Phường Thuận Hóa", "Phường Phú Xuân"},
	"Tỉnh Tây Ninh":    {"Xã Tân Thành", "Xã Tân Thạnh", "Phường Tân Ninh"},
	"Tỉnh Bỏ Không Có": {},
}

// Server is a running GHN.
type Server struct {
	URL string

	mu       sync.Mutex
	units    map[string][]string
	waybills []*Waybill
	previews int
	down     bool
	during   func()
}

// Waybill is a parcel as the shop described it, and where it is now.
type Waybill struct {
	Code   string
	Status string
	Body   map[string]any
}

// New starts a server that stops when the test ends.
func New(t testing.TB) *Server {
	t.Helper()
	s := &Server{units: maps.Clone(Units)}
	mux := http.NewServeMux()
	const api = "/shiip/public-api/"
	mux.HandleFunc("GET "+api+"v2/shop/all", func(w http.ResponseWriter, _ *http.Request) {
		answer(w, map[string]any{"last_offset": 0, "shops": []any{
			map[string]any{"_id": Shop, "name": "Kho Cầu Giấy", "phone": "0901234567", "address": "12 Trần Thái Tông", "ward_code": "", "district_id": 0, "status": 1},
			map[string]any{"_id": Shop + 1, "name": "Kho cũ", "phone": "0901234567", "address": "1 Láng", "ward_code": "", "district_id": 0, "status": 2},
		}})
	})
	mux.HandleFunc("GET "+api+"v3/master-data/province/all", s.provinces)
	mux.HandleFunc("GET "+api+"v3/master-data/ward/all-by-province-id", s.wards)
	mux.HandleFunc("POST "+api+"v2/shipping-order/preview", s.preview)
	mux.HandleFunc("POST "+api+"v2/shipping-order/create", s.create)
	mux.HandleFunc("GET "+api+"v2/shipping-order/detail", s.detail)
	mux.HandleFunc("POST "+api+"v2/switch-status/cancel", s.cancel)
	mux.HandleFunc("POST "+api+"v2/a5/gen-token", func(w http.ResponseWriter, r *http.Request) {
		code := codes(r)[0]
		if s.find(code) == nil {
			refuse(w, http.StatusBadRequest, "USER_ERR_COMMON", "Đơn hàng không tồn tại")
			return
		}
		answer(w, map[string]any{"token": "print-" + code})
	})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		shop := r.Header.Get("ShopId")
		switch {
		case strings.HasPrefix(r.URL.Path, "/a5/public-api/print"): // A page for people, which needs no token in its headers.
			_, _ = fmt.Fprintf(w, "<h1>%s</h1>", html.EscapeString(strings.TrimPrefix(r.FormValue("token"), "print-")))
		case s.down:
			w.WriteHeader(http.StatusBadGateway)
		case r.Header.Get("Token") != Key:
			refuse(w, http.StatusUnauthorized, "", "Token is not valid!")
		case shop != "" && shop != strconv.Itoa(Shop):
			refuse(w, http.StatusBadRequest, "CLIENT_NOT_OWNER_OF_SHOP", "Shop không thuộc tài khoản này")
		default:
			mux.ServeHTTP(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	s.URL = srv.URL
	return s
}

func respond(w http.ResponseWriter, status int, body map[string]any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func answer(w http.ResponseWriter, data any) {
	respond(w, http.StatusOK, map[string]any{"code": 200, "message": "Success", "data": data})
}

func refuse(w http.ResponseWriter, status int, code, reason string) {
	respond(w, status, map[string]any{"code": status, "message": "Error", "data": nil, "code_message": code, "code_message_value": reason})
}

// names returns the provinces in the order of their numbers.
func (s *Server) names() []string { return slices.Sorted(maps.Keys(s.units)) }

func (s *Server) provinces(w http.ResponseWriter, _ *http.Request) {
	list := []map[string]any{}
	for i, name := range s.names() {
		status := 1
		if len(s.units[name]) == 0 { // One that GHN has turned off.
			status = 2
		}
		list = append(list, map[string]any{"_id": 200 + i, "name": name, "status": status})
	}
	answer(w, list)
}

func (s *Server) wards(w http.ResponseWriter, r *http.Request) {
	n, _ := strconv.Atoi(r.FormValue("province_id"))
	names := s.names()
	if n < 200 || n-200 >= len(names) {
		answer(w, nil)
		return
	}
	list := []map[string]any{}
	for i, name := range s.units[names[n-200]] {
		list = append(list, map[string]any{"_id": n*1000 + i, "name": name, "parent_id": n, "status": 1})
	}
	answer(w, append(list, map[string]any{"_id": n*1000 + 999, "name": "Phường Đã Xóa", "parent_id": n, "status": 10}))
}

var phone = regexp.MustCompile(`^0\d{9}$`)

// accept checks an order as GHN does, as far as its docs say.
func (s *Server) accept(w http.ResponseWriter, r *http.Request) (body map[string]any, ok bool) {
	_ = json.NewDecoder(r.Body).Decode(&body)
	text := func(key string) string { v, _ := body[key].(string); return v }
	number := func(key string) float64 { v, _ := body[key].(float64); return v }
	switch {
	case r.Header.Get("ShopId") == "":
		refuse(w, http.StatusBadRequest, "USER_ERR_COMMON", "Thiếu ShopId")
	case !phone.MatchString(text("to_phone")):
		refuse(w, http.StatusBadRequest, "PHONE_INVALID", "Số điện thoại người nhận không hợp lệ")
	case body["is_new_to_address"] != true, !slices.Contains(s.units[text("to_province_name")], text("to_ward_name")):
		refuse(w, http.StatusBadRequest, "USER_ERR_COMMON", "Địa chỉ người nhận không hợp lệ")
	case text("to_name") == "", text("to_address") == "", text("content") == "", text("required_note") == "", number("payment_type_id") != 1,
		number("weight") <= 0, number("length") <= 0, number("width") <= 0, number("height") <= 0,
		number("weight") >= 20_000 && (number("service_type_id") != 5 || body["items"] == nil), number("weight") < 20_000 && number("service_type_id") != 2:
		refuse(w, http.StatusBadRequest, "USER_ERR_COMMON", "Thiếu thông tin đơn hàng")
	default:
		return body, true
	}
	return nil, false
}

const fee = 22_000

var arrives = time.Date(2027, 1, 5, 16, 59, 59, 0, time.UTC)

func (s *Server) preview(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.accept(w, r); ok {
		s.previews++
		answer(w, map[string]any{"order_code": "", "total_fee": fee, "expected_delivery_time": arrives})
	}
}

func (s *Server) create(w http.ResponseWriter, r *http.Request) {
	body, ok := s.accept(w, r)
	if !ok {
		return
	}
	i := slices.IndexFunc(s.waybills, func(b *Waybill) bool { return b.Body["client_order_code"] == body["client_order_code"] })
	if i < 0 {
		i = len(s.waybills)
		s.waybills = append(s.waybills, &Waybill{fmt.Sprintf("LTEST%d", i+1), "ready_to_pick", body})
	}
	if s.during != nil {
		s.during()
		s.during = nil
	}
	answer(w, map[string]any{"order_code": s.waybills[i].Code, "total_fee": strconv.Itoa(fee), "expected_delivery_time": arrives})
}

func (s *Server) find(code string) *Waybill {
	for _, b := range s.waybills {
		if b.Code == code {
			return b
		}
	}
	return nil
}

func (s *Server) detail(w http.ResponseWriter, r *http.Request) {
	b := s.find(r.FormValue("order_code"))
	if b == nil {
		refuse(w, http.StatusBadRequest, "USER_ERR_COMMON", "Đơn hàng không tồn tại")
		return
	}
	answer(w, map[string]any{"order_code": b.Code, "status": b.Status, "leadtime": arrives, "cod_amount": b.Body["cod_amount"]})
}

func codes(r *http.Request) []string {
	var body struct {
		OrderCodes []string `json:"order_codes"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	return append(body.OrderCodes, "")
}

func (s *Server) cancel(w http.ResponseWriter, r *http.Request) {
	results := []map[string]any{}
	for _, code := range codes(r) {
		if code == "" {
			continue
		}
		b := s.find(code)
		ok := b != nil && slices.Contains([]string{"ready_to_pick", "picking", "money_collect_picking"}, b.Status)
		message := "OK"
		if ok {
			b.Status = "cancel"
		} else {
			message = "Đơn hàng không được phép hủy"
		}
		results = append(results, map[string]any{"order_code": code, "result": ok, "message": message})
	}
	answer(w, results)
}

// Waybills returns those that were made, with their status now.
func (s *Server) Waybills() []Waybill {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := make([]Waybill, len(s.waybills))
	for i, b := range s.waybills {
		list[i] = *b
	}
	return list
}

// Previews says how many times the shop asked for a price.
func (s *Server) Previews() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.previews
}

// Move gives a waybill another status.
func (s *Server) Move(code, status string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.find(code).Status = status
}

// Collect changes what the courier takes from the customer, as the shop can on GHN's page.
func (s *Server) Collect(code string, amount int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.find(code).Body["cod_amount"] = amount
}

// Rename gives a ward another name, as the government does now and then.
func (s *Server) Rename(province, from, to string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.units[province] = slices.Clone(s.units[province])
	s.units[province][slices.Index(s.units[province], from)] = to
}

// During runs f once, while the shop waits for its next waybill.
func (s *Server) During(f func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.during = f
}

// Down has every request fail, or work again.
func (s *Server) Down(down bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.down = down
}
