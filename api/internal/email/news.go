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
	"github.com/vanthao03596/bodego/api/internal/translation"
)

// news is something that happened to an order, and what every email says about the order.
type news struct {
	ID            int64
	Type          string
	Parcel        string // The name of the fulfillment it is about.
	Return        string // The name of the return it is about.
	OrderID       int64
	Number        string
	Email         string
	Currency      string
	Country       string // The shop's.
	PaymentMethod string
	Online        bool // They wanted to pay on the website.
	Welcomed      bool // They had the email about placing it.
	Due           int64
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
// cancelled, the news is old, or the email is out already.
func (w *Worker) read(ctx context.Context, event int64) (news, error) {
	return rest.Row[news](ctx, w.pool, `
		SELECT e.id, e.type, coalesce(e.payload->>'fulfillment', '') AS parcel, coalesce(e.payload->>'return', '') AS return,
		       o.id AS order_id, o.number, o.email, o.currency, coalesce(c.payment_method, '') AS payment_method, `+payment.ChoseOnline+` AS online,
		       EXISTS (SELECT 1 FROM order_event s WHERE s.order_id = o.id AND s.type = 'order_email_sent' AND s.payload->>'about' IN ('order_placed', 'order_sale_success')) AS welcomed, greatest(0, -b.balance)::bigint AS due,
		       CASE WHEN `+store.AwaitsPayment+` THEN o.created_at END AS unpaid_since, CASE WHEN NOT c.draft THEN c.id END AS page_id,
		       coalesce(o.phone, nullif(o.shipping_address->>'phone', '')) IS NOT NULL AS has_phone, z.country, coalesce(o.language, z.language) AS language, z.language AS shop_language, z.timezone, z.date_format, z.time_format
		FROM order_event e JOIN orders o ON o.id = e.order_id JOIN order_balance b ON b.order_id = o.id LEFT JOIN cart c ON c.id = o.cart_id
		CROSS JOIN regional_setting z
		WHERE e.id = $1 AND o.email IS NOT NULL AND o.cancelled_at IS NULL AND e.created_at > now() - interval '2 days'
		AND NOT EXISTS (SELECT 1 FROM order_event s WHERE s.order_id = o.id AND s.type = 'order_email_sent' AND (s.payload->>'event')::bigint = e.id)`, event)
}

// write makes the email about n, or nil when there's nothing to tell.
func (w *Worker) write(ctx context.Context, n news) (l *letter, err error) {
	switch n.Type {
	case placed:
		if n.Online && n.Due > 0 { // They're paying now. Without that there won't be an order.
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
	case approved, declined:
		l, err = w.writeReturn(ctx, n)
	}
	if err != nil || l == nil {
		return nil, err
	}
	page := func(vietnamese string) string { return w.config.WebURL + n.Language.Page(n.ShopLanguage, vietnamese) }
	l.Language, l.Shop, l.WebURL, l.CanReply = n.Language, w.config.From.Name, page(""), w.config.ReplyTo != nil
	switch {
	case n.PageID != nil:
		l.OrderURL = page("/don-hang/") + n.PageID.String()
	case n.HasPhone: // They're asked for it there.
		l.OrderURL = page("/tra-cuu-don?ma=") + url.QueryEscape(strings.TrimPrefix(n.Number, "#"))
	}
	return l, nil
}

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

// title is the SQL for what an order_line or an exchange_line "l" is called. A product without options has no name for
// its only variant.
const title = `coalesce(l.product_id, 0) AS product_id, l.title, CASE WHEN l.variant_title = 'Default Title' THEN '' ELSE coalesce(l.variant_title, '') END AS variant_title`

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
		items[i] = item{Title: p.Title, Detail: join(". ", p.VariantTitle, n.Language.Say("Số lượng %d", p.Quantity))}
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

	say := n.Language.Say
	l := &letter{
		Subject: say("Đã nhận đơn %s", n.Number),
		Lists:   []list{{Items: w.list(n, products, true)}},
	}
	thanks := []string{say("Cảm ơn bạn đã đặt hàng.")}
	var deadline string
	arrival := when.arrival(o.CreatedAt, o.MinDays, o.MaxDays)
	switch {
	case n.Due == 0 && n.Online:
		thanks = append(thanks, say("Shop đã nhận được tiền."))
	case n.Due == 0:
	case n.PaymentMethod == "bank_transfer":
		l.Subject = say("Đơn %s đang chờ chuyển khoản", n.Number)
		thanks = append(thanks, say("Bạn chuyển khoản %s để shop gửi hàng.", n.money(n.Due)))
		switch {
		case n.PageID == nil:
		case n.Currency == "VND":
			thanks = append(thanks, say("Mã QR có sẵn số tiền và nội dung ở trang đơn hàng."))
		default: // VietQR is for đồng.
			thanks = append(thanks, say("Trang đơn hàng có cách chuyển và nội dung cần ghi."))
		}
		if n.UnpaidSince != nil && w.config.PayWithin > 0 {
			deadline = say("Hãy chuyển trước %s. Sau lúc đó, đơn chưa trả tiền sẽ tự huỷ.", when.moment(n.UnpaidSince.Add(w.config.PayWithin)))
		}
		arrival = "" // It only ships once the money is there.
	case n.PaymentMethod == "cod":
		thanks = append(thanks, say("Bạn trả %s cho người giao khi nhận hàng.", n.money(n.Due)))
	default:
		thanks = append(thanks, say("Đơn còn %s chưa trả.", n.money(n.Due)))
	}
	l.Text = append(l.Text, strings.Join(thanks, " "))
	if deadline != "" {
		l.Text = append(l.Text, deadline)
	}
	l.Title = l.Subject

	l.Sums = append(l.Sums, row{Name: say("Tiền hàng"), Value: n.money(o.Subtotal)})
	if o.DiscountTotal > 0 {
		l.Sums = append(l.Sums, row{Name: say("Giảm giá"), Value: "-" + n.money(o.DiscountTotal)})
	}
	if o.Shipping != "" {
		fee := say("Miễn phí")
		if o.ShippingTotal > 0 {
			fee = n.money(o.ShippingTotal)
		}
		l.Sums = append(l.Sums, row{Name: say("Phí ship"), Value: fee})
	}
	if o.TaxTotal > 0 && !o.TaxIncluded {
		l.Sums = append(l.Sums, row{Name: say("Thuế %s", o.TaxName), Value: n.money(o.TaxTotal)})
	}
	l.Total = n.money(o.Total)
	if o.TaxTotal > 0 && o.TaxIncluded {
		l.TaxName, l.TaxIncluded = o.TaxName, n.money(o.TaxTotal)
	}

	if o.Pickup != "" {
		l.Facts = append(l.Facts, row{Name: say("Nhận hàng tại"), Value: o.Pickup})
	} else if where := join(", ", o.Address.Lines()...); where != "" {
		l.Facts = append(l.Facts, row{Name: say("Giao đến"), Value: join(", ", o.Address.FullName(), phone.Format(o.Address.Phone, n.Country), where)})
	}
	if o.Shipping != "" {
		l.Facts = append(l.Facts, row{Name: say("Cách giao"), Value: join(", ", o.Shipping, arrival)})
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
	}](ctx, w.pool, `
		SELECT coalesce(f.carrier, '') AS carrier, coalesce(f.tracking_number, '') AS tracking_number, f.delivery_status = 'in_transit' AS moving, m.more,
		       m.more OR EXISTS (SELECT 1 FROM fulfillment WHERE order_id = f.order_id AND id <> f.id) AS part,
		       NOT EXISTS (SELECT 1 FROM fulfillment_line x JOIN fulfillment_order_line o ON o.id = x.fulfillment_order_line_id
		                   WHERE x.fulfillment_id = f.id AND NOT EXISTS (SELECT 1 FROM exchange_line WHERE order_line_id = o.order_line_id)) AS swapped
		FROM fulfillment f CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM fulfillment_order o JOIN fulfillment_order_line x ON x.fulfillment_order_id = o.id
		  WHERE o.order_id = f.order_id AND o.delivery_method = 'shipping' AND x.remaining_quantity > 0) AS more) m
		WHERE f.name = $1`, n.Parcel)
	if err != nil {
		return nil, err
	}
	if !p.Moving { // They have it already, for example because they came to collect it.
		return nil, nil
	}
	if err := w.translate(ctx, n, nil, products); err != nil {
		return nil, err
	}
	say := n.Language.Say
	l := &letter{
		Subject: say("Đơn %s đang trên đường tới bạn", n.Number),
		Lists:   []list{{Title: say("Trong kiện này"), Items: w.list(n, products, false)}},
	}
	if p.Swapped {
		l.Subject = say("Món đổi của đơn %s đang trên đường tới bạn", n.Number)
	} else if p.Part {
		l.Subject = say("Một phần đơn %s đang trên đường tới bạn", n.Number)
	}
	l.Title = l.Subject
	sent := say("Shop vừa gửi hàng cho bạn.")
	if p.More {
		sent += " " + say("Những món còn lại được gửi sau, shop sẽ báo bạn lúc đó.")
	}
	l.Text = append(l.Text, sent)
	if n.Due > 0 && n.PaymentMethod == "cod" {
		l.Text = append(l.Text, say("Đơn còn %s, bạn trả cho người giao khi nhận hàng.", n.money(n.Due)))
	}
	if p.Carrier != "" {
		l.Facts = append(l.Facts, row{Name: say("Đơn vị vận chuyển"), Value: p.Carrier})
	}
	if p.TrackingNumber != "" {
		l.Facts = append(l.Facts, row{Name: say("Mã vận đơn"), Value: p.TrackingNumber})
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

	say := n.Language.Say
	either := func(exchange, refund string, args ...any) string {
		if swap {
			return say(exchange, args...)
		}
		return say(refund, args...)
	}
	l := &letter{Lists: []list{{Title: say("Gửi về"), Items: w.list(n, back, false)}}}
	if n.Type == declined {
		l.Subject = either("Shop không nhận yêu cầu đổi hàng %s", "Shop không nhận yêu cầu trả hàng %s", n.Return)
		if r.Reason != "" {
			l.Text = append(l.Text, say("Lý do: %s", r.Reason))
		}
		l.Text = append(l.Text, say("Bạn không cần gửi hàng về. Nếu có gì chưa rõ, hãy liên hệ shop."))
		l.Lists[0].Title = either("Món bạn muốn đổi", "Món bạn muốn trả")
	} else {
		l.Subject = either("Shop đã duyệt yêu cầu đổi hàng %s", "Shop đã duyệt yêu cầu trả hàng %s", n.Return)
		l.Text = append(l.Text, say("Bạn liên hệ shop để hẹn cách gửi hàng về, và ghi %s lên kiện hàng.", n.Return))
		switch {
		case !swap:
			l.Text = append(l.Text, say("Shop hoàn tiền sau khi nhận lại và kiểm tra hàng."))
		case r.ExchangeSent:
			l.Text = append(l.Text, say("Món bạn đổi lấy được gửi cho bạn trong đơn này."))
		default:
			l.Text = append(l.Text, say("Shop giữ sẵn món bạn đổi lấy, và gửi đi sau khi nhận lại hàng."))
		}
		if r.ShippingFee > 0 {
			l.Facts = append(l.Facts, row{Name: say("Phí gửi trả bạn chịu"), Value: n.money(r.ShippingFee)})
		}
	}
	l.Title = l.Subject
	if swap {
		l.Lists = append(l.Lists, list{Title: say("Đổi lấy"), Items: w.list(n, instead, false)})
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
	return strings.NewReplacer("AM", d.language.Say("SA"), "PM", d.language.Say("CH")).Replace(t.In(d.zone).Format(d.day + ", " + d.minute))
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
		return d.language.Say("nhận khoảng %s", day(*least))
	}
	return d.language.Say("nhận khoảng %s", day(*least)+" – "+day(*most))
}
