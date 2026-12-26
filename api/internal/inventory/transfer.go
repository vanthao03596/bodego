package inventory

import (
	"context"
	"net/http"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/tanstack-admin/api/internal/activity"
	"github.com/vanthao03596/tanstack-admin/api/internal/auth"
	"github.com/vanthao03596/tanstack-admin/api/internal/rest"
	"github.com/vanthao03596/tanstack-admin/api/internal/store"
)

// TransferRow is a transfer in the list.
type TransferRow struct {
	ID         int64      `json:"id"`
	From       *string    `json:"from" doc:"The location it left from. Null: from a supplier."`
	To         string     `json:"to"`
	Reference  string     `json:"reference" doc:"For example the supplier or the invoice number."`
	Status     string     `json:"status" enum:"in_transit,received,cancelled"`
	ExpectedOn *string    `json:"expectedOn" format:"date"`
	Quantity   int64      `json:"quantity"`
	Received   int64      `json:"received"`
	CreatedAt  time.Time  `json:"createdAt"`
	ClosedAt   *time.Time `json:"closedAt"`
}

// Transfer is stock on its way to a location.
type Transfer struct {
	TransferRow
	Actor *string        `json:"actor" doc:"Who entered it."`
	Lines []TransferLine `json:"lines" nullable:"false" db:"-"`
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
}

// NewTransfer sends stock off.
type NewTransfer struct {
	Key            string `json:"key" format:"uuid" doc:"Create one when the page opens. Sending it again changes nothing."`
	FromLocationID *int64 `json:"fromLocationId" minimum:"1" required:"false" doc:"Leave out for stock from a supplier."`
	ToLocationID   int64  `json:"toLocationId" minimum:"1"`
	Reference      string `json:"reference" maxLength:"200" required:"false"`
	ExpectedOn     string `json:"expectedOn" pattern:"^([0-9]{4}-[0-9]{2}-[0-9]{2})?$" required:"false"`
	Items          []struct {
		InventoryItemID int64 `json:"inventoryItemId" minimum:"1"`
		Quantity        int64 `json:"quantity" minimum:"1" maximum:"1000000"`
	} `json:"items" minItems:"1" maxItems:"500" nullable:"false"`
}

// Arrival records what came in.
type Arrival struct {
	Key   string `json:"key" format:"uuid"`
	Items []struct {
		LineID   int64 `json:"lineId" minimum:"1"`
		Quantity int64 `json:"quantity" minimum:"1" maximum:"1000000"`
	} `json:"items" minItems:"1" maxItems:"500" nullable:"false"`
}

const transferColumns = `t.id, a.name AS "from", b.name AS "to", t.reference, t.status, to_char(t.expected_on, 'YYYY-MM-DD') AS expected_on,
	(SELECT sum(quantity) FROM stock_transfer_line l WHERE l.transfer_id = t.id) AS quantity,
	(SELECT sum(received) FROM stock_transfer_line l WHERE l.transfer_id = t.id) AS received, t.created_at, t.closed_at`

const transferTables = ` FROM stock_transfer t LEFT JOIN location a ON a.id = t.from_location_id JOIN location b ON b.id = t.to_location_id`

func readTransfer(ctx context.Context, db rest.DB, id int64) (Transfer, error) {
	t, err := rest.Row[Transfer](ctx, db, `SELECT `+transferColumns+`, (SELECT name FROM users WHERE id = t.actor_id) AS actor`+transferTables+` WHERE t.id = $1`, id)
	if err != nil {
		return t, err
	}
	t.Lines, err = rest.Rows[TransferLine](ctx, db, `
		SELECT l.id, l.inventory_item_id, p.title AS product_title, v.title AS variant_title, i.sku, l.quantity, l.received
		FROM stock_transfer_line l JOIN inventory_item i ON i.id = l.inventory_item_id
		LEFT JOIN product_variant v ON v.inventory_item_id = i.id LEFT JOIN product p ON p.id = v.product_id
		WHERE l.transfer_id = $1 ORDER BY l.id`, id)
	return t, err
}

func registerTransfers(api huma.API, pool *pgxpool.Pool, shop *store.Store) {
	type listInput struct {
		rest.ListQuery
		Status string `query:"status" enum:"in_transit,received,cancelled"`
	}
	activity.List(api, pool, "/v1/transfers", "List stock transfers", func(ctx context.Context, in *listInput) (*rest.Output[rest.Page[TransferRow]], error) {
		return rest.Reply(rest.Find[TransferRow](ctx, pool, in.ListQuery, rest.List{
			SQL: `SELECT ` + transferColumns + transferTables + `
				WHERE strpos(search_text(concat_ws(' ', t.reference, a.name, b.name)), search_text(@q)) > 0 AND (@status = '' OR t.status = @status)`,
			Args:  pgx.NamedArgs{"status": in.Status},
			Sorts: map[string]string{"": "created_at", "createdAt": "created_at", "expectedOn": "expected_on"},
		}))
	}, auth.Needs(auth.InventoryView))
	rest.Handle(api, http.MethodGet, "/v1/transfers/{id}", "Get a stock transfer", func(ctx context.Context, in *rest.ID) (*rest.Output[Transfer], error) {
		return rest.Reply(readTransfer(ctx, pool, in.ID))
	}, auth.Needs(auth.InventoryView))
	rest.Handle(api, http.MethodPost, "/v1/transfers", "Move stock to a location", func(ctx context.Context, in *rest.Input[NewTransfer]) (*rest.Output[Transfer], error) {
		t := store.Transfer{ToLocationID: in.Body.ToLocationID, Reference: in.Body.Reference, ExpectedOn: in.Body.ExpectedOn}
		if in.Body.FromLocationID != nil {
			t.FromLocationID = *in.Body.FromLocationID
		}
		if t.FromLocationID == t.ToLocationID {
			return nil, rest.Invalid("toLocationId", "Chọn địa điểm khác với nơi gửi.")
		}
		if _, err := time.Parse(time.DateOnly, t.ExpectedOn); err != nil && t.ExpectedOn != "" {
			return nil, rest.Invalid("expectedOn", "Nhập ngày.")
		}
		seen := map[int64]bool{}
		for _, item := range in.Body.Items {
			if seen[item.InventoryItemID] {
				return nil, rest.Invalid("items", "Một sản phẩm có hai lần trong danh sách.")
			}
			seen[item.InventoryItemID] = true
			t.Items = append(t.Items, store.TransferItem(item))
		}
		id, err := shop.CreateTransfer(ctx, in.Body.Key, t, auth.User(ctx).ID)
		if err != nil {
			return nil, err
		}
		return rest.Reply(readTransfer(ctx, pool, id))
	}, rest.Created, auth.Needs(auth.InventoryTransfer))
	rest.Handle(api, http.MethodPost, "/v1/transfers/{id}/receive", "Take in stock that arrived", func(ctx context.Context, in *rest.Change[Arrival]) (*rest.Output[Transfer], error) {
		items := make([]store.ArrivedItem, len(in.Body.Items))
		for i, item := range in.Body.Items {
			items[i] = store.ArrivedItem(item)
		}
		if err := shop.ReceiveTransfer(ctx, in.Body.Key, in.ID, items, auth.User(ctx).ID); err != nil {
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
