package carrier

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"time"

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

// Parcel is what a carrier has to know about one, besides where it goes.
type Parcel struct {
	Defaults
	Transport string `json:"transport" enum:"road,fly" required:"false" doc:"For carriers with asksForTransport. By road if it's empty."`
	Weight    int64  `json:"weight" minimum:"1" maximum:"50000" doc:"In grams."`
	COD       int64  `json:"cod" minimum:"0" maximum:"50000000" doc:"What the courier collects from the customer."`
	Insurance int64  `json:"insurance" minimum:"0" maximum:"100000000" doc:"What the carrier pays at most when it loses the parcel. It can cost extra."`
	Note      string `json:"note" maxLength:"500" required:"false" doc:"For the courier."`
	WardID    int64  `json:"wardId" minimum:"0" required:"false" doc:"The ward in the carrier's list, for an address that isn't there by its name. It's remembered."`
}

// Contents are products that haven't shipped yet, or a parcel that has no waybill.
type Contents struct {
	FulfillmentOrderID int64                 `json:"fulfillmentOrderId" minimum:"0" required:"false"`
	Items              []order.UnshippedItem `json:"items" maxItems:"500" required:"false"`
	FulfillmentID      int64                 `json:"fulfillmentId" minimum:"0" required:"false" doc:"Instead of the two others."`
}

// Preview asks what a parcel would cost.
type Preview struct {
	Carrier string `json:"carrier" maxLength:"40"`
	Contents
	Parcel Parcel `json:"parcel"`
}

// Booking has a carrier pick a parcel up.
type Booking struct {
	order.Once
	Preview
}

// Weight is that of one product in the order.
type Weight struct {
	LineID int64 `json:"lineId"`
	Weight int64 `json:"weight" doc:"In grams. Zero if the shop hasn't entered it."`
}

// Offer is how one carrier can deliver an order.
type Offer struct {
	Carrier   string   `json:"carrier"`
	Test      bool     `json:"test"`
	Ward      *Ward    `json:"ward" doc:"Where the address is in the carrier's list. Null when staff have to choose, or when it takes any name."`
	ByName    bool     `json:"byName" doc:"The carrier finds the ward by its name. Otherwise staff chose it, and can choose another."`
	Wards     []Ward   `json:"wards" nullable:"false" doc:"What they can choose from. Empty with byName, or if the carrier doesn't know the province."`
	Locations []int64  `json:"locations" nullable:"false" doc:"Where the carrier picks up."`
	Defaults  Defaults `json:"defaults"`
}

// Options say how an order can be delivered.
type Options struct {
	Offers  []Offer  `json:"offers" nullable:"false" doc:"Of the carriers that the shop has connected. Empty unless the order goes to an address in Vietnam and is paid in VND."`
	Weights []Weight `json:"weights" nullable:"false" doc:"Empty without offers."`
}

// destination is what an order says about where it goes.
type destination struct {
	Number    string
	Currency  string
	ShipTo    address.Address // With a phone number, if the order has one anywhere.
	Cancelled bool
}

func (d destination) usable() bool { return d.Currency == "VND" && d.ShipTo.Country == "VN" }

func (s *Service) destination(ctx context.Context, id int64) (destination, error) {
	return rest.Row[destination](ctx, s.pool, `SELECT o.number, o.currency, `+order.ShipTo+` AS ship_to, o.cancelled_at IS NOT NULL AS cancelled FROM orders o WHERE o.id = $1`, id)
}

func (s *Service) options(ctx context.Context, id int64) (Options, error) {
	out := Options{[]Offer{}, []Weight{}}
	to, err := s.destination(ctx, id)
	if err != nil || !to.usable() {
		return out, err
	}
	for _, c := range s.companies {
		account, err := s.read(ctx, s.pool, c)
		if err != nil {
			return out, err
		}
		if !account.Connected {
			continue
		}
		offer := Offer{Carrier: c.ID, Test: account.Test, ByName: true, Wards: []Ward{}, Locations: []int64{}, Defaults: account.Defaults}
		if c.Wards != nil {
			place, err := find(ctx, s.pool, c, to.ShipTo)
			if err != nil {
				return out, err
			}
			offer.Ward, offer.ByName = place.Ward, place.ByName
			if !place.ByName {
				offer.Wards = place.Others
			}
		}
		for _, p := range account.Pickups {
			offer.Locations = append(offer.Locations, p.LocationID)
		}
		out.Offers = append(out.Offers, offer)
	}
	if len(out.Offers) > 0 {
		out.Weights, err = rest.Rows[Weight](ctx, s.pool, `SELECT l.id AS line_id, coalesce(i.weight_g, 0)::bigint AS weight FROM order_line l LEFT JOIN inventory_item i ON i.id = l.inventory_item_id WHERE l.order_id = $1 ORDER BY l.id`, id)
	}
	return out, err
}

// contents is what's in a parcel and where it leaves from.
type contents struct {
	Location string
	From     *Place // Nil when the carrier doesn't pick up there.
	Products []string
	Sent     bool // It has shipped before, or isn't delivered by anyone.
}

const pickedUp = `(SELECT json_build_object('id', place_id, 'name', name, 'address', address, 'phone', phone) FROM carrier_pickup p WHERE p.location_id = l.id AND p.carrier = $1)`

func (s *Service) contents(ctx context.Context, c Company, id int64, in Contents) (contents, error) {
	if in.FulfillmentID != 0 {
		return rest.Row[contents](ctx, s.pool, `
			SELECT l.name AS location, `+pickedUp+` AS from, array_agg(concat_ws(' ', ol.title, ol.variant_title) || ' x' || fl.quantity ORDER BY ol.id) AS products,
			       f.delivery_status <> 'in_transit' OR min(fo.delivery_method) <> 'shipping' OR EXISTS (SELECT 1 FROM waybill w WHERE w.fulfillment_id = f.id AND w.cancelled_at IS NULL) AS sent
			FROM fulfillment f JOIN fulfillment_line fl ON fl.fulfillment_id = f.id JOIN fulfillment_order_line x ON x.id = fl.fulfillment_order_line_id
			JOIN order_line ol ON ol.id = x.order_line_id JOIN fulfillment_order fo ON fo.id = x.fulfillment_order_id JOIN location l ON l.id = fo.location_id
			WHERE f.id = $2 AND f.order_id = $3 GROUP BY f.id, l.id`, c.ID, in.FulfillmentID, id)
	}
	lines, quantities := make([]int64, len(in.Items)), make([]int64, len(in.Items))
	for i, item := range in.Items {
		lines[i], quantities[i] = item.FulfillmentOrderLineID, item.Quantity
	}
	return rest.Row[contents](ctx, s.pool, `
		SELECT l.name AS location, `+pickedUp+` AS from, array_agg(concat_ws(' ', ol.title, ol.variant_title) || ' x' || w.quantity ORDER BY ol.id) AS products,
		       fo.delivery_method <> 'shipping' OR bool_or(w.quantity > x.remaining_quantity) AS sent
		FROM fulfillment_order fo JOIN location l ON l.id = fo.location_id
		JOIN fulfillment_order_line x ON x.fulfillment_order_id = fo.id JOIN unnest($4::bigint[], $5::bigint[]) AS w (id, quantity) ON w.id = x.id
		JOIN order_line ol ON ol.id = x.order_line_id
		WHERE fo.id = $2 AND fo.order_id = $3 GROUP BY fo.id, l.id`, c.ID, in.FulfillmentOrderID, id, lines, quantities)
}

// shipment finds out everything that a carrier needs for a waybill to a destination.
func (s *Service) shipment(ctx context.Context, c Company, id int64, to destination, in Preview) (out Shipment, err error) {
	what, err := s.contents(ctx, c, id, in.Contents)
	switch {
	case err != nil:
		return out, err
	case to.Cancelled:
		return out, &store.OrderError{Code: "ORDER_CANCELLED"}
	case !to.usable():
		return out, rest.Conflict(msg.CarrierOnlyInVietnam(c.Name))
	case what.Sent:
		return out, rest.Conflict(msg.ParcelAlreadyShipped())
	case what.From == nil:
		return out, rest.Conflict(msg.LocationHasNoPickup(c.Name, what.Location))
	}
	ward := &Ward{Name: strings.TrimSpace(to.ShipTo.Ward), Province: strings.TrimSpace(to.ShipTo.City)}
	if c.Wards != nil {
		place, err := find(ctx, s.pool, c, to.ShipTo)
		if err != nil {
			return out, err
		}
		ward = place.Ward
		if in.Parcel.WardID != 0 && !place.ByName {
			ward = byID(place.Others, in.Parcel.WardID)
		}
		if ward == nil {
			return out, rest.Invalid("parcel.wardId", msg.ChooseCarrierWard(c.Name))
		}
	} else if ward.Name == "" {
		return out, rest.Conflict(msg.AddressHasNoWard())
	}
	in.Parcel.Note = strings.TrimSpace(in.Parcel.Note)
	return Shipment{
		From: *what.From, Content: strings.Join(what.Products, ", "), Parcel: in.Parcel,
		To: Recipient{
			Name: to.ShipTo.FullName(), Phone: strings.ReplaceAll(phone.Format(to.ShipTo.Phone, "VN"), " ", ""),
			Street: strings.Join(filled(to.ShipTo.Address1, to.ShipTo.Address2), ", "), Ward: ward.Name, Province: ward.Province,
		},
	}, nil
}

func filled(parts ...string) (list []string) {
	for _, part := range parts {
		if part = strings.TrimSpace(part); part != "" {
			list = append(list, part)
		}
	}
	return list
}

func (s *Service) preview(ctx context.Context, id int64, in Preview) (out Quote, err error) {
	c, err := s.company(in.Carrier)
	if err != nil {
		return out, err
	}
	to, err := s.destination(ctx, id)
	if err != nil {
		return out, err
	}
	parcel, err := s.shipment(ctx, c, id, to, in)
	if err != nil {
		return out, err
	}
	account, _, err := s.connected(ctx, c)
	if err == nil {
		out, err = account.Quote(ctx, parcel)
	}
	if err != nil {
		return out, explain(ctx, c, err)
	}
	return out, nil
}

// book makes the waybill first, and then records it. The other way around, everything else that ships would wait for
// the carrier's answer. With the same key it returns the same waybill, so pressing again after an error makes no second one.
func (s *Service) book(ctx context.Context, id int64, in Booking) error {
	var booked bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM fulfillment WHERE order_id = $1 AND idempotency_key = $2)`, id, in.Key).Scan(&booked)
	if err != nil || booked {
		return err
	}
	c, err := s.company(in.Carrier)
	if err != nil {
		return err
	}
	to, err := s.destination(ctx, id)
	if err != nil {
		return err
	}
	parcel, err := s.shipment(ctx, c, id, to, in.Preview)
	if err != nil {
		return err
	}
	account, test, err := s.connected(ctx, c)
	if err != nil {
		return explain(ctx, c, err)
	}
	// Someone who closes the page now would leave a waybill at the carrier that the shop doesn't have.
	ctx, stop := context.WithTimeout(context.WithoutCancel(ctx), 25*time.Second)
	defer stop()
	if parcel.Ref, err = s.ref(ctx, id, in.Key); err != nil {
		return err
	}
	made, err := account.Create(ctx, parcel)
	if err != nil {
		return explain(ctx, c, err)
	}
	w := waybill{Code: made.Code, Carrier: c.ID, PlaceID: parcel.From.ID, Test: test, COD: in.Parcel.COD, Fee: made.Fee, ExpectedAt: made.ExpectedAt}
	also := func(ctx context.Context, tx pgx.Tx, fulfillment int64) error {
		return record(ctx, tx, fulfillment, c, w, to.ShipTo, in.Parcel.WardID)
	}
	if in.FulfillmentID != 0 {
		err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, `SELECT lock_order($1)`, id); err != nil {
				return err
			}
			var gone bool // Staff can have cancelled the parcel while the carrier was thinking.
			if err := tx.QueryRow(ctx, `SELECT delivery_status = 'cancelled' FROM fulfillment WHERE id = $1`, in.FulfillmentID).Scan(&gone); err != nil {
				return err
			}
			if gone {
				return &store.OrderError{Code: "PARCEL_CANCELLED"}
			}
			if err := also(ctx, tx, in.FulfillmentID); err != nil {
				return err
			}
			w.FulfillmentID = in.FulfillmentID
			return event(ctx, tx, w, "order_waybill_created", auth.User(ctx).ID)
		})
	} else {
		items := make([]store.Item, len(in.Items))
		for i, item := range in.Items {
			items[i] = store.Item(item)
		}
		_, err = s.shop.Fulfill(ctx, in.Key, store.Shipment{
			FulfillmentOrderID: in.FulfillmentOrderID, Items: items, Carrier: c.Name, TrackingNumber: made.Code, Also: also,
		}, auth.User(ctx).ID)
	}
	if err != nil {
		s.giveUp(ctx, account, w)
	}
	return err
}

// giveUp cancels a waybill that couldn't be recorded: someone else shipped the products in the meantime.
func (s *Service) giveUp(ctx context.Context, account Account, w waybill) {
	var kept bool // A second press of the button can have recorded it.
	err := s.pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM waybill WHERE code = $1)`, w.Code).Scan(&kept)
	if err == nil && !kept {
		err = account.Cancel(ctx, w.PlaceID, w.Code)
	}
	if err != nil {
		slog.ErrorContext(ctx, "a carrier has a waybill that the shop doesn't: cancel it there", "carrier", w.Carrier, "code", w.Code, "err", err)
	}
}

// ref is what the shop calls a waybill at the carrier. Its start helps people to find the order.
func (s *Service) ref(ctx context.Context, id int64, key string) (code string, err error) {
	err = s.pool.QueryRow(ctx, `SELECT ltrim(number, '#') FROM orders WHERE id = $1`, id).Scan(&code)
	return code + "-" + strings.ToLower(key)[:8], err
}

type waybill struct {
	Code          string
	Carrier       string
	FulfillmentID int64
	OrderID       int64
	PlaceID       int64
	Test          bool
	Status        string
	COD           int64
	Fee           int64
	ExpectedAt    *time.Time
}

// record keeps what the carrier answered. The first check comes soon: a waybill that it made for an earlier press of the same
// button may be cancelled by now.
func record(ctx context.Context, tx pgx.Tx, fulfillment int64, c Company, w waybill, to address.Address, ward int64) error {
	if _, err := tx.Exec(ctx, `INSERT INTO waybill (code, carrier, fulfillment_id, place_id, test, status, cod, fee, expected_at, ship_to, check_at)
		VALUES ($1, $2, $3, $4, $5, 'ready_to_pick', $6, $7, $8, $9, now() + interval '1 minute') ON CONFLICT (code) DO NOTHING`,
		w.Code, c.ID, fulfillment, w.PlaceID, w.Test, w.COD, w.Fee, w.ExpectedAt, to); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE fulfillment SET carrier = $2, tracking_number = $3 WHERE id = $1`, fulfillment, c.Name, w.Code); err != nil {
		return err
	}
	if ward == 0 || c.Wards == nil {
		return nil
	}
	return remember(ctx, tx, c, to, ward)
}

// event writes on the order what happened to a waybill. actor is 0 when the carrier did it.
func event(ctx context.Context, tx pgx.Tx, w waybill, kind string, actor int64) error {
	_, err := tx.Exec(ctx, `INSERT INTO order_event (order_id, type, actor_id, payload)
		SELECT order_id, $2, nullif($3::bigint, 0), jsonb_build_object('fulfillment', name, 'tracking_number', $4::text, 'status', $5::text, 'carrier', $6::text) FROM fulfillment WHERE id = $1`,
		w.FulfillmentID, kind, actor, w.Code, w.Status, w.Carrier)
	return err
}

const waybillColumns = `w.code, w.carrier, w.fulfillment_id, f.order_id, w.place_id, w.test, w.status, w.cod, w.fee, w.expected_at FROM waybill w JOIN fulfillment f ON f.id = w.fulfillment_id`

// of returns the waybill of an order, and who to talk to about it.
func (s *Service) of(ctx context.Context, id int64, code string) (w waybill, c Company, account Account, err error) {
	if w, err = rest.Row[waybill](ctx, s.pool, `SELECT `+waybillColumns+` WHERE f.order_id = $1 AND w.code = $2 AND w.cancelled_at IS NULL`, id, code); err != nil {
		return w, c, nil, err
	}
	if c, err = s.company(w.Carrier); err != nil {
		return w, c, nil, err
	}
	account, test, err := s.connected(ctx, c)
	if err == nil && test != w.Test {
		err = errNotConnected
	}
	if err != nil {
		return w, c, nil, explain(ctx, c, err)
	}
	return w, c, account, nil
}

func (s *Service) cancel(ctx context.Context, id int64, code string) error {
	w, c, account, err := s.of(ctx, id, code)
	if err != nil {
		return err
	}
	if err := account.Cancel(ctx, w.PlaceID, code); err != nil {
		var r *Refused
		if errors.As(err, &r) && r.Status == http.StatusConflict {
			_ = s.recheck(ctx, code) // It isn't where the shop thinks it is.
			return rest.Conflict(msg.CarrierCantCancel(c.Name))
		}
		return explain(ctx, c, err)
	}
	return s.cancelled(ctx, w, auth.User(ctx).ID)
}

// cancelled takes the number off a parcel, which can get another waybill then.
func (s *Service) cancelled(ctx context.Context, w waybill, actor int64) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		err := rest.Changed(tx.Exec(ctx, `UPDATE waybill SET status = 'cancel', cancelled_at = now(), check_at = NULL WHERE code = $1 AND cancelled_at IS NULL`, w.Code))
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

// cancelParcel puts the products of a parcel that is still in the shop back to what is left to ship. Its waybill is cancelled
// first: a courier who has the parcel already refuses that, and then it stays as it is.
func (s *Service) cancelParcel(ctx context.Context, id, parcel int64) error {
	if err := s.pool.QueryRow(ctx, `SELECT 1 FROM fulfillment WHERE id = $1 AND order_id = $2`, parcel, id).Scan(new(int)); err != nil {
		return err
	}
	actor := auth.User(ctx).ID
	err := s.shop.CancelFulfillment(ctx, parcel, actor)
	var no *store.OrderError
	if !errors.As(err, &no) || no.Code != "PARCEL_HAS_WAYBILL" {
		return err
	}
	var code string
	if err := s.pool.QueryRow(ctx, `SELECT code FROM waybill WHERE fulfillment_id = $1 AND cancelled_at IS NULL`, parcel).Scan(&code); err != nil {
		return err
	}
	if err := s.cancel(ctx, id, code); err != nil {
		return err
	}
	return s.shop.CancelFulfillment(ctx, parcel, actor)
}

func (s *Service) registerWaybills(api huma.API) {
	ship := auth.Needs(auth.OrdersShip)
	rest.Handle(api, http.MethodGet, "/v1/orders/{id}/carriers", "Get how the connected carriers can deliver an order", func(ctx context.Context, in *rest.ID) (*rest.Output[Options], error) {
		return rest.Reply(s.options(ctx, in.ID))
	}, ship)
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/waybills/preview", "Ask a carrier what a parcel would cost", func(ctx context.Context, in *rest.Change[Preview]) (*rest.Output[Quote], error) {
		return rest.Reply(s.preview(ctx, in.ID, in.Body))
	}, ship)
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/waybills", "Have a carrier pick up a parcel, and ship its products", func(ctx context.Context, in *rest.Change[Booking]) (*rest.Output[order.Order], error) {
		if err := s.book(ctx, in.ID, in.Body); err != nil {
			return nil, err
		}
		return rest.Reply(order.Read(ctx, s.pool, in.ID))
	}, ship)
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/waybills/{code}/cancel", "Cancel a waybill at its carrier", func(ctx context.Context, in *struct {
		ID   int64  `path:"id" minimum:"1"`
		Code string `path:"code" maxLength:"100"`
	}) (*rest.Output[order.Order], error) {
		if err := s.cancel(ctx, in.ID, in.Code); err != nil {
			return nil, err
		}
		return rest.Reply(order.Read(ctx, s.pool, in.ID))
	}, ship)
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/fulfillments/{fulfillmentId}/cancel", "Cancel a shipment that is still in the shop, and its waybill", func(ctx context.Context, in *struct {
		ID            int64 `path:"id" minimum:"1"`
		FulfillmentID int64 `path:"fulfillmentId" minimum:"1"`
	}) (*rest.Output[order.Order], error) {
		if err := s.cancelParcel(ctx, in.ID, in.FulfillmentID); err != nil {
			return nil, err
		}
		return rest.Reply(order.Read(ctx, s.pool, in.ID))
	}, ship)
	rest.Handle(api, http.MethodPost, "/v1/orders/{id}/waybills/{code}/label", "Get the label to print for a waybill", func(ctx context.Context, in *struct {
		ID   int64  `path:"id" minimum:"1"`
		Code string `path:"code" maxLength:"100"`
		Body struct {
			Size string `json:"size" maxLength:"20" doc:"One of the carrier's labelSizes."`
		}
	}) (*rest.Output[Label], error) {
		w, c, account, err := s.of(ctx, in.ID, in.Code)
		if err != nil {
			return nil, err
		}
		if !slices.Contains(c.LabelSizes, in.Body.Size) {
			return nil, pgx.ErrNoRows
		}
		label, err := account.Label(ctx, w.PlaceID, w.Code, in.Body.Size)
		if err != nil {
			return nil, explain(ctx, c, err)
		}
		return rest.Reply(label, nil)
	}, ship)
}

// Register adds the routes for the settings, for orders and for what the carriers report.
func (s *Service) Register(mux *http.ServeMux, api huma.API) {
	s.registerConnections(api)
	s.registerWaybills(api)
	for _, c := range s.companies {
		if c.Reported != nil {
			mux.HandleFunc("POST "+c.reportPath(), s.report(c))
		}
	}
}
