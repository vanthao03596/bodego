package email

import (
	"context"
	"fmt"
	"net/url"
	"strings"
	"time"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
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
	Due           int64
	UnpaidSince   *time.Time // When it was placed, if it still has to be paid in advance.
	PageID        *uuid.UUID // Of the order's page on the website. Orders that staff enter have none.
	HasPhone      bool
	Timezone      string
	DateFormat    string
	TimeFormat    string
}

// read finds what an event is about, or pgx.ErrNoRows when there's nothing to tell anymore: the order was
// cancelled, the news is old, or the email is out already.
func (w *Worker) read(ctx context.Context, event int64) (news, error) {
	return rest.Row[news](ctx, w.pool, `
		SELECT e.id, e.type, coalesce(e.payload->>'fulfillment', '') AS parcel, coalesce(e.payload->>'return', '') AS return,
		       o.id AS order_id, o.number, o.email, o.currency, coalesce(c.payment_method, '') AS payment_method, greatest(0, -b.balance)::bigint AS due,
		       CASE WHEN `+store.AwaitsPayment+` THEN o.created_at END AS unpaid_since, CASE WHEN NOT c.draft THEN c.id END AS page_id,
		       coalesce(o.phone, nullif(o.shipping_address->>'phone', '')) IS NOT NULL AS has_phone, z.country, z.timezone, z.date_format, z.time_format
		FROM order_event e JOIN orders o ON o.id = e.order_id JOIN order_balance b ON b.order_id = o.id LEFT JOIN cart c ON c.id = o.cart_id
		CROSS JOIN regional_setting z
		WHERE e.id = $1 AND o.email IS NOT NULL AND o.cancelled_at IS NULL AND e.created_at > now() - interval '2 days'
		AND NOT EXISTS (SELECT 1 FROM order_event s WHERE s.order_id = o.id AND s.type = 'order_email_sent' AND (s.payload->>'event')::bigint = e.id)`, event)
}

// write makes the email about n, or nil when there's nothing to tell.
func (w *Worker) write(ctx context.Context, n news) (l *letter, err error) {
	switch n.Type {
	case placed:
		l, err = w.writePlaced(ctx, n)
	case shipped:
		l, err = w.writeShipped(ctx, n)
	case approved, declined:
		l, err = w.writeReturn(ctx, n)
	}
	if err != nil || l == nil {
		return nil, err
	}
	l.Shop, l.WebURL, l.CanReply = w.config.From.Name, w.config.WebURL, w.config.ReplyTo != nil
	switch {
	case n.PageID != nil:
		l.OrderURL = w.config.WebURL + "/don-hang/" + n.PageID.String()
	case n.HasPhone: // They're asked for it there.
		l.OrderURL = w.config.WebURL + "/tra-cuu-don?ma=" + url.QueryEscape(strings.TrimPrefix(n.Number, "#"))
	}
	return l, nil
}

func (n news) money(amount int64) string { return country.Money(amount, n.Currency, n.Country) }

// image is the SQL for the photo of an order_line "l".
const image = `coalesce((SELECT image_id FROM product_variant WHERE id = l.variant_id),
	(SELECT image_id FROM product_image WHERE product_id = l.product_id ORDER BY position LIMIT 1))`

// product is one line of a list of products.
type product struct {
	Title        string
	VariantTitle string
	Quantity     int64
	Amount       int64
	ImageID      *uuid.UUID
}

// variantTitle leaves out the name that a product without options has.
const variantTitle = `CASE WHEN l.variant_title = 'Default Title' THEN '' ELSE coalesce(l.variant_title, '') END AS variant_title`

// list shows products, with what they cost if prices is set.
func (w *Worker) list(n news, products []product, prices bool) []item {
	items := make([]item, len(products))
	for i, p := range products {
		items[i] = item{Title: p.Title, Detail: join(". ", p.VariantTitle, fmt.Sprintf("Số lượng %d", p.Quantity))}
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
	products, err := rest.Rows[product](ctx, w.pool, `SELECT l.title, `+variantTitle+`, l.quantity, l.unit_price * l.quantity AS amount, `+image+` AS image_id
		FROM order_line l WHERE l.order_id = $1 ORDER BY l.id`, n.OrderID)
	if err != nil {
		return nil, err
	}
	o, err := rest.Row[struct {
		CreatedAt                                               time.Time
		Subtotal, DiscountTotal, ShippingTotal, TaxTotal, Total int64
		TaxIncluded                                             bool
		Address                                                 customer.Address
		Pickup, Shipping                                        string
		MinDays, MaxDays                                        *int
	}](ctx, w.pool, `
		SELECT o.created_at, o.subtotal, o.discount_total, o.shipping_total, o.tax_total, o.total, o.tax_included, coalesce(o.shipping_address, '{}') AS address,
		       coalesce((SELECT p.name FROM fulfillment_order f JOIN location p ON p.id = f.location_id WHERE f.order_id = o.id AND f.delivery_method = 'pickup' LIMIT 1), '') AS pickup,
		       coalesce(s.title, '') AS shipping, m.min_days, m.max_days
		FROM orders o LEFT JOIN LATERAL (SELECT title, shipping_method_id FROM order_shipping_line WHERE order_id = o.id ORDER BY id LIMIT 1) s ON true
		LEFT JOIN shipping_method m ON m.id = s.shipping_method_id
		WHERE o.id = $1`, n.OrderID)
	if err != nil {
		return nil, err
	}
	when, err := n.dates()
	if err != nil {
		return nil, err
	}

	l := &letter{
		Subject: "Đã nhận đơn " + n.Number,
		Lists:   []list{{Items: w.list(n, products, true)}},
	}
	l.Text = append(l.Text, "Cảm ơn bạn đã đặt hàng.")
	arrival := when.arrival(o.CreatedAt, o.MinDays, o.MaxDays)
	switch {
	case n.Due == 0:
	case n.PaymentMethod == "bank_transfer":
		l.Subject = fmt.Sprintf("Đơn %s đang chờ chuyển khoản", n.Number)
		l.Text[0] = fmt.Sprintf("Cảm ơn bạn đã đặt hàng. Bạn chuyển khoản %s để shop gửi hàng.", n.money(n.Due))
		if n.PageID != nil {
			l.Text[0] += " Mã QR có sẵn số tiền và nội dung ở trang đơn hàng."
		}
		if n.UnpaidSince != nil && w.config.PayWithin > 0 {
			l.Text = append(l.Text, fmt.Sprintf("Hãy chuyển trước %s. Sau lúc đó, đơn chưa trả tiền sẽ tự huỷ.", when.moment(n.UnpaidSince.Add(w.config.PayWithin))))
		}
		arrival = "" // It only ships once the money is there.
	case n.PaymentMethod == "cod":
		l.Text[0] += fmt.Sprintf(" Bạn trả %s cho người giao khi nhận hàng.", n.money(n.Due))
	default:
		l.Text[0] += fmt.Sprintf(" Đơn còn %s chưa trả.", n.money(n.Due))
	}
	l.Title = l.Subject

	l.Sums = append(l.Sums, row{Name: "Tiền hàng", Value: n.money(o.Subtotal)})
	if o.DiscountTotal > 0 {
		l.Sums = append(l.Sums, row{Name: "Giảm giá", Value: "-" + n.money(o.DiscountTotal)})
	}
	if o.Shipping != "" {
		fee := "Miễn phí"
		if o.ShippingTotal > 0 {
			fee = n.money(o.ShippingTotal)
		}
		l.Sums = append(l.Sums, row{Name: "Phí ship", Value: fee})
	}
	if o.TaxTotal > 0 && !o.TaxIncluded {
		l.Sums = append(l.Sums, row{Name: "Thuế VAT", Value: n.money(o.TaxTotal)})
	}
	l.Total = n.money(o.Total)
	if o.TaxTotal > 0 && o.TaxIncluded {
		l.TaxIncluded = n.money(o.TaxTotal)
	}

	if o.Pickup != "" {
		l.Facts = append(l.Facts, row{Name: "Nhận hàng tại", Value: o.Pickup})
	} else if where := join(", ", o.Address.Address1, o.Address.Ward, o.Address.City); where != "" {
		l.Facts = append(l.Facts, row{Name: "Giao đến", Value: join(", ", join(" ", o.Address.LastName, o.Address.FirstName), readable(o.Address.Phone), where)})
	}
	if o.Shipping != "" {
		l.Facts = append(l.Facts, row{Name: "Cách giao", Value: join(", ", o.Shipping, arrival)})
	}
	return l, nil
}

func (w *Worker) writeShipped(ctx context.Context, n news) (*letter, error) {
	products, err := rest.Rows[product](ctx, w.pool, `SELECT l.title, `+variantTitle+`, x.quantity::bigint AS quantity, 0::bigint AS amount, `+image+` AS image_id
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
	what := "Đơn"
	if p.Swapped {
		what = "Món đổi của đơn"
	} else if p.Part {
		what = "Một phần đơn"
	}
	l := &letter{
		Subject: fmt.Sprintf("%s %s đang trên đường tới bạn", what, n.Number),
		Text:    []string{"Shop vừa gửi hàng cho bạn."},
		Lists:   []list{{Title: "Trong kiện này", Items: w.list(n, products, false)}},
	}
	l.Title = l.Subject
	if p.More {
		l.Text[0] += " Những món còn lại được gửi sau, shop sẽ báo bạn lúc đó."
	}
	if n.Due > 0 && n.PaymentMethod == "cod" {
		l.Text = append(l.Text, fmt.Sprintf("Đơn còn %s, bạn trả cho người giao khi nhận hàng.", n.money(n.Due)))
	}
	if p.Carrier != "" {
		l.Facts = append(l.Facts, row{Name: "Đơn vị vận chuyển", Value: p.Carrier})
	}
	if p.TrackingNumber != "" {
		l.Facts = append(l.Facts, row{Name: "Mã vận đơn", Value: p.TrackingNumber})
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
	back, err := rest.Rows[product](ctx, w.pool, `SELECT l.title, `+variantTitle+`, x.quantity::bigint AS quantity, 0::bigint AS amount, `+image+` AS image_id
		FROM return_line x JOIN fulfillment_order_line o ON o.id = x.fulfillment_order_line_id JOIN order_line l ON l.id = o.order_line_id
		WHERE x.return_id = $1 ORDER BY x.id`, r.ID)
	if err != nil {
		return nil, err
	}
	instead, err := rest.Rows[product](ctx, w.pool, `SELECT l.title, `+variantTitle+`, l.quantity::bigint AS quantity, 0::bigint AS amount, `+image+` AS image_id
		FROM exchange_line l WHERE l.return_id = $1 ORDER BY l.id`, r.ID)
	if err != nil {
		return nil, err
	}
	what := "trả hàng"
	if len(instead) > 0 {
		what = "đổi hàng"
	}

	l := &letter{Lists: []list{{Title: "Gửi về", Items: w.list(n, back, false)}}}
	if n.Type == declined {
		l.Subject = fmt.Sprintf("Shop không nhận yêu cầu %s %s", what, n.Return)
		if r.Reason != "" {
			l.Text = append(l.Text, "Lý do: "+r.Reason)
		}
		l.Text = append(l.Text, "Bạn không cần gửi hàng về. Nếu có gì chưa rõ, hãy liên hệ shop.")
		l.Lists[0].Title = "Món bạn muốn " + strings.TrimSuffix(what, " hàng")
	} else {
		l.Subject = fmt.Sprintf("Shop đã duyệt yêu cầu %s %s", what, n.Return)
		l.Text = append(l.Text, fmt.Sprintf("Bạn liên hệ shop để hẹn cách gửi hàng về, và ghi %s lên kiện hàng.", n.Return))
		switch {
		case len(instead) == 0:
			l.Text = append(l.Text, "Shop hoàn tiền sau khi nhận lại và kiểm tra hàng.")
		case r.ExchangeSent:
			l.Text = append(l.Text, "Món bạn đổi lấy được gửi cho bạn trong đơn này.")
		default:
			l.Text = append(l.Text, "Shop giữ sẵn món bạn đổi lấy, và gửi đi sau khi nhận lại hàng.")
		}
		if r.ShippingFee > 0 {
			l.Facts = append(l.Facts, row{Name: "Phí gửi trả bạn chịu", Value: n.money(r.ShippingFee)})
		}
	}
	l.Title = l.Subject
	if len(instead) > 0 {
		l.Lists = append(l.Lists, list{Title: "Đổi lấy", Items: w.list(n, instead, false)})
	}
	return l, nil
}

// readable writes +84901234567 the way people do: 0901 234 567.
func readable(phone string) string {
	number, ok := strings.CutPrefix(phone, "+84")
	if !ok || len(number) != 9 {
		return phone
	}
	return "0" + number[:3] + " " + number[3:6] + " " + number[6:]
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
	zone        *time.Location
	day, minute string // Layouts.
}

func (n news) dates() (dates, error) {
	zone, err := time.LoadLocation(n.Timezone)
	d := dates{zone: zone, day: "2/1", minute: "15:04"}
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
	return strings.NewReplacer("AM", "SA", "PM", "CH").Replace(t.In(d.zone).Format(d.day + ", " + d.minute))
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
		return "nhận khoảng " + day(*least)
	}
	return "nhận khoảng " + day(*least) + " – " + day(*most)
}
