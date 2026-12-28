package store

import (
	"context"
	"math/rand/v2"
	"sync"
	"testing"
	"uuid"

	"github.com/jackc/pgx/v5"
)

// purchase tạo và đặt một đơn nhập về kho location, trả về stock_transfer.id.
func (s *Store) purchase(ctx context.Context, location int64, items []TransferItem, cost int64) (transfer int64, err error) {
	return transfer, pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		var id int64
		if err := tx.QueryRow(ctx, `INSERT INTO purchase_order (supplier_id, to_location_id) VALUES (1, $1) RETURNING id`, location).Scan(&id); err != nil {
			return err
		}
		for _, i := range items {
			if _, err := tx.Exec(ctx, `INSERT INTO purchase_order_line (purchase_order_id, inventory_item_id, title, variant_title, quantity, unit_cost)
				VALUES ($1, $2, 'x', '', $3, $4)`, id, i.InventoryItemID, i.Quantity, cost); err != nil {
				return err
			}
		}
		if err := s.PlacePurchaseOrder(ctx, tx, id, 0); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `SELECT id FROM stock_transfer WHERE purchase_order_id = $1`, id).Scan(&transfer)
	})
}

// Hai kho gửi hàng cho nhau cùng lúc, xen với hàng nhà cung cấp về cả hai kho. Trước đây hai phiếu ngược chiều
// khoá chéo nhau và một phiếu báo lỗi.
func TestTransfersConcurrently(t *testing.T) {
	s, ctx := newStore(t), context.Background()
	s.exec(t, `INSERT INTO supplier (name) VALUES ('Xưởng may')`)
	s.exec(t, `UPDATE inventory_item SET unit_cost = 50000`)
	for _, l := range [][2]int64{{1, 1}, {1, 2}, {2, 1}, {2, 2}} {
		must[int64](t)(s.AdjustStock(ctx, uuid.New().String(), l[0], l[1], 1000, "", 0))
	}
	const units = `SELECT sum(on_hand) FROM stock_level WHERE inventory_item_id = 1`
	before := get[int64](t, s, units)
	var mu sync.Mutex
	open := []int64{}
	take := func(r *rand.Rand) (int64, bool) {
		mu.Lock()
		defer mu.Unlock()
		if len(open) == 0 {
			return 0, false
		}
		return open[r.IntN(len(open))], true
	}
	// Mọi lỗi nghiệp vụ dưới đây đều có thể xảy ra khi hai người cùng làm một phiếu. Lỗi khác thì không.
	expected := map[string]bool{"": true, "TRANSFER_NOT_OPEN": true, "QUANTITY_INVALID": true, "NOT_ENOUGH_STOCK": true}
	receive := func(r *rand.Rand, id int64) error {
		rows, _ := s.DB.Query(ctx, `SELECT id, remaining FROM stock_transfer_line WHERE transfer_id = $1 AND remaining > 0`, id)
		lines, err := pgx.CollectRows(rows, pgx.RowToStructByPos[struct{ ID, Remaining int64 }])
		if err != nil || len(lines) == 0 {
			return err
		}
		l := lines[r.IntN(len(lines))]
		n, action := 1+r.Int64N(l.Remaining), []string{"accept", "accept", "accept", "reject", "cancel"}[r.IntN(5)]
		return s.ReceiveTransfer(ctx, uuid.New().String(), id, []ArrivedItem{{LineID: l.ID, Quantity: n, Action: action}}, false, 0)
	}
	var wg sync.WaitGroup
	for w := range 8 {
		wg.Go(func() {
			r := rand.New(rand.NewPCG(uint64(w), 21))
			for range 90 {
				from := 1 + r.Int64N(2)
				items := []TransferItem{{InventoryItemID: 1, Quantity: 1 + r.Int64N(9)}, {InventoryItemID: 2, Quantity: 1 + r.Int64N(9)}}
				var id int64
				var err error
				switch n := r.IntN(10); {
				case n < 4:
					id, err = s.CreateTransfer(ctx, uuid.New().String(), Transfer{FromLocationID: from, ToLocationID: 3 - from, Items: items}, 0)
				case n < 5:
					id, err = s.purchase(ctx, from, items, 40_000+r.Int64N(30_000))
				default:
					if one, ok := take(r); ok && n < 9 {
						err = receive(r, one)
					} else if ok {
						err = s.CancelTransfer(ctx, one, 0)
					}
				}
				if err != nil && !expected[code(err)] {
					t.Error(err)
				}
				if id != 0 {
					mu.Lock()
					open = append(open, id)
					mu.Unlock()
				}
			}
		})
	}
	wg.Wait()
	s.checkBooks(t)
	for name, sql := range map[string]string{
		"đang về = số còn chờ của các phiếu đang đi": `SELECT count(*) FROM stock_level s LEFT JOIN (
				SELECT t.to_location_id, l.inventory_item_id, sum(l.remaining) AS n FROM stock_transfer t JOIN stock_transfer_line l ON l.transfer_id = t.id
				WHERE t.status = 'in_transit' GROUP BY 1, 2) x ON x.to_location_id = s.location_id AND x.inventory_item_id = s.inventory_item_id
			WHERE s.incoming <> coalesce(x.n, 0)`,
		"mỗi dòng = cộng các lần nhận": `SELECT count(*) FROM stock_transfer_line l LEFT JOIN (
				SELECT line_id, sum(accepted) AS a, sum(rejected) AS r, sum(cancelled) AS c FROM transfer_receipt_line GROUP BY 1) x ON x.line_id = l.id
			WHERE (l.received, l.rejected, l.cancelled) IS DISTINCT FROM (coalesce(x.a, 0), coalesce(x.r, 0), coalesce(x.c, 0))`,
		"phiếu đóng khi và chỉ khi không còn gì phải chờ": `SELECT count(*) FROM stock_transfer t
			WHERE (t.status = 'in_transit') <> EXISTS (SELECT 1 FROM stock_transfer_line WHERE transfer_id = t.id AND remaining > 0)`,
		// Giá này thành giá kia, mỗi giá dùng đúng một lần. Lệch nghĩa là hai lần nhận cùng lúc đã đè giá vốn của nhau.
		"giá vốn nối tiếp nhau": `SELECT count(*) FROM (
				SELECT item, cost FROM (
				  SELECT l.inventory_item_id AS item, c.cost, c.n FROM transfer_receipt_line x JOIN stock_transfer_line l ON l.id = x.line_id
				  CROSS JOIN LATERAL (VALUES (x.cost_before, 1), (x.cost_after, -1)) AS c(cost, n) WHERE x.cost_after IS NOT NULL
				  UNION ALL SELECT i.id, c.cost, c.n FROM inventory_item i CROSS JOIN LATERAL (VALUES (50000, -1), (i.unit_cost, 1)) AS c(cost, n)) a
				GROUP BY 1, 2 HAVING sum(n) <> 0) b`,
	} {
		if n := get[int](t, s, sql); n != 0 {
			t.Errorf("%s: sai %d dòng", name, n)
		}
	}
	// Không cái nào tự sinh ra hay mất đi.
	came := get[int64](t, s, `SELECT sum(CASE WHEN t.from_location_id IS NULL THEN l.received ELSE -l.rejected - l.remaining END)::bigint
		FROM stock_transfer t JOIN stock_transfer_line l ON l.transfer_id = t.id WHERE l.inventory_item_id = 1`)
	if after := get[int64](t, s, units); after != before+came {
		t.Errorf("tồn %d, phải là %d + %d", after, before, came)
	}
	if n := get[int](t, s, `SELECT count(*) FROM transfer_receipt_line WHERE cost_after IS NOT NULL`); n < 5 {
		t.Errorf("mới có %d lần giá vốn đổi, chưa đủ để kết luận", n)
	}
}
