package purchasing

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
)

// maxTotal is what a purchase order can cost: numbers above it lose digits in JavaScript.
const maxTotal = 1_000_000_000_000_000

// OrderRow is a purchase order in the list.
type OrderRow struct {
	ID         int64      `json:"id"`
	Name       string     `json:"name" doc:"What people call it, such as #PO12."`
	Supplier   string     `json:"supplier"`
	To         string     `json:"to" doc:"The location that gets the goods."`
	Reference  string     `json:"reference" doc:"The supplier's own number, or that of the invoice."`
	Status     string     `json:"status" enum:"draft,ordered,partial,received,cancelled" doc:"What happened to the goods. partial: something arrived, and the rest is still coming."`
	ExpectedOn *string    `json:"expectedOn" format:"date"`
	Quantity   int64      `json:"quantity"`
	Received   int64      `json:"received" doc:"Into stock. Can be more than quantity, when the supplier sent extra."`
	Total      int64      `json:"total" doc:"For what was ordered, with VAT and charges."`
	CreatedAt  time.Time  `json:"createdAt"`
	OrderedAt  *time.Time `json:"orderedAt" doc:"Null: a draft."`
}

// Order has everything the page of a purchase order needs.
type Order struct {
	OrderRow
	SupplierID   int64    `json:"supplierId"`
	ToLocationID int64    `json:"toLocationId"`
	Note         string   `json:"note"`
	PaymentTerms *string  `json:"paymentTerms" enum:"cod,on_receipt,in_advance,net7,net15,net30,net45,net60"`
	TaxIncluded  bool     `json:"taxIncluded" doc:"Whether the unit costs of the lines, and so goods, are with VAT."`
	TaxInCost    bool     `json:"taxInCost" doc:"The shop can't deduct the VAT, so it's part of what the goods cost."`
	Actor        *string  `json:"actor" doc:"Who entered it."`
	TransferID   *int64   `json:"transferId" doc:"The goods on their way. Null for a draft."`
	Goods        int64    `json:"goods" doc:"Without charges."`
	Tax          int64    `json:"tax" doc:"Part of goods if taxIncluded, and else on top of it."`
	Rejected     int64    `json:"rejected"`
	Cancelled    int64    `json:"cancelled"`
	Lines        []Line   `json:"lines" nullable:"false" db:"-"`
	Charges      []Charge `json:"charges" nullable:"false" db:"-"`
}

// Line is one item in a purchase order.
type Line struct {
	ID              int64   `json:"id"`
	InventoryItemID int64   `json:"inventoryItemId"`
	ProductID       *int64  `json:"productId" doc:"Null when the product was deleted."`
	ProductTitle    string  `json:"productTitle"`
	VariantTitle    string  `json:"variantTitle"`
	SKU             *string `json:"sku"`
	SupplierSKU     string  `json:"supplierSku" doc:"What the supplier calls it."`
	Quantity        int64   `json:"quantity"`
	UnitCost        int64   `json:"unitCost" doc:"With VAT if the order has taxIncluded."`
	TaxRateBps      float64 `json:"taxRateBps" doc:"1000 is 10%, and 887.5 is 8.875%."`
	Subtotal        int64   `json:"subtotal"`
	LandedUnitCost  int64   `json:"landedUnitCost" doc:"What a unit costs the shop: with its share of the charges, by value. This goes into the cost of the product when it arrives."`
	Received        int64   `json:"received"`
	Rejected        int64   `json:"rejected"`
	Cancelled       int64   `json:"cancelled"`
}

// Charge is a cost for the order as a whole, or a discount on it.
type Charge struct {
	Kind   string `json:"kind" enum:"shipping,customs,insurance,other,discount"`
	Amount int64  `json:"amount" minimum:"1" maximum:"1000000000000" doc:"A discount is taken off."`
}

// LineFields are the parts of a Line that can be entered.
type LineFields struct {
	InventoryItemID int64   `json:"inventoryItemId" minimum:"1"`
	SupplierSKU     string  `json:"supplierSku" maxLength:"100" required:"false"`
	Quantity        int64   `json:"quantity" minimum:"1" maximum:"1000000"`
	UnitCost        int64   `json:"unitCost" minimum:"0" maximum:"1000000000000"`
	TaxRateBps      float64 `json:"taxRateBps" minimum:"0" maximum:"10000" required:"false"`
}

// OrderFields are the parts of an Order that can be edited.
type OrderFields struct {
	SupplierID   rest.Field[int64]  `json:"supplierId,omitzero" minimum:"1"`
	ToLocationID rest.Field[int64]  `json:"toLocationId,omitzero" minimum:"1"`
	Reference    rest.Field[string] `json:"reference,omitzero" maxLength:"200"`
	Note         rest.Field[string] `json:"note,omitzero" maxLength:"2000"`
	PaymentTerms rest.Field[string] `json:"paymentTerms,omitzero" enum:"cod,on_receipt,in_advance,net7,net15,net30,net45,net60"`
	ExpectedOn   rest.Field[string] `json:"expectedOn,omitzero" format:"date"`
	TaxIncluded  rest.Field[bool]   `json:"taxIncluded,omitzero"`
	TaxInCost    rest.Field[bool]   `json:"taxInCost,omitzero"`
	Lines        *[]LineFields      `json:"lines,omitempty" minItems:"1" maxItems:"500"`
	Charges      *[]Charge          `json:"charges,omitempty" maxItems:"20"`
	Place        bool               `json:"place,omitempty" doc:"Also order it: it stops being a draft, and the goods are on their way."`
	Seen         rest.Seen          `json:"seen,omitempty"`
}

// NewOrder writes a purchase order.
type NewOrder struct {
	Key string `json:"key" format:"uuid" doc:"Create one when the page opens. Sending it again changes nothing."`
	OrderFields
}

// Item is a product that can be ordered, with how it was bought before.
type Item struct {
	ID           int64    `json:"id" doc:"The inventory item."`
	ProductTitle string   `json:"productTitle"`
	VariantTitle string   `json:"variantTitle"`
	SKU          string   `json:"sku"`
	OnHand       int64    `json:"onHand"`
	Incoming     int64    `json:"incoming"`
	SupplierSKU  string   `json:"supplierSku" doc:"What this supplier calls it."`
	UnitCost     *int64   `json:"unitCost" doc:"What this supplier asked for it the last time. If it never sold it, what it costs the shop now."`
	TaxRateBps   *float64 `json:"taxRateBps" doc:"Null when this supplier never sold it."`
	TaxIncluded  *bool    `json:"taxIncluded" doc:"Whether unitCost is with VAT. Null when this supplier never sold it."`
}

const orderColumns = `o.id, '#PO' || o.id AS name, s.name AS supplier, l.name AS "to", o.reference, t.status, to_char(o.expected_on, 'YYYY-MM-DD') AS expected_on,
	t.quantity, t.received, t.total, o.created_at, o.ordered_at`

const orderTables = ` FROM purchase_order o JOIN supplier s ON s.id = o.supplier_id JOIN location l ON l.id = o.to_location_id
	JOIN purchase_order_total t ON t.purchase_order_id = o.id`

func readOrder(ctx context.Context, db rest.DB, id int64) (Order, error) {
	o, err := rest.Row[Order](ctx, db, `SELECT `+orderColumns+`, o.supplier_id, o.to_location_id, o.note, o.payment_terms, o.tax_included, o.tax_in_cost,
		(SELECT name FROM users WHERE id = o.actor_id) AS actor, (SELECT id FROM stock_transfer WHERE purchase_order_id = o.id) AS transfer_id,
		t.goods, t.tax, t.rejected, t.cancelled`+orderTables+` WHERE o.id = $1`, id)
	if err != nil {
		return o, err
	}
	o.Lines, err = rest.Rows[Line](ctx, db, `
		SELECT l.id, l.inventory_item_id, v.product_id, l.title AS product_title, l.variant_title, i.sku, l.supplier_sku, l.quantity, l.unit_cost, l.tax_rate_bps,
		       c.subtotal, round(c.landed_unit_cost)::bigint AS landed_unit_cost,
		       coalesce(x.received, 0) AS received, coalesce(x.rejected, 0) AS rejected, coalesce(x.cancelled, 0) AS cancelled
		FROM purchase_order_line l JOIN purchase_order_line_cost c ON c.purchase_order_line_id = l.id JOIN inventory_item i ON i.id = l.inventory_item_id
		LEFT JOIN product_variant v ON v.inventory_item_id = i.id
		LEFT JOIN stock_transfer t ON t.purchase_order_id = l.purchase_order_id
		LEFT JOIN stock_transfer_line x ON x.transfer_id = t.id AND x.inventory_item_id = l.inventory_item_id
		WHERE l.purchase_order_id = $1 ORDER BY l.id`, id)
	if err != nil {
		return o, err
	}
	o.Charges, err = rest.Rows[Charge](ctx, db, `SELECT kind, amount FROM purchase_order_charge WHERE purchase_order_id = $1 ORDER BY id`, id)
	return o, err
}

func orderColumnsOf(in OrderFields) *rest.Columns {
	in.Reference.Null, in.Note.Null = false, false // An empty box is an empty text here.
	var c rest.Columns
	c.Add("supplier_id", in.SupplierID)
	c.Add("to_location_id", in.ToLocationID)
	c.Add("reference", in.Reference)
	c.Add("note", in.Note)
	c.Add("payment_terms", in.PaymentTerms)
	c.Add("expected_on", in.ExpectedOn)
	c.Add("tax_included", in.TaxIncluded)
	c.Add("tax_in_cost", in.TaxInCost)
	return &c
}

func saveLines(ctx context.Context, tx pgx.Tx, id int64, lines []LineFields) error {
	keep := make([]int64, len(lines))
	for i, l := range lines {
		keep[i] = l.InventoryItemID
	}
	if _, err := tx.Exec(ctx, `DELETE FROM purchase_order_line WHERE purchase_order_id = $1 AND inventory_item_id <> ALL ($2)`, id, keep); err != nil {
		return err
	}
	seen := map[int64]bool{}
	for _, l := range lines {
		if seen[l.InventoryItemID] {
			return rest.Invalid("lines", "Một sản phẩm có hai lần trong đơn.")
		}
		seen[l.InventoryItemID] = true
		tag, err := tx.Exec(ctx, `
			INSERT INTO purchase_order_line (purchase_order_id, inventory_item_id, title, variant_title, supplier_sku, quantity, unit_cost, tax_rate_bps)
			SELECT $1, v.inventory_item_id, p.title, v.title, $3, $4, $5, $6 FROM product_variant v JOIN product p ON p.id = v.product_id WHERE v.inventory_item_id = $2
			ON CONFLICT (purchase_order_id, inventory_item_id) DO UPDATE SET title = EXCLUDED.title, variant_title = EXCLUDED.variant_title,
			  supplier_sku = EXCLUDED.supplier_sku, quantity = EXCLUDED.quantity, unit_cost = EXCLUDED.unit_cost, tax_rate_bps = EXCLUDED.tax_rate_bps`,
			id, l.InventoryItemID, l.SupplierSKU, l.Quantity, l.UnitCost, l.TaxRateBps)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return rest.Invalid("lines", "Một sản phẩm trong đơn đã bị xóa. Tải lại trang rồi bỏ sản phẩm đó ra.")
		}
	}
	return nil
}

// saveParts writes what isn't in the order's own row, and then checks the order as a whole.
func saveParts(ctx context.Context, tx pgx.Tx, id int64, in OrderFields) error {
	if in.Lines != nil {
		if err := saveLines(ctx, tx, id, *in.Lines); err != nil {
			return err
		}
	}
	if in.Charges != nil {
		if _, err := tx.Exec(ctx, `DELETE FROM purchase_order_charge WHERE purchase_order_id = $1`, id); err != nil {
			return err
		}
		for _, c := range *in.Charges {
			if _, err := tx.Exec(ctx, `INSERT INTO purchase_order_charge (purchase_order_id, kind, amount) VALUES ($1, $2, $3)`, id, c.Kind, c.Amount); err != nil {
				return err
			}
		}
	}
	var goods, charges, total int64
	var lost *string
	if err := tx.QueryRow(ctx, `
		SELECT t.goods, t.charges, t.total, (
		  SELECT string_agg(concat_ws(', ', l.title, nullif(l.variant_title, 'Default Title')), '; ' ORDER BY l.id) FROM purchase_order_line l
		  WHERE l.purchase_order_id = $1 AND NOT EXISTS (SELECT 1 FROM product_variant v JOIN inventory_item i ON i.id = v.inventory_item_id WHERE i.id = l.inventory_item_id AND i.tracked))
		FROM purchase_order_total t WHERE t.purchase_order_id = $1`, id).Scan(&goods, &charges, &total, &lost); err != nil {
		return err
	}
	switch {
	case goods+charges < 0:
		return rest.Invalid("charges", "Tiền giảm không được lớn hơn tiền hàng cộng các chi phí.")
	case total > maxTotal:
		return rest.Invalid("lines", "Tổng tiền quá lớn. Kiểm tra lại số lượng và giá nhập.")
	case lost != nil && (in.Lines != nil || in.Place):
		return rest.Invalid("lines", fmt.Sprintf("%s: đã bị xóa hoặc không theo dõi tồn kho. Hãy bỏ khỏi đơn.", *lost))
	}
	return nil
}

// placed refuses to change what was ordered. The rest is about paper, and can still change.
func placed(ctx context.Context, tx pgx.Tx, id int64, in OrderFields) error {
	if in.SupplierID.Sent || in.ToLocationID.Sent || in.TaxIncluded.Sent || in.TaxInCost.Sent || in.Lines != nil || in.Charges != nil {
		return rest.Conflict("Đơn này đã đặt nên chỉ còn sửa được mã tham chiếu, ngày dự kiến, hạn thanh toán và ghi chú.")
	}
	if err := orderColumnsOf(in).Update(ctx, tx, "purchase_order", id); err != nil {
		return err
	}
	// The transfer shows the same reference and date.
	_, err := tx.Exec(ctx, `UPDATE stock_transfer t SET reference = o.reference, expected_on = o.expected_on FROM purchase_order o WHERE o.id = $1 AND t.purchase_order_id = o.id`, id)
	return err
}

// Register adds the purchasing routes.
func Register(api huma.API, pool *pgxpool.Pool, shop *store.Store) {
	registerSuppliers(api, pool)

	type listInput struct {
		rest.ListQuery
		Status     []string `query:"status,explode" enum:"draft,ordered,partial,received,cancelled"`
		SupplierID int64    `query:"supplierId" minimum:"0"`
	}
	activity.List(api, pool, "/v1/purchase-orders", "List purchase orders", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[OrderRow]], error) {
		return rest.Reply(rest.Find[OrderRow](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT ` + orderColumns + orderTables + `
				WHERE ` + rest.Found(`concat_ws(' ', '#PO' || o.id, o.reference, s.name)`) + `
				AND (cardinality(@status::text[]) = 0 OR t.status = ANY (@status)) AND (@supplier = 0 OR o.supplier_id = @supplier)`,
			Args: pgx.NamedArgs{"status": append([]string{}, in.Status...), "supplier": in.SupplierID},
			Sorts: map[string]string{"": "created_at", "createdAt": "created_at", "expectedOn": "expected_on", "total": "total",
				"supplier": rest.ByText("supplier")},
			PageFirst: true,
		}))
	}, auth.Needs(auth.PurchasesView))
	rest.Handle(api, http.MethodGet, "/v1/purchase-orders/{id}", "Get a purchase order", func(ctx context.Context, in *rest.ID) (*rest.Output[Order], error) {
		return rest.Reply(readOrder(ctx, pool, in.ID))
	}, auth.Needs(auth.PurchasesView))
	rest.Handle(api, http.MethodPost, "/v1/purchase-orders", "Write a purchase order", func(ctx context.Context, in *rest.Input[NewOrder]) (*rest.Output[Order], error) {
		if in.Body.Lines == nil {
			return nil, rest.Invalid("lines", "Thêm ít nhất một sản phẩm.")
		}
		var done int64
		err := pool.QueryRow(ctx, `SELECT id FROM purchase_order WHERE idempotency_key = $1`, in.Body.Key).Scan(&done)
		if err == nil {
			return rest.Reply(readOrder(ctx, pool, done))
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		return activity.Save(ctx, pool, "purchase-orders", 0, func(tx pgx.Tx) (int64, error) {
			c := orderColumnsOf(in.Body.OrderFields)
			c.Put("idempotency_key", in.Body.Key)
			c.Put("actor_id", auth.User(ctx).ID)
			id, err := c.Insert(ctx, tx, "purchase_order")
			if err != nil {
				return 0, err
			}
			if err := saveParts(ctx, tx, id, in.Body.OrderFields); err != nil || !in.Body.Place {
				return id, err
			}
			return id, shop.PlacePurchaseOrder(ctx, tx, id, auth.User(ctx).ID)
		}, readOrder)
	}, rest.Created, auth.Needs(auth.PurchasesEdit))
	rest.Handle(api, http.MethodPatch, "/v1/purchase-orders/{id}", "Change a purchase order, or place it", func(ctx context.Context, in *rest.Change[OrderFields]) (*rest.Output[Order], error) {
		return activity.Update(ctx, pool, "purchase-orders", "purchase_order", in.ID, in.Body.Seen, func(tx pgx.Tx) (int64, error) {
			var draft bool
			if err := tx.QueryRow(ctx, `SELECT ordered_at IS NULL FROM purchase_order WHERE id = $1`, in.ID).Scan(&draft); err != nil {
				return 0, err
			}
			if !draft {
				return in.ID, placed(ctx, tx, in.ID, in.Body)
			}
			if err := orderColumnsOf(in.Body).Update(ctx, tx, "purchase_order", in.ID); err != nil {
				return 0, err
			}
			if err := saveParts(ctx, tx, in.ID, in.Body); err != nil || !in.Body.Place {
				return in.ID, err
			}
			return in.ID, shop.PlacePurchaseOrder(ctx, tx, in.ID, auth.User(ctx).ID)
		}, readOrder)
	}, auth.Needs(auth.PurchasesEdit))
	rest.Handle(api, http.MethodDelete, "/v1/purchase-orders/{id}", "Delete a draft purchase order", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return activity.Delete(ctx, pool, "purchase-orders", in.ID, func(tx pgx.Tx) error {
			tag, err := tx.Exec(ctx, `DELETE FROM purchase_order WHERE id = $1 AND ordered_at IS NULL`, in.ID)
			if err == nil && tag.RowsAffected() == 0 {
				return rest.Conflict("Đơn này đã đặt nên không xóa được. Nếu hàng không về nữa, hãy ngừng chờ ở phiếu nhận hàng.")
			}
			return err
		}, readOrder)
	}, auth.Needs(auth.PurchasesEdit))

	type itemsInput struct {
		rest.ListQuery
		SupplierID int64 `query:"supplierId" minimum:"0"`
	}
	rest.Handle(api, http.MethodGet, "/v1/purchase-items", "Find products to order, those bought from the supplier before first", func(ctx context.Context, in *itemsInput) (*rest.Output[rest.Page[Item]], error) {
		return rest.Reply(rest.Find[Item](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT i.id, p.title AS product_title, v.title AS variant_title, coalesce(i.sku, '') AS sku,
				(SELECT coalesce(sum(on_hand), 0) FROM stock_level WHERE inventory_item_id = i.id) AS on_hand,
				(SELECT coalesce(sum(incoming), 0) FROM stock_level WHERE inventory_item_id = i.id) AS incoming,
				coalesce(b.supplier_sku, '') AS supplier_sku, coalesce(b.unit_cost, i.unit_cost) AS unit_cost, b.tax_rate_bps, b.tax_included
				FROM inventory_item i JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id
				LEFT JOIN supplier_item b ON b.inventory_item_id = i.id AND b.supplier_id = @supplier
				WHERE i.tracked AND p.status <> 'archived'
				AND (@q = '' OR strpos(search_text(concat_ws(' ', p.title, v.title, i.sku, b.supplier_sku)), search_text(@q)) > 0)`,
			Args:      pgx.NamedArgs{"supplier": in.SupplierID},
			Sorts:     map[string]string{"": "tax_rate_bps IS NULL, " + rest.ByText("product_title")},
			PageFirst: true,
		}))
	}, auth.Needs(auth.PurchasesEdit))
}
