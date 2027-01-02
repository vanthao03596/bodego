package inventory

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/activity"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// TransferRow is a transfer in the list.
type TransferRow struct {
	ID              int64      `json:"id"`
	From            *string    `json:"from" doc:"The location it left from. Null: from a supplier."`
	Supplier        *string    `json:"supplier" doc:"Null when it's from a location, or nobody said which supplier."`
	To              string     `json:"to"`
	PurchaseOrderID *int64     `json:"purchaseOrderId" doc:"The purchase order that brought it."`
	Reference       string     `json:"reference" doc:"For example the number of the invoice."`
	Status          string     `json:"status" enum:"draft,in_transit,received,cancelled"`
	ExpectedOn      *string    `json:"expectedOn" format:"date"`
	Quantity        int64      `json:"quantity"`
	Received        int64      `json:"received" doc:"Into stock. Can be more than quantity, when a supplier sent extra."`
	Rejected        int64      `json:"rejected" doc:"Arrived broken or wrong, and went into no stock."`
	Cancelled       int64      `json:"cancelled" doc:"Aren't coming."`
	CreatedAt       time.Time  `json:"createdAt"`
	ClosedAt        *time.Time `json:"closedAt"`
}

// Transfer is stock on its way to a location.
type Transfer struct {
	TransferRow
	FromLocationID *int64         `json:"fromLocationId"`
	ToLocationID   int64          `json:"toLocationId"`
	SupplierID     *int64         `json:"supplierId"`
	OrderID        *int64         `json:"orderId" doc:"The order that it brings products for. Its number is the reference."`
	Actor          *string        `json:"actor" doc:"Who entered it."`
	Lines          []TransferLine `json:"lines" nullable:"false" db:"-"`
	Receipts       []Receipt      `json:"receipts" nullable:"false" db:"-" doc:"What arrived when, the latest first."`
}

// TransferLine is one item in a transfer.
type TransferLine struct {
	ID              int64   `json:"id"`
	InventoryItemID int64   `json:"inventoryItemId"`
	ProductTitle    *string `json:"productTitle" doc:"Null when the product was deleted."`
	VariantTitle    *string `json:"variantTitle"`
	SKU             *string `json:"sku"`
	Quantity        int64   `json:"quantity"`
	Received        int64   `json:"received"`
	Rejected        int64   `json:"rejected"`
	Cancelled       int64   `json:"cancelled"`
	Remaining       int64   `json:"remaining" doc:"Still to come."`
}

// Receipt is one time that something of a transfer arrived, or was given up on.
type Receipt struct {
	ID        int64         `json:"id"`
	CreatedAt time.Time     `json:"createdAt"`
	Actor     *string       `json:"actor"`
	Lines     []ReceiptLine `json:"lines" nullable:"false"`
}

// ReceiptLine is what happened to one line then.
type ReceiptLine struct {
	LineID     int64  `json:"lineId"`
	Accepted   int64  `json:"accepted"`
	Rejected   int64  `json:"rejected"`
	Cancelled  int64  `json:"cancelled"`
	Note       string `json:"note"`
	CostBefore *int64 `json:"costBefore" doc:"What a unit cost the shop until then. Null when this didn't change it, or for people who may not see costs."`
	CostAfter  *int64 `json:"costAfter" doc:"The average of what was there and what arrived."`
}

// TransferFields are what a person enters.
type TransferFields struct {
	FromLocationID *int64 `json:"fromLocationId" minimum:"1" required:"false" doc:"Leave out for stock from a supplier."`
	SupplierID     *int64 `json:"supplierId" minimum:"1" required:"false" doc:"Only without fromLocationId."`
	ToLocationID   int64  `json:"toLocationId" minimum:"1"`
	Reference      string `json:"reference" maxLength:"200" required:"false"`
	ExpectedOn     string `json:"expectedOn" pattern:"^([0-9]{4}-[0-9]{2}-[0-9]{2})?$" required:"false"`
	Draft          bool   `json:"draft" required:"false" doc:"Nothing leaves yet, so no stock changes."`
	Items          []struct {
		InventoryItemID int64 `json:"inventoryItemId" minimum:"1"`
		Quantity        int64 `json:"quantity" minimum:"1" maximum:"1000000"`
	} `json:"items" minItems:"1" maxItems:"500" nullable:"false"`
	Seen rest.Seen `json:"seen,omitempty"`
}

// NewTransfer sends stock off, or prepares that.
type NewTransfer struct {
	Key string `json:"key" format:"uuid" doc:"Create one when the page opens. Sending it again changes nothing."`
	TransferFields
}

// Arrival records what came in.
type Arrival struct {
	Key        string `json:"key" format:"uuid"`
	AllowExtra bool   `json:"allowExtra" required:"false" doc:"Take in more than was ordered. Only from a supplier."`
	Items      []struct {
		LineID   int64  `json:"lineId" minimum:"1"`
		Quantity int64  `json:"quantity" minimum:"0" maximum:"1000000" doc:"Into stock."`
		Rejected int64  `json:"rejected" minimum:"0" maximum:"1000000" required:"false" doc:"Broken or wrong."`
		Note     string `json:"note" maxLength:"200" required:"false" doc:"For example what was wrong with them."`
	} `json:"items" minItems:"1" maxItems:"500" nullable:"false"`
}

const transferColumns = `t.id, a.name AS "from", s.name AS supplier, b.name AS "to", t.purchase_order_id, t.reference, t.status,
	to_char(t.expected_on, 'YYYY-MM-DD') AS expected_on, x.*, t.created_at, t.closed_at`

const transferTables = ` FROM stock_transfer t LEFT JOIN location a ON a.id = t.from_location_id JOIN location b ON b.id = t.to_location_id
	LEFT JOIN supplier s ON s.id = t.supplier_id
	CROSS JOIN LATERAL (SELECT coalesce(sum(quantity), 0) AS quantity, coalesce(sum(received), 0) AS received, coalesce(sum(rejected), 0) AS rejected,
	                    coalesce(sum(cancelled), 0) AS cancelled FROM stock_transfer_line l WHERE l.transfer_id = t.id) x`

func readTransfer(ctx context.Context, db rest.DB, id int64) (Transfer, error) {
	t, err := rest.Row[Transfer](ctx, db, `SELECT `+transferColumns+`, t.from_location_id, t.to_location_id, t.supplier_id, t.order_id,
		(SELECT name FROM users WHERE id = t.actor_id) AS actor`+transferTables+` WHERE t.id = $1`, id)
	if err != nil {
		return t, err
	}
	t.Lines, err = rest.Rows[TransferLine](ctx, db, `
		SELECT l.id, l.inventory_item_id, p.title AS product_title, v.title AS variant_title, i.sku, l.quantity, l.received, l.rejected, l.cancelled, l.remaining
		FROM stock_transfer_line l JOIN inventory_item i ON i.id = l.inventory_item_id
		LEFT JOIN product_variant v ON v.inventory_item_id = i.id LEFT JOIN product p ON p.id = v.product_id
		WHERE l.transfer_id = $1 ORDER BY l.id`, id)
	if err != nil {
		return t, err
	}
	t.Receipts, err = rest.Rows[Receipt](ctx, db, `
		SELECT r.id, r.created_at, (SELECT name FROM users WHERE id = r.actor_id) AS actor,
		       (SELECT json_agg(json_build_object('lineId', l.line_id, 'accepted', l.accepted, 'rejected', l.rejected, 'cancelled', l.cancelled, 'note', l.note,
		                'costBefore', CASE WHEN $2 AND l.cost_before IS DISTINCT FROM l.cost_after THEN l.cost_before END,
		                'costAfter', CASE WHEN $2 AND l.cost_before IS DISTINCT FROM l.cost_after THEN l.cost_after END) ORDER BY l.line_id)
		        FROM transfer_receipt_line l WHERE l.receipt_id = r.id) AS lines
		FROM transfer_receipt r WHERE r.transfer_id = $1 ORDER BY r.id DESC`, id, auth.Can(ctx, auth.CostsView))
	return t, err
}

// checked turns what a person entered into a transfer.
func checked(in TransferFields) (store.Transfer, error) {
	t := store.Transfer{ToLocationID: in.ToLocationID, Reference: in.Reference, ExpectedOn: in.ExpectedOn, Draft: in.Draft}
	if in.FromLocationID != nil {
		t.FromLocationID = *in.FromLocationID
	}
	if in.SupplierID != nil {
		t.SupplierID = *in.SupplierID
	}
	if t.FromLocationID == t.ToLocationID {
		return t, rest.Invalid("toLocationId", msg.ChooseAnotherLocation())
	}
	if t.FromLocationID != 0 && t.SupplierID != 0 {
		return t, rest.Invalid("supplierId", msg.TransferCantHaveSupplier())
	}
	if _, err := time.Parse(time.DateOnly, t.ExpectedOn); err != nil && t.ExpectedOn != "" {
		return t, rest.Invalid("expectedOn", msg.EnterDate())
	}
	seen := map[int64]bool{}
	for _, item := range in.Items {
		if seen[item.InventoryItemID] {
			return t, rest.Invalid("items", msg.ProductTwiceInList())
		}
		seen[item.InventoryItemID] = true
		t.Items = append(t.Items, store.TransferItem(item))
	}
	return t, nil
}

func registerTransfers(api huma.API, pool *pgxpool.Pool, shop *store.Store) {
	type listInput struct {
		rest.ListQuery
		Status string `query:"status" enum:"draft,in_transit,received,cancelled"`
	}
	activity.List(api, pool, "/v1/transfers", "List stock transfers", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[TransferRow]], error) {
		return rest.Reply(rest.Find[TransferRow](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT ` + transferColumns + transferTables + `
				WHERE ` + rest.Found(`concat_ws(' ', t.reference, a.name, b.name, s.name, '#PO' || t.purchase_order_id)`) + `
				AND (@status = '' OR t.status = @status)`,
			Args:  pgx.NamedArgs{"status": in.Status},
			Sorts: map[string]string{"": "created_at", "createdAt": "created_at", "expectedOn": "expected_on"},
		}))
	}, auth.Needs(auth.InventoryView))
	rest.Handle(api, http.MethodGet, "/v1/transfers/{id}", "Get a stock transfer", func(ctx context.Context, in *rest.ID) (*rest.Output[Transfer], error) {
		return rest.Reply(readTransfer(ctx, pool, in.ID))
	}, auth.Needs(auth.InventoryView))
	rest.Handle(api, http.MethodPost, "/v1/transfers", "Move stock to a location", func(ctx context.Context, in *rest.Input[NewTransfer]) (*rest.Output[Transfer], error) {
		t, err := checked(in.Body.TransferFields)
		if err != nil {
			return nil, err
		}
		id, err := shop.CreateTransfer(ctx, in.Body.Key, t, auth.User(ctx).ID)
		if err != nil {
			return nil, err
		}
		return rest.Reply(readTransfer(ctx, pool, id))
	}, rest.Created, auth.Needs(auth.InventoryTransfer))
	rest.Handle(api, http.MethodPatch, "/v1/transfers/{id}", "Write a draft transfer again, and send it off unless it stays a draft", func(ctx context.Context, in *rest.Change[TransferFields]) (*rest.Output[Transfer], error) {
		t, err := checked(in.Body)
		if err != nil {
			return nil, err
		}
		if err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			if err := activity.Unchanged(ctx, tx, "stock_transfer", in.ID, in.Body.Seen, readTransfer); err != nil {
				return err
			}
			return shop.ChangeTransfer(ctx, tx, in.ID, t, auth.User(ctx).ID)
		}); err != nil {
			return nil, err
		}
		return rest.Reply(readTransfer(ctx, pool, in.ID))
	}, auth.Needs(auth.InventoryTransfer))
	rest.Handle(api, http.MethodDelete, "/v1/transfers/{id}", "Delete a draft transfer", func(ctx context.Context, in *rest.ID) (*struct{}, error) {
		return nil, shop.DeleteTransfer(ctx, in.ID)
	}, auth.Needs(auth.InventoryTransfer))
	rest.Handle(api, http.MethodPost, "/v1/transfers/{id}/receive", "Take in stock that arrived", func(ctx context.Context, in *rest.Change[Arrival]) (*rest.Output[Transfer], error) {
		var items []store.ArrivedItem
		for _, item := range in.Body.Items {
			// Only one of the two carries the note, or it would be there twice.
			note := item.Note
			if item.Rejected > 0 {
				items = append(items, store.ArrivedItem{LineID: item.LineID, Quantity: item.Rejected, Action: "reject", Note: note})
				note = ""
			}
			if item.Quantity > 0 {
				items = append(items, store.ArrivedItem{LineID: item.LineID, Quantity: item.Quantity, Action: "accept", Note: note})
			}
		}
		if len(items) == 0 {
			return nil, rest.Invalid("items", msg.EnterReceivedQuantity())
		}
		if err := shop.ReceiveTransfer(ctx, in.Body.Key, in.ID, items, in.Body.AllowExtra, auth.User(ctx).ID); err != nil {
			return nil, err
		}
		return rest.Reply(readTransfer(ctx, pool, in.ID))
	}, auth.Needs(auth.InventoryTransfer))
	rest.Handle(api, http.MethodPost, "/v1/transfers/{id}/cancel", "Stop waiting for the rest of a transfer", func(ctx context.Context, in *rest.ID) (*rest.Output[Transfer], error) {
		if err := shop.CancelTransfer(ctx, in.ID, auth.User(ctx).ID); err != nil {
			return nil, err
		}
		return rest.Reply(readTransfer(ctx, pool, in.ID))
	}, auth.Needs(auth.InventoryTransfer))
}
