package ghn

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/auth"
	"github.com/vanthao03596/bodego/api/internal/order"
	"github.com/vanthao03596/bodego/api/internal/phone"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
)

// carrier is what parcels say, as staff type it for others.
const carrier = "GHN"

// Parcel is what GHN has to know about one, besides where it goes.
type Parcel struct {
	Defaults
	Weight    int64  `json:"weight" minimum:"1" maximum:"50000" doc:"In grams."`
	COD       int64  `json:"cod" minimum:"0" maximum:"50000000" doc:"What the courier collects from the customer."`
	Insurance int64  `json:"insurance" minimum:"0" maximum:"5000000" doc:"What GHN pays at most when it loses the parcel. It can cost extra."`
	Note      string `json:"note" maxLength:"500" required:"false" doc:"For the courier."`
	WardID    int64  `json:"wardId" minimum:"0" required:"false" doc:"The ward in GHN's list, for an address that isn't there by its name. It's remembered."`
}

// Contents are products that haven't shipped yet, or a parcel that has no waybill.
type Contents struct {
	FulfillmentOrderID int64                 `json:"fulfillmentOrderId" minimum:"0" required:"false"`
	Items              []order.UnshippedItem `json:"items" maxItems:"500" required:"false"`
	FulfillmentID      int64                 `json:"fulfillmentId" minimum:"0" required:"false" doc:"Instead of the two others."`
}

// Preview asks what a parcel would cost.
type Preview struct {
	Contents
	Parcel Parcel `json:"parcel"`
}

// Booking has GHN pick a parcel up.
type Booking struct {
	order.Once
	Preview
}

// Quote is what GHN says about a parcel before it's booked.
type Quote struct {
	Fee        int64      `json:"fee" doc:"What GHN charges the shop."`
	ExpectedAt *time.Time `json:"expectedAt" doc:"When it should arrive."`
}

// Weight is that of one product in the order.
type Weight struct {
	LineID int64 `json:"lineId"`
	Weight int64 `json:"weight" doc:"In grams. Zero if the shop hasn't entered it."`
}

// Options say how GHN can deliver an order.
type Options struct {
	Usable    bool     `json:"usable" doc:"The shop has connected GHN, and the order goes to an address in Vietnam and is paid in VND. If not, the rest is empty."`
	Test      bool     `json:"test"`
	Ward      *Ward    `json:"ward" doc:"Where the address is in GHN's list. Null when staff have to choose."`
	ByName    bool     `json:"byName" doc:"GHN has the ward by its name. Otherwise staff chose it, and can choose another."`
	Wards     []Ward   `json:"wards" nullable:"false" doc:"What they can choose from. Empty with byName, or if GHN doesn't know the province."`
	Locations []int64  `json:"locations" nullable:"false" doc:"Where GHN picks up."`
	Weights   []Weight `json:"weights" nullable:"false"`
	Defaults  Defaults `json:"defaults"`
}

// destination is what an order says about where it goes.
type destination struct {
	Number    string
	Phone     string
	Currency  string
	ShipTo    address.Address
	Cancelled bool
}

func (d destination) usable() bool { return d.Currency == "VND" && d.ShipTo.Country == "VN" }

func (s *Service) destination(ctx context.Context, id int64) (destination, error) {
	return rest.Row[destination](ctx, s.pool, `SELECT number, coalesce(nullif(shipping_address->>'phone', ''), phone, '') AS phone, currency, coalesce(shipping_address, '{}') AS ship_to,
		cancelled_at IS NOT NULL AS cancelled FROM orders WHERE id = $1`, id)
}

func (s *Service) options(ctx context.Context, id int64) (Options, error) {
	out := Options{Wards: []Ward{}, Locations: []int64{}, Weights: []Weight{}}
	to, err := s.destination(ctx, id)
	if err != nil {
		return out, err
	}
	account, err := s.read(ctx, s.pool, only)
	if err != nil || !account.Connected || !to.usable() {
		return out, err
	}
	place, err := find(ctx, s.pool, to.ShipTo)
	if err != nil {
		return out, err
	}
	out.Usable, out.Test, out.Defaults, out.Ward, out.ByName = true, account.Test, account.Defaults, place.Ward, place.ByName
	if !place.ByName {
		out.Wards = place.Others
	}
	for _, p := range account.Pickups {
		out.Locations = append(out.Locations, p.LocationID)
	}
	out.Weights, err = rest.Rows[Weight](ctx, s.pool, `SELECT l.id AS line_id, coalesce(i.weight_g, 0)::bigint AS weight FROM order_line l LEFT JOIN inventory_item i ON i.id = l.inventory_item_id WHERE l.order_id = $1 ORDER BY l.id`, id)
	return out, err
}

// contents is what's in a parcel and where it leaves from.
type contents struct {
	Location string
	ShopID   *int64
	Products []string
	Sent     bool // It has shipped before, or isn't delivered by anyone.
}

func (s *Service) contents(ctx context.Context, id int64, in Contents) (contents, error) {
	if in.FulfillmentID != 0 {
		return rest.Row[contents](ctx, s.pool, `
			SELECT min(l.name) AS location, min(p.shop_id) AS shop_id, array_agg(concat_ws(' ', ol.title, ol.variant_title) || ' x' || fl.quantity ORDER BY ol.id) AS products,
			       f.delivery_status <> 'in_transit' OR min(fo.delivery_method) <> 'shipping' OR EXISTS (SELECT 1 FROM ghn_waybill w WHERE w.fulfillment_id = f.id AND w.cancelled_at IS NULL) AS sent
			FROM fulfillment f JOIN fulfillment_line fl ON fl.fulfillment_id = f.id JOIN fulfillment_order_line x ON x.id = fl.fulfillment_order_line_id
			JOIN order_line ol ON ol.id = x.order_line_id JOIN fulfillment_order fo ON fo.id = x.fulfillment_order_id JOIN location l ON l.id = fo.location_id
			LEFT JOIN ghn_pickup p ON p.location_id = fo.location_id
			WHERE f.id = $1 AND f.order_id = $2 GROUP BY f.id`, in.FulfillmentID, id)
	}
	lines, quantities := make([]int64, len(in.Items)), make([]int64, len(in.Items))
	for i, item := range in.Items {
		lines[i], quantities[i] = item.FulfillmentOrderLineID, item.Quantity
	}
	return rest.Row[contents](ctx, s.pool, `
		SELECT l.name AS location, p.shop_id, array_agg(concat_ws(' ', ol.title, ol.variant_title) || ' x' || w.quantity ORDER BY ol.id) AS products,
		       fo.delivery_method <> 'shipping' OR bool_or(w.quantity > x.remaining_quantity) AS sent
		FROM fulfillment_order fo JOIN location l ON l.id = fo.location_id LEFT JOIN ghn_pickup p ON p.location_id = fo.location_id
		JOIN fulfillment_order_line x ON x.fulfillment_order_id = fo.id JOIN unnest($3::bigint[], $4::bigint[]) AS w (id, quantity) ON w.id = x.id
		JOIN order_line ol ON ol.id = x.order_line_id
		WHERE fo.id = $1 AND fo.order_id = $2 GROUP BY fo.id, l.name, p.shop_id`, in.FulfillmentOrderID, id, lines, quantities)
}

// request writes down for GHN what a waybill needs, and says where the parcel leaves from.
func (s *Service) request(ctx context.Context, id int64, in Preview) (shop int64, out orderRequest, err error) {
	to, err := s.destination(ctx, id)
	if err != nil {
		return 0, out, err
	}
	what, err := s.contents(ctx, id, in.Contents)
	switch {
	case err != nil:
		return 0, out, err
	case to.Cancelled:
		return 0, out, &store.OrderError{Code: "ORDER_CANCELLED"}
	case !to.usable():
		return 0, out, rest.Conflict(msg.GhnOnlyInVietnam())
	case what.Sent:
		return 0, out, rest.Conflict(msg.ParcelAlreadyShipped())
	case what.ShopID == nil:
		return 0, out, rest.Conflict(msg.LocationHasNoGhnPickup(what.Location))
	}
	place, err := find(ctx, s.pool, to.ShipTo)
	if err != nil {
		return 0, out, err
	}
	ward := place.Ward
	if in.Parcel.WardID != 0 && !place.ByName {
		ward = byID(place.Others, in.Parcel.WardID)
	}
	if ward == nil {
		return 0, out, rest.Invalid("parcel.wardId", msg.ChooseGhnWard())
	}
	p := in.Parcel
	out = orderRequest{
		ToName: to.ShipTo.FullName(), ToPhone: strings.ReplaceAll(phone.Format(to.Phone, "VN"), " ", ""),
		ToAddress:  strings.Join(filled(to.ShipTo.Address1, to.ShipTo.Address2, ward.Name, ward.Province), ", "),
		ToWardName: ward.Name, ToProvinceName: ward.Province, IsNewToAddress: true,
		Content: cut(strings.Join(what.Products, ", "), 1000), Weight: p.Weight, Length: p.Length, Width: p.Width, Height: p.Height,
		ServiceType: light, PaymentType: shopPay, Inspection: p.Inspection, Note: strings.TrimSpace(p.Note), COD: p.COD, Insurance: p.Insurance,
	}
	if p.Weight >= heavyFrom {
		out.ServiceType = heavy
		out.Items = []requestItem{{cut(out.Content, 200), 1, p.Weight, p.Length, p.Width, p.Height}}
	}
	return *what.ShopID, out, nil
}

func filled(parts ...string) (list []string) {
	for _, part := range parts {
		if part = strings.TrimSpace(part); part != "" {
			list = append(list, part)
		}
	}
	return list
}

func cut(text string, most int) string {
	if utf8.RuneCountInString(text) <= most {
		return text
	}
	return string([]rune(text)[:most-1]) + "…"
}

func (s *Service) preview(ctx context.Context, id int64, in Preview) (Quote, error) {
	shop, request, err := s.request(ctx, id, in)
	if err != nil {
		return Quote{}, err
	}
	c, _, err := s.connected(ctx)
	if err != nil {
		return Quote{}, explain(ctx, err)
	}
	answer, err := c.preview(ctx, shop, request)
	if err != nil {
		return Quote{}, explain(ctx, err)
	}
	return Quote{int64(answer.Fee), answer.Expected.Time}, nil
}

// book makes the waybill first, and then records it. The other way around, everything else that ships would wait for
// GHN's answer. With the same key GHN returns the same waybill, so pressing again after an error makes no second one.
func (s *Service) book(ctx context.Context, id int64, in Booking) error {
	var booked bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM fulfillment WHERE order_id = $1 AND idempotency_key = $2)`, id, in.Key).Scan(&booked)
	if err != nil || booked {
		return err
	}
	shop, request, err := s.request(ctx, id, in.Preview)
	if err != nil {
		return err
	}
	c, test, err := s.connected(ctx)
	if err != nil {
		return explain(ctx, err)
	}
	// Someone who closes the page now would leave a waybill at GHN that the shop doesn't have.
	ctx, stop := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
	defer stop()
	if request.ClientCode, err = s.clientCode(ctx, id, in.Key); err != nil {
		return err
	}
	answer, err := c.create(ctx, shop, request)
	if err != nil {
		return explain(ctx, err)
	}
	record := func(ctx context.Context, tx pgx.Tx, fulfillment int64) error {
		return s.record(ctx, tx, id, fulfillment, waybill{Code: answer.Code, ShopID: shop, Test: test, COD: in.Parcel.COD, Fee: int64(answer.Fee), ExpectedAt: answer.Expected.Time}, in.Parcel.WardID)
	}
	if in.FulfillmentID != 0 {
		err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			if err := record(ctx, tx, in.FulfillmentID); err != nil {
				return err
			}
			return event(ctx, tx, waybill{Code: answer.Code, FulfillmentID: in.FulfillmentID}, "order_waybill_created", auth.User(ctx).ID)
		})
	} else {
		items := make([]store.Item, len(in.Items))
		for i, item := range in.Items {
			items[i] = store.Item(item)
		}
		_, err = s.shop.Fulfill(ctx, in.Key, store.Shipment{
			FulfillmentOrderID: in.FulfillmentOrderID, Items: items, Carrier: carrier, TrackingNumber: answer.Code, Also: record,
		}, auth.User(ctx).ID)
	}
	if err != nil {
		s.giveUp(ctx, c, shop, answer.Code)
	}
	return err
}

// giveUp cancels a waybill that couldn't be recorded: someone else shipped the products in the meantime.
func (s *Service) giveUp(ctx context.Context, c *client, shop int64, code string) {
	var kept bool // A second press of the button can have recorded it.
	err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM ghn_waybill WHERE code = $1)`, code).Scan(&kept)
	if err == nil && !kept {
		err = c.cancel(ctx, shop, code)
	}
	if err != nil {
		slog.ErrorContext(ctx, "GHN has a waybill that the shop doesn't: cancel it there", "code", code, "err", err)
	}
}

// clientCode is what the shop calls a waybill at GHN. Its start helps people to find the order.
func (s *Service) clientCode(ctx context.Context, id int64, key string) (code string, err error) {
	err = s.pool.QueryRow(ctx, `SELECT ltrim(number, '#') FROM orders WHERE id = $1`, id).Scan(&code)
	return code + "-" + strings.ToLower(key)[:8], err
}

type waybill struct {
	Code          string
	FulfillmentID int64
	OrderID       int64
	ShopID        int64
	Test          bool
	Status        string
	COD           int64
	Fee           int64
	ExpectedAt    *time.Time
}

// record keeps what GHN answered. The first check comes soon: a waybill that GHN made for an earlier press of the same
// button may be cancelled by now.
func (s *Service) record(ctx context.Context, tx pgx.Tx, id, fulfillment int64, w waybill, ward int64) error {
	if _, err := tx.Exec(ctx, `INSERT INTO ghn_waybill (code, fulfillment_id, shop_id, test, status, cod, fee, expected_at, check_at)
		VALUES ($1, $2, $3, $4, 'ready_to_pick', $5, $6, $7, now() + interval '1 minute') ON CONFLICT (code) DO NOTHING`,
		w.Code, fulfillment, w.ShopID, w.Test, w.COD, w.Fee, w.ExpectedAt); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE fulfillment SET carrier = $2, tracking_number = $3 WHERE id = $1`, fulfillment, carrier, w.Code); err != nil {
		return err
	}
	if ward == 0 {
		return nil
	}
	to, err := s.destination(ctx, id)
	if err != nil {
		return err
	}
	return remember(ctx, tx, to.ShipTo, ward)
}

// event writes on the order what happened to a waybill. actor is 0 when GHN did it.
func event(ctx context.Context, tx pgx.Tx, w waybill, kind string, actor int64) error {
	_, err := tx.Exec(ctx, `INSERT INTO order_event (order_id, type, actor_id, payload)
		SELECT order_id, $2, nullif($3::bigint, 0), jsonb_build_object('fulfillment', name, 'tracking_number', $4::text, 'status', $5::text) FROM fulfillment WHERE id = $1`,
		w.FulfillmentID, kind, actor, w.Code, w.Status)
	return err
}

const waybillColumns = `w.code, w.fulfillment_id, f.order_id, w.shop_id, w.test, w.status, w.cod, w.fee, w.expected_at FROM ghn_waybill w JOIN fulfillment f ON f.id = w.fulfillment_id`

// of returns the waybill of an order, and who to talk to about it.
func (s *Service) of(ctx context.Context, id int64, code string) (w waybill, c *client, err error) {
	if w, err = rest.Row[waybill](ctx, s.pool, `SELECT `+waybillColumns+` WHERE f.order_id = $1 AND w.code = $2 AND w.cancelled_at IS NULL`, id, code); err != nil {
		return w, nil, err
	}
	c, test, err := s.connected(ctx)
	if err == nil && test != w.Test {
		err = errNotConnected
	}
	if err != nil {
		return w, nil, explain(ctx, err)
	}
	return w, c, nil
}

func (s *Service) cancel(ctx context.Context, id int64, code string) error {
	w, c, err := s.of(ctx, id, code)
	if err != nil {
		return err
	}
	if err := c.cancel(ctx, w.ShopID, code); err != nil {
		var r *refused
		if errors.As(err, &r) && r.Status == http.StatusConflict {
			_ = s.recheck(ctx, code) // It isn't where the shop thinks it is.
			return rest.Conflict(msg.GhnCantCancel())
		}
		return explain(ctx, err)
	}
	return s.cancelled(ctx, w, auth.User(ctx).ID)
}

// cancelled takes the number off a parcel, which can get another waybill then.
func (s *Service) cancelled(ctx context.Context, w waybill, actor int64) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		err := rest.Changed(tx.Exec(ctx, `UPDATE ghn_waybill SET status = 'cancel', cancelled_at = now(), check_at = NULL WHERE code = $1 AND cancelled_at IS NULL`, w.Code))
		if errors.Is(err, pgx.ErrNoRows) { // Someone was faster.
			return nil
		}
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE fulfillment SET tracking_number = NULL WHERE id = $1 AND tracking_number = $2`, w.FulfillmentID, w.Code); err != nil {
			return err
		}
		return event(ctx, tx, w, "order_waybill_cancelled", actor)
	})
}

func (s *Service) registerWaybills(api huma.API) {
	ship := auth.Needs(auth.OrdersShip)
	rest.Handle(api, http.MethodGet, "/v1/orders/{id}/ghn", "Get how GHN can deliver an order", func(ctx context.Context, in *rest.ID) (*rest.Output[Options], error) {
		return rest.Reply(s.options(ctx, in.ID))
	}, ship)
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/ghn/preview", "Ask GHN what a parcel would cost", func(ctx context.Context, in *rest.Change[Preview]) (*rest.Output[Quote], error) {
		return rest.Reply(s.preview(ctx, in.ID, in.Body))
	}, ship)
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/ghn", "Have GHN pick up a parcel, and ship its products", func(ctx context.Context, in *rest.Change[Booking]) (*rest.Output[order.Order], error) {
		if err := s.book(ctx, in.ID, in.Body); err != nil {
			return nil, err
		}
		return rest.Reply(order.Read(ctx, s.pool, in.ID))
	}, ship)
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/ghn/{code}/cancel", "Cancel a waybill at GHN", func(ctx context.Context, in *struct {
		ID   int64  `path:"id" minimum:"1"`
		Code string `path:"code" maxLength:"100"`
	}) (*rest.Output[order.Order], error) {
		if err := s.cancel(ctx, in.ID, in.Code); err != nil {
			return nil, err
		}
		return rest.Reply(order.Read(ctx, s.pool, in.ID))
	}, ship)
	type page struct {
		URL string `json:"url" doc:"It works for half an hour."`
	}
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/ghn/{code}/label", "Get the address to print a label from", func(ctx context.Context, in *struct {
		ID   int64  `path:"id" minimum:"1"`
		Code string `path:"code" maxLength:"100"`
		Body struct {
			Size string `json:"size" enum:"a5,80x80,52x70"`
		}
	}) (*rest.Output[page], error) {
		w, c, err := s.of(ctx, in.ID, in.Code)
		if err != nil {
			return nil, err
		}
		url, err := c.label(ctx, w.ShopID, w.Code, in.Body.Size)
		if err != nil {
			return nil, explain(ctx, err)
		}
		return rest.Reply(page{url}, nil)
	}, ship)
}

// Register adds the routes for the settings, for orders and for what GHN reports.
func (s *Service) Register(mux *http.ServeMux, api huma.API) {
	s.registerConnection(api)
	s.registerWaybills(api)
	mux.HandleFunc("POST "+reportPath, s.report)
}
