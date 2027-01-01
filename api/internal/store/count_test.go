package store

import (
	"context"
	"math/rand/v2"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
	"uuid"
)

// countItems thêm n món có 10 cái ở kho 1, để có cái mà đếm.
func (s *Store) countItems(t *testing.T, n int) []int64 {
	t.Helper()
	ids := get[[]int64](t, s, `WITH i AS (INSERT INTO inventory_item (sku, requires_shipping) SELECT 'COUNT-' || n, true FROM generate_series(1, $1::int) n RETURNING id)
		SELECT array_agg(id ORDER BY id) FROM i`, n)
	for _, id := range ids {
		must[int64](t)(s.AdjustStock(context.Background(), uuid.New().String(), 1, id, 10, "", 0))
	}
	return ids
}

func codes(errs []error) string {
	out := make([]string, len(errs))
	for i, err := range errs {
		out[i] = code(err)
	}
	return strings.Join(out, ",")
}

// Món bị từ chối không chạm tới món trước và sau nó, và gửi lại cùng khoá thì không đếm hai lần.
func TestCountEachOnItsOwn(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	id := s.countItems(t, 5)
	s.exec(t, `UPDATE inventory_item SET tracked = false WHERE id = $1`, id[3])
	counts := []Count{
		{key(1), id[0], 10, 7},
		{key(2), id[1], 9, 5},   // tồn đã đổi
		{key(3), id[2], 10, 10}, // không khác gì
		{key(4), id[3], 10, 5},  // không theo dõi tồn
		{key(5), 999999, 0, 5},  // không có món này
		{"không phải uuid", 1, 0, 1},
		{key(6), id[4], 10, 0},
		{key(6), id[4], 10, 0}, // cùng món cùng khoá
		{key(7), id[4], 0, 4},
	}
	for range 2 {
		errs := s.CountStock(ctx, 1, "correction", counts, 1)
		if code(errs[5]) == "" || !strings.Contains(code(errs[5]), "22P02") {
			t.Errorf("khoá sai: %v", errs[5])
		}
		if got := codes(append(slices.Clone(errs[:5]), errs[6:]...)); got != ",STOCK_CHANGED,QUANTITY_INVALID,ITEM_NOT_TRACKED,ITEM_NOT_TRACKED,,," {
			t.Errorf("kết quả: %s", got)
		}
		if got := s.row(t, `SELECT string_agg(on_hand::text, ',' ORDER BY inventory_item_id) FROM stock_level WHERE inventory_item_id = ANY ($1)`, id); got != "7,10,10,10,4" {
			t.Errorf("tồn: %s", got)
		}
	}
	if got := s.row(t, `SELECT string_agg(concat_ws(' ', idempotency_key, delta, quantity_after, reason, actor_id), ';' ORDER BY id)
		FROM stock_movement WHERE reason = 'correction'`); got != key(1)+" -3 7 correction 1;"+key(6)+" -10 0 correction 1;"+key(7)+" 4 4 correction 1" {
		t.Errorf("sổ kho: %s", got)
	}
	if n := get[int](t, s, `SELECT count(DISTINCT xmin::text) FROM stock_movement WHERE reason = 'correction'`); n != 3 {
		t.Errorf("3 món ghi trong %d giao dịch", n)
	}
}

// Mất kết nối giữa chừng: không món nào được báo là xong, gửi lại cùng khoá thì đủ và không đếm hai lần.
func TestCountLosesConnection(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	id := s.countItems(t, 4)
	counts := make([]Count, len(id))
	for i := range id {
		counts[i] = Count{key(i), id[i], 10, 3}
	}
	tx, err := s.DB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `SELECT 1 FROM stock_level WHERE inventory_item_id = $1 FOR UPDATE`, id[2]); err != nil {
		t.Fatal(err)
	}
	done := make(chan []error)
	go func() { done <- s.CountStock(ctx, 1, "correction", counts, 0) }()
	for stop := time.Now().Add(20 * time.Second); get[int](t, s, `SELECT count(pg_terminate_backend(pid)) FROM pg_stat_activity
		WHERE datname = current_database() AND wait_event_type = 'Lock'`) == 0; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(stop) {
			t.Fatal("không có ai chờ khoá")
		}
	}
	errs := <-done
	if slices.Contains(errs, nil) {
		t.Errorf("kết quả: %v", errs)
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}
	if got := codes(s.CountStock(ctx, 1, "correction", counts, 0)); got != ",,," {
		t.Errorf("gửi lại: %s", got)
	}
	if got := s.row(t, `SELECT concat_ws(' ', min(on_hand), max(on_hand)) FROM stock_level WHERE inventory_item_id = ANY ($1)`, id); got != "3 3" {
		t.Errorf("tồn: %s", got)
	}

	gone, cancel := context.WithCancel(ctx)
	cancel()
	for _, err := range s.CountStock(gone, 1, "correction", counts, 0) {
		if err == nil {
			t.Error("đã huỷ mà vẫn báo xong")
		}
	}
}

// Hai người cùng đếm lần đầu một món kho chưa từng có, cả hai đang thấy số 0: người sau phải xem lại.
func TestFirstCountsAtOnce(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	item := get[int64](t, s, `INSERT INTO inventory_item (sku) VALUES ('NEW') RETURNING id`)
	const count = `SELECT count_stock(2, $2, $1::uuid, 0, 10, 'correction')`
	first, err := s.DB.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer first.Rollback(ctx) //nolint:errcheck // Commit đã xong thì thôi.
	if _, err := first.Exec(ctx, count, uuid.New().String(), item); err != nil {
		t.Fatal(err)
	}
	second := make(chan error, 1)
	go func() {
		_, err := s.DB.Exec(ctx, count, uuid.New().String(), item)
		second <- businessError(err)
	}()
	for get[int](t, s, `SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'`) == 0 {
		time.Sleep(5 * time.Millisecond)
	}
	if err := first.Commit(ctx); err != nil {
		t.Fatal(err)
	}
	if err := <-second; code(err) != "STOCK_CHANGED" {
		t.Errorf("người sau: %v", err)
	}
}

// Đếm kho xuôi và ngược thứ tự trong lúc khách đặt hàng và hàng chuyển kho: không ai khoá chéo ai.
// Kho mới (số lớn hơn) được giao hàng trước: đơn và phiếu chuyển vẫn khoá cùng một thứ tự.
func TestCountWhileSelling(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `UPDATE location SET priority = -id`)
	for _, item := range []int64{1, 2} {
		must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), 1, item, 1000, "", 0))
	}
	var wg sync.WaitGroup
	var mu sync.Mutex
	counted := 0
	for w := range 4 {
		wg.Go(func() {
			r := rand.New(rand.NewPCG(uint64(w), 7))
			for range 40 {
				var counts []Count
				for _, item := range []int64{1, 2, 1, 2} {
					var was int64
					if err := s.DB.QueryRow(ctx, `SELECT on_hand FROM stock_level WHERE location_id = 1 AND inventory_item_id = $1`, item).Scan(&was); err != nil {
						t.Error(err)
					}
					counts = append(counts, Count{uuid.New().String(), item, was, max(500, was+r.Int64N(9)-4)})
				}
				if w%2 == 1 {
					slices.Reverse(counts)
				}
				for _, err := range s.CountStock(ctx, 1, "correction", counts, 0) {
					switch code(err) {
					case "":
						mu.Lock()
						counted++
						mu.Unlock()
					case "STOCK_CHANGED", "QUANTITY_INVALID":
					default:
						t.Error(err)
					}
				}
			}
		})
	}
	for range 2 {
		wg.Go(func() {
			for range 15 {
				cart := s.cart(t, "x@example.com", 1, nil, [2]int64{2, 1}, [2]int64{1, 1})
				if _, _, err := s.Checkout(ctx, cart, s.quote(t, cart).Quote.Total); err != nil {
					t.Error(err)
				}
				if _, err := s.CreateTransfer(ctx, uuid.New().String(), Transfer{FromLocationID: 1, ToLocationID: 2,
					Items: []TransferItem{{InventoryItemID: 2, Quantity: 1}, {InventoryItemID: 1, Quantity: 1}}}, 0); err != nil {
					t.Error(err)
				}
			}
		})
	}
	wg.Wait()
	if counted < 20 {
		t.Errorf("chỉ có %d lần đếm được ghi, chưa đủ để kết luận", counted)
	}
	s.checkBooks(t)
}
