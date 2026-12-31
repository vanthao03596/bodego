// Package ghtktest is a GHTK for tests, written from https://api.ghtk.vn/docs/: it keeps waybills the way the real one does, and moves no parcels.
package ghtktest

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"
)

// Key and ShopCode are the only account that the server knows, and Place the only place where it picks parcels up.
const (
	Key      = "token-at-ghtk"
	ShopCode = "S1234567"
	Place    = 88256
)

// Server is a running GHTK.
type Server struct {
	URL string

	mu       sync.Mutex
	waybills []*Waybill
	asked    []url.Values
	down     bool
	far      bool
}

// Waybill is a parcel as the shop described it, and where it is now.
type Waybill struct {
	Code    string
	Status  int
	Order   map[string]any
	Product map[string]any
}

// New starts a server that stops when the test ends.
func New(t testing.TB) *Server {
	t.Helper()
	s := &Server{}
	mux := http.NewServeMux()
	const api = "/services/shipment/"
	mux.HandleFunc("GET "+api+"list_pick_add", func(w http.ResponseWriter, _ *http.Request) {
		answer(w, map[string]any{"data": []any{map[string]any{
			"pick_address_id": fmt.Sprint(Place), "pick_name": "Kho Lĩnh Nam", "pick_tel": "0987654321", "address": "105 ngõ 13 Lĩnh Nam, Phường Vĩnh Hưng, Hà Nội",
		}}})
	})
	mux.HandleFunc("GET "+api+"fee", s.fee)
	mux.HandleFunc("POST "+api+"order/", s.create)
	mux.HandleFunc("GET "+api+"v2/{code}", s.detail)
	mux.HandleFunc("POST "+api+"cancel/{code}", s.cancel)
	mux.HandleFunc("GET /services/label/{code}", func(w http.ResponseWriter, r *http.Request) {
		if s.find(r.PathValue("code")) == nil {
			refuse(w, http.StatusOK, "", "Mã vận đơn không hợp lệ")
			return
		}
		w.Header().Set("Content-Type", "application/pdf")
		_, _ = w.Write(paper(r.PathValue("code") + " " + r.FormValue("page_size")))
	})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		defer s.mu.Unlock()
		switch {
		case s.down:
			w.WriteHeader(http.StatusServiceUnavailable)
		case r.Header.Get("Token") != Key, r.Header.Get("X-Client-Source") != ShopCode:
			refuse(w, http.StatusUnauthorized, "20101", "Cần cung cấp token hợp lệ")
		default:
			mux.ServeHTTP(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	s.URL = srv.URL
	return s
}

// paper is the smallest PDF that says something.
func paper(says string) []byte {
	var out strings.Builder
	out.WriteString("%PDF-1.4\n")
	content := "BT /F1 18 Tf 20 200 Td (" + says + ") Tj ET"
	starts := []int{}
	for i, object := range []string{
		"<</Type/Catalog/Pages 2 0 R>>",
		"<</Type/Pages/Kids[3 0 R]/Count 1>>",
		"<</Type/Page/Parent 2 0 R/MediaBox[0 0 298 420]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>",
		fmt.Sprintf("<</Length %d>>stream\n%s\nendstream", len(content), content),
		"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
	} {
		starts = append(starts, out.Len())
		fmt.Fprintf(&out, "%d 0 obj%s endobj\n", i+1, object)
	}
	index := out.Len()
	fmt.Fprintf(&out, "xref\n0 %d\n0000000000 65535 f \n", len(starts)+1)
	for _, at := range starts {
		fmt.Fprintf(&out, "%010d 00000 n \n", at)
	}
	fmt.Fprintf(&out, "trailer<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF", len(starts)+1, index)
	return []byte(out.String())
}

func respond(w http.ResponseWriter, status int, body map[string]any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func answer(w http.ResponseWriter, body map[string]any) {
	body["success"], body["message"] = true, ""
	respond(w, http.StatusOK, body)
}

func refuse(w http.ResponseWriter, status int, code, reason string) {
	respond(w, status, map[string]any{"success": false, "message": reason, "error_code": code, "log_id": "x"})
}

func (s *Server) fee(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	s.asked = append(s.asked, q)
	for _, field := range []string{"pick_province", "province", "ward", "weight"} {
		if q.Get(field) == "" {
			refuse(w, http.StatusUnprocessableEntity, "", "Xin hãy gửi trường "+field+".")
			return
		}
	}
	fee := 30_400
	if q.Get("transport") == "fly" {
		fee = 52_000
	}
	answer(w, map[string]any{"fee": map[string]any{"name": "area1", "fee": fee, "insurance_fee": 15_000, "delivery": !s.far}})
}

var phone = regexp.MustCompile(`^0\d{9}$`)

func (s *Server) create(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Products []map[string]any `json:"products"`
		Order    map[string]any   `json:"order"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)
	for _, field := range []string{"id", "pick_name", "pick_address", "pick_province", "pick_ward", "pick_tel", "name", "address", "province", "ward", "tel", "hamlet"} {
		if v, _ := body.Order[field].(string); v == "" {
			refuse(w, http.StatusUnprocessableEntity, "30302", "Thiếu "+field)
			return
		}
	}
	number := func(from map[string]any, key string) float64 { v, _ := from[key].(float64); return v }
	switch tel, _ := body.Order["tel"].(string); {
	case len(body.Products) == 0, number(body.Products[0], "weight") <= 0:
		refuse(w, http.StatusUnprocessableEntity, "30103", "Đơn hàng chưa có khối lượng. Vui lòng kiểm tra lại.")
	case number(body.Products[0], "weight") >= 20:
		refuse(w, http.StatusBadRequest, "30603", "Khối lượng đơn hàng vượt quá giới hạn")
	case number(body.Order, "value") <= 0:
		refuse(w, http.StatusUnprocessableEntity, "30110", "Giá trị hàng hoá phải lớn hơn 0.")
	case !phone.MatchString(tel):
		refuse(w, http.StatusUnprocessableEntity, "30301", "Số điện thoại khách hàng không hợp lệ.")
	default:
		if i := slices.IndexFunc(s.waybills, func(b *Waybill) bool { return b.Order["id"] == body.Order["id"] }); i >= 0 {
			respond(w, http.StatusOK, map[string]any{"success": false, "message": "Mã đơn hàng đã tồn tại", "error": map[string]any{
				"code": "ORDER_ID_EXIST", "partner_id": body.Order["id"], "ghtk_label": s.waybills[i].Code, "status": s.waybills[i].Status,
			}})
			return
		}
		code := fmt.Sprintf("S1.A1.%d", 2001297581+len(s.waybills))
		s.waybills = append(s.waybills, &Waybill{code, 2, body.Order, body.Products[0]})
		answer(w, map[string]any{"order": map[string]any{
			"partner_id": body.Order["id"], "label": code, "area": "1", "fee": "30400", "insurance_fee": "15000",
			"estimated_pick_time": "Sáng 2027-01-04", "estimated_deliver_time": "Chiều 2027-01-05", "status_id": 2,
		}})
	}
}

// find looks for GHTK's code, or for the shop's own after partner_id.
func (s *Server) find(code string) *Waybill {
	for _, b := range s.waybills {
		if b.Code == code || code == fmt.Sprintf("partner_id:%v", b.Order["id"]) {
			return b
		}
	}
	return nil
}

func (s *Server) detail(w http.ResponseWriter, r *http.Request) {
	b := s.find(r.PathValue("code"))
	if b == nil {
		refuse(w, http.StatusOK, "", "Không tìm thấy đơn hàng")
		return
	}
	answer(w, map[string]any{"order": map[string]any{
		"label_id": b.Code, "partner_id": b.Order["id"], "status": fmt.Sprint(b.Status), "status_text": "", "deliver_date": "2027-01-06", "ship_money": 30_400, "pick_money": b.Order["pick_money"],
	}})
}

func (s *Server) cancel(w http.ResponseWriter, r *http.Request) {
	b := s.find(r.PathValue("code"))
	switch {
	case b == nil:
		refuse(w, http.StatusBadRequest, "50109", "Không tìm thấy vận đơn trên hệ thống")
	case !slices.Contains([]int{1, 2, 12}, b.Status):
		refuse(w, http.StatusOK, "50102", "Đơn đã lấy hàng, không thể hủy đơn.")
	default:
		b.Status = -1
		answer(w, map[string]any{"log_id": "x"})
	}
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

// Asked returns what the shop wanted to know the price of.
func (s *Server) Asked() []url.Values {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.asked)
}

// Move gives a waybill another status.
func (s *Server) Move(code string, status int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.find(code).Status = status
}

// Collect changes what the courier takes from the customer, as the shop can on GHTK's page.
func (s *Server) Collect(code string, amount int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.find(code).Order["pick_money"] = amount
}

// Far has GHTK deliver nowhere, or everywhere again.
func (s *Server) Far(far bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.far = far
}

// Down has every request fail, or work again.
func (s *Server) Down(down bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.down = down
}
