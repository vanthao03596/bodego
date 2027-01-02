package email

import (
	"context"
	"net/url"
	"strings"
	"time"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/payment"
	"github.com/vanthao03596/bodego/api/internal/phone"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text"
	"github.com/vanthao03596/bodego/api/internal/text/msg"
	"github.com/vanthao03596/bodego/api/internal/translation"
)

// news is something that happened to an order, and what every email says about the order.
type news struct {
	ID            int64
	Type          string
	Parcel        string // The name of the fulfillment it is about.
	Return        string // The name of the return it is about.
	CancelReason  string // One of store.Cancel's. Empty unless the order was cancelled.
	OrderID       int64
	Number        string
	Email         string
	Currency      string
	Country       string // The shop's.
	PaymentMethod string
	Online        bool       // They wanted to pay on the website.
	Paid          bool       // Money has arrived, and with it an event of its own.
	Welcomed      bool       // They had the email about placing it.
	Due           int64      // What they still have to pay.
	Owed          int64      // What the shop still has to give back.
	UnpaidSince   *time.Time // When it was placed, if it still has to be paid in advance.
	PageID        *uuid.UUID // Of the order's page on the website. Orders that staff enter have none.
	HasPhone      bool
	Language      text.Language // The customer's.
	ShopLanguage  text.Language
	Timezone      string
	DateFormat    string
	TimeFormat    string
}

// read finds what an event is about, or pgx.ErrNoRows when there's nothing to tell anymore: the order was
// cancelled meanwhile, the news is old, or the email is out already.
func (w *Worker) read(ctx context.Context, event int64) (news, error) {
	return rest.Row[news](ctx, w.pool, `
		SELECT e.id, e.type, coalesce(e.payload->>'fulfillment', '') AS parcel, coalesce(e.payload->>'return', '') AS return, coalesce(o.cancel_reason, '') AS cancel_reason,
		       o.id AS order_id, o.number, o.email, o.currency, coalesce(c.payment_method, '') AS payment_method, `+payment.ChoseOnline+` AS online,
		       EXISTS (SELECT 1 FROM order_event s WHERE s.order_id = o.id AND s.type = 'order_sale_success') AS paid,
		       EXISTS (SELECT 1 FROM order_event s WHERE s.order_id = o.id AND s.type = 'order_email_sent' AND s.payload->>'about' IN ('order_placed', 'order_sale_success')) AS welcomed, greatest(0, -b.balance)::bigint AS due, greatest(0, b.balance)::bigint AS owed,
		       CASE WHEN `+store.AwaitsPayment+` THEN o.created_at END AS unpaid_since, CASE WHEN NOT c.draft THEN c.id END AS page_id,
		       coalesce(o.phone, nullif(o.shipping_address->>'phone', '')) IS NOT NULL AS has_phone, z.country, coalesce(o.language, z.language) AS language, z.language AS shop_language, z.timezone, z.date_format, z.time_format
		FROM order_event e JOIN orders o ON o.id = e.order_id JOIN order_balance b ON b.order_id = o.id LEFT JOIN cart c ON c.id = o.cart_id
		CROSS JOIN regional_setting z
		WHERE e.id = $1 AND o.email IS NOT NULL AND (o.cancelled_at IS NULL OR e.type IN ('order_cancelled', 'order_refund_success')) AND e.created_at > now() - interval '2 days'
		AND NOT EXISTS (SELECT 1 FROM order_event s WHERE s.order_id = o.id AND s.type = 'order_email_sent' AND (s.payload->>'event')::bigint = e.id)`, event)
}

// write makes the email about n, or nil when there's nothing to tell.
func (w *Worker) write(ctx context.Context, n news) (l *letter, err error) {
	switch n.Type {
	case placed:
		// They're paying now: without that there won't be an order. Once they have, the email is about the money.
		if n.Online && (n.Due > 0 || n.Paid) {
			return nil, nil
		}
		l, err = w.writePlaced(ctx, n)
	case paid:
		if !n.Online || n.Welcomed {
			return nil, nil
		}
		l, err = w.writePlaced(ctx, n)
	case shipped:
		l, err = w.writeShipped(ctx, n)
	case cancelled:
		// They left the page to pay, so they never got an email about this order. They may have ordered again since.
		if n.Online && !n.Paid && n.CancelReason == "unpaid" {
			return nil, nil
		}
		l, err = w.writeCancelled(ctx, n)
	case refunded:
		l, err = w.writeRefunded(ctx, n)
	case approved, declined:
		l, err = w.writeReturn(ctx, n)
	}
	if err != nil || l == nil {
		return nil, err
	}
	page := func(path string) string { return w.config.WebURL + n.Language.Page(n.ShopLanguage, path) }
	l.Language, l.Shop, l.WebURL, l.CanReply = n.Language, w.config.From.Name, page(""), w.config.ReplyTo != nil
	switch {
	case n.PageID != nil:
		l.OrderURL = page(n.say(msg.PageOrder())) + n.PageID.String()
	case n.HasPhone: // They're asked for it there.
		l.OrderURL = page(n.say(msg.PageTrackOrder())) + url.QueryEscape(strings.TrimPrefix(n.Number, "#"))
	}
	return l, nil
}

func (n news) say(m *text.Message) string { return m.In(n.Language) }

func (n news) money(amount int64) string { return country.Money(amount, n.Currency, n.Country) }

// image is the SQL for the photo of an order_line "l".
const image = `coalesce((SELECT image_id FROM product_variant WHERE id = l.variant_id),
	(SELECT image_id FROM product_image WHERE product_id = l.product_id ORDER BY position LIMIT 1))`

// product is one line of a list of products.
type product struct {
	ProductID    int64 // 0 when it's no longer there.
	Title        string
	VariantTitle string
	Quantity     int64
	Amount       int64
	ImageID      *uuid.UUID
}

// title is the SQL for what an order_line or an exchange_line "l" is called.
const title = `coalesce(l.product_id, 0) AS product_id, l.title, coalesce(l.variant_title, '') AS variant_title`

// translate puts the names that staff gave to products, and to a way to deliver, into the customer's language.
func (w *Worker) translate(ctx context.Context, n news, delivery *string, lists ...[]product) error {
	names := translation.Into(n.Language, n.ShopLanguage)
	names.Word("delivery", delivery)
	for _, products := range lists {
		for i := range products {
			names.Product(products[i].ProductID, &products[i].Title)
			names.Variant(&products[i].VariantTitle)
		}
	}
	return names.Apply(ctx, w.pool)
}

// list shows products, with what they cost if prices is set.
func (w *Worker) list(n news, products []product, prices bool) []item {
	items := make([]item, len(products))
	for i, p := range products {
		items[i] = item{Title: p.Title, Detail: join(". ", p.VariantTitle, n.say(msg.EmailQuantity(p.Quantity)))}
		if prices {
			items[i].Amount = n.money(p.Amount)
		}
		if p.ImageID != nil {
			items[i].ImageURL = w.config.WebURL + "/images/" + p.ImageID.String() + "?size=thumb"
		}
	}
	return items
}

func (w *Worker) writePlaced(ctx context.Context, n news) (*letter, error) {
	products, err := rest.Rows[product](ctx, w.pool, `SELECT `+title+`, l.quantity, l.unit_price * l.quantity AS amount, `+image+` AS image_id
		FROM order_line l WHERE l.order_id = $1 ORDER BY l.id`, n.OrderID)
	if err != nil {
		return nil, err
	}
	o, err := rest.Row[struct {
		CreatedAt                                               time.Time
		Subtotal, DiscountTotal, ShippingTotal, TaxTotal, Total int64
		TaxIncluded                                             bool
		TaxName                                                 string
		Address                                                 address.Address
		Pickup, Shipping                                        string
		MinDays, MaxDays                                        *int
	}](ctx, w.pool, `
		SELECT o.created_at, o.subtotal, o.discount_total, o.shipping_total, o.tax_total, o.total, o.tax_included, (SELECT name FROM tax_setting) AS tax_name, coalesce(o.shipping_address, '{}') AS address,
		       coalesce((SELECT p.name FROM fulfillment_order f JOIN location p ON p.id = f.location_id WHERE f.order_id = o.id AND f.delivery_method = 'pickup' LIMIT 1), '') AS pickup,
		       coalesce(s.title, '') AS shipping, m.min_days, m.max_days
		FROM orders o LEFT JOIN LATERAL (SELECT title, shipping_method_id FROM order_shipping_line WHERE order_id = o.id ORDER BY id LIMIT 1) s ON true
		LEFT JOIN shipping_method m ON m.id = s.shipping_method_id
		WHERE o.id = $1`, n.OrderID)
	if err != nil {
		return nil, err
	}
	if err := w.translate(ctx, n, &o.Shipping, products); err != nil {
		return nil, err
	}
	when, err := n.dates()
	if err != nil {
		return nil, err
	}

	say := n.say
	l := &letter{
		Subject: say(msg.EmailOrderReceived(n.Number)),
		Lists:   []list{{Items: w.list(n, products, true)}},
	}
	thanks := []string{say(msg.EmailThanks())}
	var deadline string
	arrival := when.arrival(o.CreatedAt, o.MinDays, o.MaxDays)
	switch {
	case n.Due == 0 && n.Online:
		thanks = append(thanks, say(msg.EmailPaymentReceived()))
	case n.Due == 0:
	case n.PaymentMethod == "bank_transfer":
		l.Subject = say(msg.EmailOrderAwaitsTransfer(n.Number))
		thanks = append(thanks, say(msg.EmailPleaseTransfer(n.money(n.Due))))
		switch {
		case n.PageID == nil:
		case n.Currency == "VND":
			thanks = append(thanks, say(msg.EmailQrCodeOnPage()))
		default: // VietQR is for đồng.
			thanks = append(thanks, say(msg.EmailReferenceOnPage()))
		}
		if n.UnpaidSince != nil && w.config.PayWithin > 0 {
			deadline = say(msg.EmailPayBefore(when.moment(n.UnpaidSince.Add(w.config.PayWithin))))
		}
		arrival = "" // It only ships once the money is there.
	case n.PaymentMethod == "cod":
		thanks = append(thanks, say(msg.EmailPayCourier(n.money(n.Due))))
	default:
		thanks = append(thanks, say(msg.EmailStillToPay(n.money(n.Due))))
	}
	l.Text = append(l.Text, strings.Join(thanks, " "))
	if deadline != "" {
		l.Text = append(l.Text, deadline)
	}

	l.Sums = append(l.Sums, row{Name: say(msg.EmailSubtotal()), Value: n.money(o.Subtotal)})
	if o.DiscountTotal > 0 {
		l.Sums = append(l.Sums, row{Name: say(msg.EmailDiscount()), Value: "-" + n.money(o.DiscountTotal)})
	}
	if o.Shipping != "" {
		fee := say(msg.EmailFree())
		if o.ShippingTotal > 0 {
			fee = n.money(o.ShippingTotal)
		}
		l.Sums = append(l.Sums, row{Name: say(msg.EmailDeliveryFee()), Value: fee})
	}
	if o.TaxTotal > 0 && !o.TaxIncluded {
		l.Sums = append(l.Sums, row{Name: say(msg.EmailTax(o.TaxName)), Value: n.money(o.TaxTotal)})
	}
	l.Total = n.money(o.Total)
	if o.TaxTotal > 0 && o.TaxIncluded {
		l.TaxName, l.TaxIncluded = o.TaxName, n.money(o.TaxTotal)
	}

	if o.Pickup != "" {
		l.Facts = append(l.Facts, row{Name: say(msg.EmailPickUpAt()), Value: o.Pickup})
	} else if where := join(", ", o.Address.Lines()...); where != "" {
		l.Facts = append(l.Facts, row{Name: say(msg.EmailDeliverTo()), Value: join(", ", o.Address.FullName(), phone.Format(o.Address.Phone, n.Country), where)})
	}
	if o.Shipping != "" {
		l.Facts = append(l.Facts, row{Name: say(msg.EmailDeliveryMethod()), Value: join(", ", o.Shipping, arrival)})
	}
	return l, nil
}

func (w *Worker) writeShipped(ctx context.Context, n news) (*letter, error) {
	products, err := rest.Rows[product](ctx, w.pool, `SELECT `+title+`, x.quantity::bigint AS quantity, 0::bigint AS amount, `+image+` AS image_id
		FROM fulfillment f JOIN fulfillment_line x ON x.fulfillment_id = f.id JOIN fulfillment_order_line o ON o.id = x.fulfillment_order_line_id JOIN order_line l ON l.id = o.order_line_id
		WHERE f.name = $1 ORDER BY l.id`, n.Parcel)
	if err != nil {
		return nil, err
	}
	p, err := rest.Row[struct {
		Carrier, TrackingNumber     string
		Moving, Part, More, Swapped bool
		Due                         int64 // What they still have to pay for this parcel.
	}](ctx, w.pool, `
		SELECT coalesce(f.carrier, '') AS carrier, coalesce(f.tracking_number, '') AS tracking_number, f.delivery_status = 'in_transit' AS moving, m.more, coalesce((SELECT due FROM order_parcels(f.order_id) WHERE fulfillment_id = f.id), 0) AS due,
		       m.more OR EXISTS (SELECT 1 FROM fulfillment WHERE order_id = f.order_id AND id <> f.id AND delivery_status <> 'cancelled') AS part,
		       NOT EXISTS (SELECT 1 FROM fulfillment_line x JOIN fulfillment_order_line o ON o.id = x.fulfillment_order_line_id
		                   WHERE x.fulfillment_id = f.id AND NOT EXISTS (SELECT 1 FROM exchange_line WHERE order_line_id = o.order_line_id)) AS swapped
		FROM fulfillment f CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM fulfillment_order o JOIN fulfillment_order_line x ON x.fulfillment_order_id = o.id
		  WHERE o.order_id = f.order_id AND o.delivery_method = 'shipping' AND x.remaining_quantity > 0) AS more) m
		WHERE f.name = $1`, n.Parcel)
	if err != nil {
		return nil, err
	}
	if !p.Moving { // They have it already, for example because they came to collect it. Or staff cancelled it.
		return nil, nil
	}
	if err := w.translate(ctx, n, nil, products); err != nil {
		return nil, err
	}
	say := n.say
	l := &letter{
		Subject: say(msg.EmailOrderSent(n.Number)),
		Lists:   []list{{Title: say(msg.EmailInThisParcel()), Items: w.list(n, products, false)}},
	}
	if p.Swapped {
		l.Subject = say(msg.EmailExchangeSent(n.Number))
	} else if p.Part {
		l.Subject = say(msg.EmailOrderPartlySent(n.Number))
	}
	sent := say(msg.EmailParcelSent())
	if p.More {
		sent += " " + say(msg.EmailRestFollows())
	}
	l.Text = append(l.Text, sent)
	if n.PaymentMethod == "cod" {
		switch {
		case p.Due > 0 && p.Part:
			l.Text = append(l.Text, say(msg.EmailParcelToPay(n.money(p.Due))))
		case p.Due > 0:
			l.Text = append(l.Text, say(msg.EmailStillToPayCourier(n.money(p.Due))))
		case n.Due > 0 && p.Part:
			l.Text = append(l.Text, say(msg.EmailParcelNothingToPay()))
		}
	}
	if p.Carrier != "" {
		l.Facts = append(l.Facts, row{Name: say(msg.EmailCarrier()), Value: p.Carrier})
	}
	if p.TrackingNumber != "" {
		l.Facts = append(l.Facts, row{Name: say(msg.EmailTrackingNumber()), Value: p.TrackingNumber})
	}
	return l, nil
}

func (w *Worker) writeCancelled(ctx context.Context, n news) (*letter, error) {
	// Without what was taken off the order before, which they know about.
	products, err := rest.Rows[product](ctx, w.pool, `SELECT `+title+`, l.quantity - x.gone AS quantity, 0::bigint AS amount, `+image+` AS image_id
		FROM order_event e JOIN order_line l ON l.order_id = e.order_id
		CROSS JOIN LATERAL (SELECT coalesce(sum(r.quantity), 0)::bigint AS gone FROM refund_line r JOIN refund f ON f.id = r.refund_id WHERE r.order_line_id = l.id AND f.created_at < e.created_at) x
		WHERE e.id = $1 AND l.quantity > x.gone ORDER BY l.id`, n.ID)
	if err != nil {
		return nil, err
	}
	if err := w.translate(ctx, n, nil, products); err != nil {
		return nil, err
	}
	say := n.say
	var why string
	switch n.CancelReason {
	case "customer":
		why = say(msg.EmailCancelledAsAsked())
	case "inventory":
		why = say(msg.EmailCancelledOutOfStock())
	case "declined":
		why = say(msg.EmailCancelledPaymentFailed())
	case "unpaid":
		why = say(msg.EmailCancelledUnpaid())
	default: // Suspected fraud and the shop's own mistakes are for staff only.
		why = say(msg.EmailCancelledByShop())
	}
	var money string
	switch {
	case n.Owed > 0:
		money = say(msg.EmailRefundFollows(n.money(n.Owed)))
	case n.Paid: // They got it back already, and an email about that.
	case n.PaymentMethod == "bank_transfer":
		money = say(msg.EmailDontTransfer())
	default:
		money = say(msg.EmailNothingToPay())
	}
	l := &letter{Subject: say(msg.EmailOrderCancelled(n.Number)), Text: []string{join(" ", why, money)}}
	if n.CancelReason == "unpaid" {
		l.Text = append(l.Text, say(msg.EmailOrderAgain()))
	}
	if len(products) > 0 {
		l.Lists = []list{{Title: say(msg.EmailCancelledItems()), Items: w.list(n, products, false)}}
	}
	return l, nil
}

func (w *Worker) writeRefunded(ctx context.Context, n news) (*letter, error) {
	// A refund through the gateway has a reference there. Staff gave back the rest themselves.
	r, err := rest.Row[struct{ Online, ByHand int64 }](ctx, w.pool, `
		SELECT coalesce(sum(t.amount) FILTER (WHERE t.gateway_reference IS NOT NULL), 0)::bigint AS online, coalesce(sum(t.amount) FILTER (WHERE t.gateway_reference IS NULL), 0)::bigint AS by_hand
		FROM order_event e JOIN payment_transaction t ON t.refund_id = (e.payload->>'refund_id')::bigint AND t.kind = 'refund' AND t.status = 'success'
		WHERE e.id = $1`, n.ID)
	if err != nil {
		return nil, err
	}
	total := r.Online + r.ByHand
	if total == 0 { // The gateway couldn't give it back after all, so staff have to do it again.
		return nil, nil
	}
	say := n.say
	l := &letter{Subject: say(msg.EmailRefunded(n.money(total), n.Number))}
	if r.Online > 0 {
		l.Text = append(l.Text, say(msg.EmailRefundedOnline(n.money(r.Online))))
	}
	if r.ByHand > 0 {
		l.Text = append(l.Text, say(msg.EmailRefundedByHand(n.money(r.ByHand))))
	}
	if n.Owed > 0 {
		l.Text = append(l.Text, say(msg.EmailMoreRefundFollows(n.money(n.Owed))))
	}
	return l, nil
}

func (w *Worker) writeReturn(ctx context.Context, n news) (*letter, error) {
	r, err := rest.Row[struct {
		ID             int64
		Status, Reason string
		ShippingFee    int64
		ExchangeSent   bool
	}](ctx, w.pool, `
		-- A reason that staff wrote for a request of their own is only theirs.
		SELECT id, status, CASE WHEN online THEN coalesce(decline_reason, '') ELSE '' END AS reason, shipping_fee, exchange_sent_at IS NOT NULL AS exchange_sent
		FROM order_return WHERE name = $1`, n.Return)
	if err != nil {
		return nil, err
	}
	if n.Type == approved && r.Status != "open" { // It went on in the meantime.
		return nil, nil
	}
	back, err := rest.Rows[product](ctx, w.pool, `SELECT `+title+`, x.quantity::bigint AS quantity, 0::bigint AS amount, `+image+` AS image_id
		FROM return_line x JOIN fulfillment_order_line o ON o.id = x.fulfillment_order_line_id JOIN order_line l ON l.id = o.order_line_id
		WHERE x.return_id = $1 ORDER BY x.id`, r.ID)
	if err != nil {
		return nil, err
	}
	instead, err := rest.Rows[product](ctx, w.pool, `SELECT `+title+`, l.quantity::bigint AS quantity, 0::bigint AS amount, `+image+` AS image_id
		FROM exchange_line l WHERE l.return_id = $1 ORDER BY l.id`, r.ID)
	if err != nil {
		return nil, err
	}
	if err := w.translate(ctx, n, nil, back, instead); err != nil {
		return nil, err
	}
	swap := len(instead) > 0

	say := n.say
	either := func(exchange, refund *text.Message) string {
		if swap {
			return say(exchange)
		}
		return say(refund)
	}
	l := &letter{Lists: []list{{Title: say(msg.EmailToSendBack()), Items: w.list(n, back, false)}}}
	if n.Type == declined {
		l.Subject = either(msg.EmailExchangeDeclined(n.Return), msg.EmailReturnDeclined(n.Return))
		if r.Reason != "" {
			l.Text = append(l.Text, say(msg.EmailReason(r.Reason)))
		}
		l.Text = append(l.Text, say(msg.EmailNothingToSendBack()))
		l.Lists[0].Title = either(msg.EmailWantedToExchange(), msg.EmailWantedToReturn())
	} else {
		l.Subject = either(msg.EmailExchangeApproved(n.Return), msg.EmailReturnApproved(n.Return))
		l.Text = append(l.Text, say(msg.EmailArrangeReturn(n.Return)))
		switch {
		case !swap:
			l.Text = append(l.Text, say(msg.EmailRefundAfterCheck()))
		case r.ExchangeSent:
			l.Text = append(l.Text, say(msg.EmailExchangeInThisOrder()))
		default:
			l.Text = append(l.Text, say(msg.EmailExchangeSetAside()))
		}
		if r.ShippingFee > 0 {
			l.Facts = append(l.Facts, row{Name: say(msg.EmailReturnPostage()), Value: n.money(r.ShippingFee)})
		}
	}
	if swap {
		l.Lists = append(l.Lists, list{Title: say(msg.EmailYouGet()), Items: w.list(n, instead, false)})
	}
	return l, nil
}

// join puts sep between the parts that aren't empty.
func join(sep string, parts ...string) string {
	var filled []string
	for _, part := range parts {
		if part != "" {
			filled = append(filled, part)
		}
	}
	return strings.Join(filled, sep)
}

// dates writes days and times the way the shop chose to, like storefront/src/lib/dates.ts.
type dates struct {
	language    text.Language
	zone        *time.Location
	day, minute string // Layouts.
}

func (n news) dates() (dates, error) {
	zone, err := time.LoadLocation(n.Timezone)
	d := dates{language: n.Language, zone: zone, day: "2/1", minute: "15:04"}
	switch n.DateFormat {
	case "MM/dd/yyyy":
		d.day = "1/2"
	case "dd.MM.yyyy":
		d.day = "2.1."
	case "dd-MM-yyyy":
		d.day = "2-1"
	case "yyyy-MM-dd":
		d.day = "01-02"
	}
	if n.TimeFormat == "12h" {
		d.minute = "3:04 PM"
	}
	return d, err
}

// moment writes "27/12, 14:30" or "27/12, 2:30 CH".
func (d dates) moment(t time.Time) string {
	return strings.NewReplacer("AM", msg.Am().In(d.language), "PM", msg.Pm().In(d.language)).Replace(t.In(d.zone).Format(d.day + ", " + d.minute))
}

// arrival writes "nhận khoảng 30/12 – 1/1" for something ordered at from, or nothing if nobody knows.
func (d dates) arrival(from time.Time, least, most *int) string {
	if least == nil {
		least = most
	}
	if most == nil {
		most = least
	}
	if least == nil {
		return ""
	}
	day := func(after int) string { return from.In(d.zone).AddDate(0, 0, after).Format(d.day) }
	if *least == *most {
		return msg.EmailArrivesAround(day(*least)).In(d.language)
	}
	return msg.EmailArrivesAround(day(*least) + " – " + day(*most)).In(d.language)
}
