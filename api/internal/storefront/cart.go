package storefront

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"uuid"

	"github.com/danielgtaylor/huma/v2"
	"github.com/jackc/pgx/v5"
	"github.com/vanthao03596/bodego/api/internal/address"
	"github.com/vanthao03596/bodego/api/internal/country"
	"github.com/vanthao03596/bodego/api/internal/customer"
	"github.com/vanthao03596/bodego/api/internal/payment"
	"github.com/vanthao03596/bodego/api/internal/phone"
	"github.com/vanthao03596/bodego/api/internal/pricing"
	"github.com/vanthao03596/bodego/api/internal/rest"
	"github.com/vanthao03596/bodego/api/internal/store"
	"github.com/vanthao03596/bodego/api/internal/text"
)

const (
	// maxQuantity is the most of one variant in an order. Larger orders are for staff to agree on.
	maxQuantity = 10
	maxLines    = 50
	maxCodes    = 5
)

// Cart is what a customer is about to order, at today's prices.
type Cart struct {
	ID            string        `json:"id"`
	Lines         []CartLine    `json:"lines" nullable:"false"`
	Codes         []string      `json:"codes" nullable:"false" doc:"The discount codes that apply."`
	Shipping      []CartShip    `json:"shipping" nullable:"false" doc:"The ways to deliver to the address."`
	ShippingID    int64         `json:"shippingId" doc:"The chosen one, 0 if there is none."`
	NeedsShipping bool          `json:"needsShipping" doc:"False when nothing in it has to be delivered."`
	Details       CartDetails   `json:"details"`
	Count         int64         `json:"count"`
	Subtotal      int64         `json:"subtotal"`
	DiscountTotal int64         `json:"discountTotal"`
	ShippingTotal int64         `json:"shippingTotal"`
	TaxTotal      int64         `json:"taxTotal"`
	TaxIncluded   bool          `json:"taxIncluded" doc:"Whether the tax is part of the prices, and not added to them."`
	Total         int64         `json:"total"`
	FreeFrom      *int64        `json:"freeFrom" doc:"The chosen way to deliver is free for this much, after discounts on the goods. Null if it never is."`
	InStock       bool          `json:"inStock" doc:"False when no single location has everything."`
	Notice        string        `json:"notice" doc:"What the shop changed in the cart, if anything."`
	Problems      []CartProblem `json:"problems" nullable:"false" doc:"What can't be right in details that were just saved. Those parts aren't in the cart."`
}

// CartProblem says what's wrong with one of its details.
type CartProblem struct {
	Field   string `json:"field"`
	Message string `json:"message"`
}

// CartLine is one variant in the cart.
type CartLine struct {
	ID             int64      `json:"id"`
	VariantID      int64      `json:"variantId"`
	ProductID      int64      `json:"-"`
	Handle         string     `json:"handle"`
	Title          string     `json:"title"`
	VariantTitle   string     `json:"variantTitle" doc:"Empty when there is nothing to choose."`
	ImageID        *uuid.UUID `json:"imageId"`
	Quantity       int64      `json:"quantity"`
	Available      *int64     `json:"available"`
	UnitPrice      int64      `json:"unitPrice"`
	CompareAtPrice *int64     `json:"compareAtPrice"`
	Discount       int64      `json:"discount" doc:"Taken off the whole line."`
}

// CartShip is a way to deliver the cart.
type CartShip struct {
	ID      int64  `json:"id"`
	Name    string `json:"name"`
	Price   int64  `json:"price"`
	MinDays *int16 `json:"minDays"`
	MaxDays *int16 `json:"maxDays"`
}

// CartDetails is who gets the order, and where: in the shop's country. See address.Address for its parts.
type CartDetails struct {
	Name       string `json:"name" maxLength:"150"`
	Phone      string `json:"phone" maxLength:"30"`
	Email      string `json:"email" maxLength:"200" required:"false" doc:"Where they want to hear about the order. Empty if nowhere."`
	Address1   string `json:"address1" maxLength:"300"`
	Address2   string `json:"address2" maxLength:"100" required:"false"`
	Ward       string `json:"ward" maxLength:"100" required:"false"`
	City       string `json:"city" maxLength:"100" required:"false"`
	State      string `json:"state" maxLength:"100" required:"false"`
	Postcode   string `json:"postcode" maxLength:"20" required:"false"`
	Note       string `json:"note" maxLength:"1000"`
	ShippingID int64  `json:"shippingId" minimum:"0" required:"false"`
}

type cartID struct {
	ID string `path:"id" format:"uuid"`
}

type cartInput[T any] struct {
	ID   string `path:"id" format:"uuid"`
	Body T
}

type addBody struct {
	VariantID int64 `json:"variantId" minimum:"1"`
	Quantity  int64 `json:"quantity" minimum:"1" maximum:"10"`
}

type codeBody struct {
	Code string `json:"code" minLength:"1" maxLength:"100"`
}

type orderBody struct {
	Details       CartDetails `json:"details"`
	PaymentMethod string      `json:"paymentMethod" enum:"cod,bank_transfer,online" doc:"One of the shop's paymentMethods."`
	Total         int64       `json:"total" doc:"The total on screen. The order is refused if the real one differs."`
}

// AddressForm is what the checkout asks for.
type AddressForm struct {
	Country string        `json:"country" doc:"The shop's: it delivers within one country."`
	Rules   address.Rules `json:"rules"`
}

func (s *service) registerCart(api huma.API) {
	handle(s, api, http.MethodGet, "/address-form", "Get the parts of an address", func(ctx context.Context, _ *struct{}) (*rest.Output[AddressForm], error) {
		shop, err := country.OfShop(ctx, s.pool)
		return rest.Reply(AddressForm{Country: shop, Rules: address.RulesFor(shop)}, err)
	})
	handle(s, api, http.MethodPost, "/carts", "Start a cart with a product", func(ctx context.Context, in *rest.Input[addBody]) (*rest.Output[Cart], error) {
		m, err := s.market(ctx)
		if err != nil {
			return nil, err
		}
		var id string
		// The country alone is enough to show what delivery costs before there is an address.
		if err := s.pool.QueryRow(ctx, `INSERT INTO cart (currency, channel_id, shipping_address) SELECT $1, $2, jsonb_build_object('country', country) FROM regional_setting RETURNING id::text`,
			m.currency, m.channel).Scan(&id); err != nil {
			return nil, err
		}
		return s.changed(ctx, id, s.add(ctx, id, in.Body))
	})
	handle(s, api, http.MethodGet, "/carts/{id}", "Get a cart", func(ctx context.Context, in *cartID) (*rest.Output[Cart], error) {
		return s.changed(ctx, in.ID, nil)
	})
	handle(s, api, http.MethodPost, "/carts/{id}/lines", "Add a product to a cart", func(ctx context.Context, in *cartInput[addBody]) (*rest.Output[Cart], error) {
		return s.changed(ctx, in.ID, s.add(ctx, in.ID, in.Body))
	})
	handle(s, api, http.MethodPatch, "/carts/{id}/lines/{line}", "Change how many", func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Line int64  `path:"line" minimum:"1"`
		Body struct {
			Quantity int64 `json:"quantity" minimum:"0" maximum:"10" doc:"0 removes it."`
		}
	}) (*rest.Output[Cart], error) {
		return s.changed(ctx, in.ID, s.setQuantity(ctx, in.ID, in.Line, in.Body.Quantity))
	})
	handle(s, api, http.MethodPut, "/carts/{id}/details", "Save who gets it and where", func(ctx context.Context, in *cartInput[CartDetails]) (*rest.Output[Cart], error) {
		problems, err := s.saveDetails(ctx, in.ID, in.Body, false)
		out, err := s.changed(ctx, in.ID, err)
		if err != nil || len(problems) == 0 {
			return out, err
		}
		language, err := s.language(ctx)
		for _, problem := range problems {
			out.Body.Problems = append(out.Body.Problems, CartProblem{problem.Field, problem.In(language)})
		}
		return out, err
	})
	handle(s, api, http.MethodPost, "/carts/{id}/codes", "Use a discount code", func(ctx context.Context, in *cartInput[codeBody]) (*rest.Output[Cart], error) {
		return s.changed(ctx, in.ID, s.useCode(ctx, in.ID, strings.TrimSpace(in.Body.Code)))
	})
	handle(s, api, http.MethodDelete, "/carts/{id}/codes/{code}", "Stop using a discount code", func(ctx context.Context, in *struct {
		ID   string `path:"id" format:"uuid"`
		Code string `path:"code" maxLength:"100"`
	}) (*rest.Output[Cart], error) {
		if err := s.open(ctx, s.pool, in.ID); err != nil {
			return nil, err
		}
		return s.changed(ctx, in.ID, s.dropCode(ctx, in.ID, in.Code))
	})
	handle(s, api, http.MethodPost, "/carts/{id}/order", "Place the order", func(ctx context.Context, in *cartInput[orderBody]) (*rest.Output[Order], error) {
		return rest.Reply(s.placeOrder(ctx, in.ID, in.Body))
	})
}

// open finds a customer's own cart that isn't ordered yet, and marks it as used just now, in the language of the page.
func (s *service) open(ctx context.Context, db rest.DB, id string) error {
	err := rest.Changed(db.Exec(ctx, `UPDATE cart SET updated_at = now(), language = coalesce(nullif($2, ''), language) WHERE id = $1 AND status = 'active' AND NOT draft`,
		id, text.Asked(ctx)))
	if errors.Is(err, pgx.ErrNoRows) {
		return store.ErrCartNotFound
	}
	return err
}

func (s *service) changed(ctx context.Context, id string, err error) (*rest.Output[Cart], error) {
	if err != nil {
		return nil, err
	}
	return rest.Reply(s.read(ctx, id))
}

func (s *service) add(ctx context.Context, id string, in addBody) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.open(ctx, tx, id); err != nil {
			return err
		}
		var onSale bool
		var most *int64
		var had, others int64
		if err := tx.QueryRow(ctx, `
			SELECT p.status = 'active' AND on_channel(p.id, c.channel_id) AND variant_price(v.id, 1, c.currency, c.channel_id, c.customer_id) IS NOT NULL, `+available+`,
			       coalesce((SELECT sum(quantity) FROM cart_line WHERE cart_id = c.id AND variant_id = v.id), 0),
			       (SELECT count(*) FROM cart_line WHERE cart_id = c.id AND variant_id <> v.id)
			FROM product_variant v JOIN product p ON p.id = v.product_id JOIN inventory_item i ON i.id = v.inventory_item_id, cart c
			WHERE v.id = $1 AND c.id = $2`, in.VariantID, id).Scan(&onSale, &most, &had, &others); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if !onSale {
			return conflict("Sản phẩm này vừa ngừng bán.")
		}
		if others >= maxLines {
			return conflict("Giỏ hàng chứa được tối đa %d sản phẩm khác nhau.", maxLines)
		}
		if err := enough(most, had, had+in.Quantity); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO cart_line (cart_id, variant_id, quantity) VALUES ($1, $2, $3)
			ON CONFLICT (cart_id, variant_id, properties_hash) DO UPDATE SET quantity = cart_line.quantity + EXCLUDED.quantity`, id, in.VariantID, in.Quantity)
		return err
	})
}

// enough refuses more than there is. Taking some out is always possible.
func enough(most *int64, had, want int64) error {
	switch {
	case want <= had:
		return nil
	case most != nil && *most == 0:
		return conflict("Sản phẩm này vừa hết hàng.")
	case most != nil && want > *most && had > 0:
		return conflict("Chỉ còn %d chiếc, trong giỏ của bạn đã có %d.", *most, had)
	case most != nil && want > *most:
		return conflict("Chỉ còn %d chiếc.", *most)
	case want > maxQuantity:
		return conflict("Mỗi đơn đặt được tối đa %d chiếc cùng loại. Cần nhiều hơn, hãy nhắn shop.", maxQuantity)
	}
	return nil
}

func (s *service) setQuantity(ctx context.Context, id string, line, quantity int64) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		if err := s.open(ctx, tx, id); err != nil {
			return err
		}
		if quantity == 0 {
			_, err := tx.Exec(ctx, `DELETE FROM cart_line WHERE cart_id = $1 AND id = $2`, id, line)
			return err
		}
		var most *int64
		var had int64
		err := tx.QueryRow(ctx, `SELECT `+available+`, l.quantity FROM cart_line l JOIN product_variant v ON v.id = l.variant_id
			JOIN inventory_item i ON i.id = v.inventory_item_id WHERE l.cart_id = $1 AND l.id = $2`, id, line).Scan(&most, &had)
		if errors.Is(err, pgx.ErrNoRows) { // Taken out in another tab.
			return conflict("Sản phẩm này không còn trong giỏ.")
		}
		if err != nil {
			return err
		}
		if err := enough(most, had, quantity); err != nil {
			return err
		}
		_, err = tx.Exec(ctx, `UPDATE cart_line SET quantity = $2 WHERE id = $1`, line, quantity)
		return err
	})
}

// vietnamese is a mobile number, or a landline with its area code. A courier can't
// call one with a digit too many.
var vietnamese = regexp.MustCompile(`^\+84([35789]\d{8}|2\d{9})$`)

// saveDetails keeps what the customer has typed so far, and says what can't be right. To order, that and
// anything that's missing is an error.
func (s *service) saveDetails(ctx context.Context, id string, in CartDetails, complete bool) ([]address.Problem, error) {
	for _, field := range []*string{&in.Name, &in.Phone, &in.Email, &in.Address1, &in.Address2, &in.Ward, &in.City, &in.State, &in.Postcode, &in.Note} {
		*field = strings.TrimSpace(strings.Map(func(r rune) rune {
			if unicode.IsControl(r) && r != '\n' { // Postgres refuses some of these.
				return -1
			}
			return r
		}, *field))
	}
	shop, err := country.OfShop(ctx, s.pool)
	if err != nil {
		return nil, err
	}
	to := address.Address{Phone: in.Phone, Address1: in.Address1, Address2: in.Address2, Ward: in.Ward, City: in.City, State: in.State, Postcode: in.Postcode, Country: shop}
	to.SetFullName(in.Name)
	problems := to.Tidy(shop)
	if strings.HasPrefix(to.Phone, "+84") && !vietnamese.MatchString(to.Phone) {
		problems = append(problems, address.Problem{Field: "phone", Message: text.New("Số điện thoại thiếu hoặc thừa số. Hãy kiểm tra lại.")})
	}
	if in.Email != "" && !customer.ValidEmail(in.Email) {
		problems = append(problems, address.Problem{Field: "email", Message: text.New("Email này chưa đúng. Sửa lại hoặc để trống.")})
	}
	if complete {
		if problems = append(missing(in.Name, to), problems...); len(problems) > 0 {
			return nil, invalid(problems[0].Field, problems[0].Message)
		}
	}
	for _, problem := range problems { // Still being typed.
		switch problem.Field {
		case "phone":
			to.Phone = ""
		case "state":
			to.State = ""
		case "postcode":
			to.Postcode = ""
		case "email":
			in.Email = ""
		}
	}
	if err := s.open(ctx, s.pool, id); err != nil {
		return nil, err
	}
	_, err = s.pool.Exec(ctx, `UPDATE cart SET phone = nullif($2, ''), shipping_address = $3, note = nullif($4, ''), email = nullif(lower($6), ''),
		shipping_method_id = coalesce((SELECT id FROM shipping_method WHERE id = $5), shipping_method_id) WHERE id = $1 AND status = 'active'`, id, to.Phone, to, in.Note, in.ShippingID, in.Email)
	return problems, err
}

// missing says what an order can't do without.
func missing(name string, to address.Address) (problems []address.Problem) {
	if name == "" {
		problems = append(problems, address.Problem{Field: "name", Message: text.New("Nhập họ tên người nhận.")})
	}
	if to.Phone == "" {
		problems = append(problems, address.Problem{Field: "phone", Message: text.New("Nhập số điện thoại để shop gọi khi giao.")})
	}
	messages := map[string]string{
		"address1": "Nhập số nhà và tên đường.", "ward": "Nhập khu vực trong thành phố.", "city": "Nhập thành phố.", "state": "Chọn bang, tỉnh.", "postcode": "Nhập mã bưu chính.",
	}
	if to.Country == "VN" {
		messages["city"], messages["ward"] = "Chọn tỉnh, thành phố.", "Chọn phường, xã."
	}
	for _, field := range to.Missing() {
		problems = append(problems, address.Problem{Field: field, Message: text.New(messages[field])})
	}
	return problems
}

// refusals say why a code can't be used.
var refusals = map[pricing.Reason]string{
	pricing.ReasonNotStarted:     "Mã này chưa tới ngày dùng.",
	pricing.ReasonExpired:        "Mã này đã hết hạn.",
	pricing.ReasonUsageLimit:     "Mã này đã hết lượt dùng.",
	pricing.ReasonAlreadyUsed:    "Bạn đã dùng mã này rồi.",
	pricing.ReasonNotForCustomer: "Mã này chỉ dành cho một số khách hàng.",
	pricing.ReasonNoMatchingItem: "Mã này không áp dụng cho sản phẩm trong giỏ.",
	pricing.ReasonMinimumNotMet:  "Giỏ hàng chưa đủ điều kiện dùng mã này.",
	pricing.ReasonChooseShipping: "Mã này giảm phí ship. Hãy chọn cách giao trước.",
	pricing.ReasonShippingTooBig: "Mã này không áp dụng cho cách giao đang chọn.",
	pricing.ReasonNoEffect:       "Mã này không giảm thêm được gì cho giỏ hàng.",
	pricing.ReasonBetterChosen:   "Giỏ hàng đang có ưu đãi tốt hơn mã này.",
}

func (s *service) useCode(ctx context.Context, id, code string) error {
	if err := s.open(ctx, s.pool, id); err != nil {
		return err
	}
	var had bool
	var count int
	var codeID int64
	err := s.pool.QueryRow(ctx, `SELECT k.id, EXISTS (SELECT 1 FROM cart_discount_code WHERE cart_id = $1 AND discount_code_id = k.id),
		(SELECT count(*) FROM cart_discount_code WHERE cart_id = $1) FROM discount_code k WHERE lower(k.code) = lower($2)`, id, code).Scan(&codeID, &had, &count)
	if errors.Is(err, pgx.ErrNoRows) {
		return invalid("code", text.New("Không có mã này. Kiểm tra lại từng chữ."))
	}
	if err != nil || had {
		return err
	}
	if count >= maxCodes {
		return invalid("code", text.New("Mỗi đơn dùng được tối đa %d mã.", maxCodes))
	}
	if _, err := s.pool.Exec(ctx, `INSERT INTO cart_discount_code (cart_id, discount_code_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, id, codeID); err != nil {
		return err
	}
	res, err := s.quote(ctx, id)
	if err == nil {
		for _, one := range res.Codes {
			if strings.EqualFold(one.Code, code) && !one.Applied {
				err = invalid("code", text.New(refusals[one.Reason]))
			}
		}
	}
	if err != nil { // A code that does nothing would only be confusing in the cart.
		return errors.Join(err, s.dropCode(ctx, id, code))
	}
	return nil
}

func (s *service) dropCode(ctx context.Context, id, code string) error {
	_, err := s.pool.Exec(ctx, `DELETE FROM cart_discount_code WHERE cart_id = $1 AND discount_code_id IN (SELECT id FROM discount_code WHERE lower(code) = lower($2))`, id, code)
	return err
}

// quote works out the price, with the cheapest delivery if none is chosen or
// the chosen one isn't available at this address.
func (s *service) quote(ctx context.Context, id string) (*pricing.Result, error) {
	res, err := s.shop.Quote(ctx, id)
	if err != nil || !res.NeedsShipping || len(res.ShippingOptions) == 0 {
		return res, err
	}
	best := res.ShippingOptions[0]
	for _, option := range res.ShippingOptions {
		if option.Price < best.Price {
			best = option
		}
	}
	if _, err := s.pool.Exec(ctx, `UPDATE cart SET shipping_method_id = $2 WHERE id = $1 AND status = 'active'`, id, best.MethodID); err != nil {
		return nil, err
	}
	return s.shop.Quote(ctx, id)
}

// read works out what the cart costs now. Products that went off sale leave it.
func (s *service) read(ctx context.Context, id string) (Cart, error) {
	out := Cart{ID: id, Lines: []CartLine{}, Codes: []string{}, Shipping: []CartShip{}, Problems: []CartProblem{}, InStock: true}
	var to address.Address
	var active bool
	err := s.pool.QueryRow(ctx, `SELECT status = 'active', coalesce(shipping_address, '{}'), coalesce(note, ''), coalesce(email, '') FROM cart WHERE id = $1 AND NOT draft`, id).
		Scan(&active, &to, &out.Details.Note, &out.Details.Email)
	if errors.Is(err, pgx.ErrNoRows) || err == nil && !active {
		return out, store.ErrCartNotFound
	}
	if err != nil {
		return out, err
	}
	d := &out.Details
	d.Name, d.Phone, d.Address1, d.Address2 = to.FullName(), phone.Format(to.Phone, to.Country), to.Address1, to.Address2
	d.Ward, d.City, d.State, d.Postcode = to.Ward, to.City, to.State, to.Postcode

	res, err := s.quote(ctx, id)
	var business *store.OrderError
	var notices []*text.Message
	if errors.As(err, &business) && business.Code == "ITEM_UNAVAILABLE" {
		var gone *text.Message
		if gone, err = s.removeGone(ctx, id, business.Detail); err == nil {
			notices = append(notices, gone)
			res, err = s.quote(ctx, id)
		}
	}
	if errors.Is(err, store.ErrCartEmpty) {
		out.Notice, err = s.notice(ctx, notices)
		return out, err
	}
	if err != nil {
		return out, err
	}

	q := res.Quote
	out.Subtotal, out.DiscountTotal, out.ShippingTotal, out.TaxTotal, out.Total = q.Subtotal, q.DiscountTotal, q.ShippingTotal, q.TaxTotal, q.Total
	out.TaxIncluded = q.TaxIncluded
	for _, code := range res.Codes {
		if code.Applied {
			out.Codes = append(out.Codes, code.Code)
			continue
		}
		// It fitted when it was added. Left in the cart, it would come and go without a word.
		if err := s.dropCode(ctx, id, code.Code); err != nil {
			return out, err
		}
		notices = append(notices, text.New("Đã bỏ mã %s.", code.Code), text.New(refusals[code.Reason]))
	}
	if out.Notice, err = s.notice(ctx, notices); err != nil {
		return out, err
	}
	out.NeedsShipping = res.NeedsShipping || len(res.ShippingOptions) > 0
	for _, o := range res.ShippingOptions {
		out.Shipping = append(out.Shipping, CartShip{ID: o.MethodID, Name: o.Name, Price: o.Price, MinDays: o.MinDays, MaxDays: o.MaxDays})
	}
	type price struct{ unit, discount int64 }
	prices := map[int64]price{}
	for _, line := range q.Lines {
		var off int64
		for _, amount := range line.Allocations {
			off += amount
		}
		prices[line.CartLineID] = price{line.UnitPrice, off}
	}
	if out.Lines, err = rest.Rows[CartLine](ctx, s.pool, `
		SELECT l.id, v.id AS variant_id, p.id AS product_id, p.handle, p.title, CASE WHEN v.title = 'Default Title' THEN '' ELSE v.title END AS variant_title,
		       coalesce(v.image_id, (SELECT image_id FROM product_image WHERE product_id = p.id ORDER BY position LIMIT 1)) AS image_id,
		       l.quantity, least(`+available+`, $2) AS available, 0::bigint AS unit_price, v.compare_at_price, 0::bigint AS discount
		FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN product p ON p.id = v.product_id JOIN inventory_item i ON i.id = v.inventory_item_id
		WHERE l.cart_id = $1 ORDER BY l.id`, id, maxQuantity); err != nil {
		return out, err
	}
	for i := range out.Lines {
		line := &out.Lines[i]
		line.UnitPrice, line.Discount = prices[line.ID].unit, prices[line.ID].discount
		if line.CompareAtPrice != nil && *line.CompareAtPrice <= line.UnitPrice {
			line.CompareAtPrice = nil
		}
		out.Count += line.Quantity
	}
	if err := s.pool.QueryRow(ctx, `SELECT coalesce(shipping_method_id, 0), (SELECT free_from FROM shipping_method WHERE id = shipping_method_id AND id = ANY ($2)) FROM cart WHERE id = $1`,
		id, methods(res)).Scan(&out.ShippingID, &out.FreeFrom); err != nil {
		return out, err
	}
	if res.NeedsShipping {
		out.ShippingID = 0
	}
	if out.InStock, err = s.shop.InStock(ctx, id); err != nil {
		return out, err
	}
	names, err := s.names(ctx)
	if err != nil {
		return out, err
	}
	for i := range out.Lines {
		names.Product(out.Lines[i].ProductID, &out.Lines[i].Title)
		names.Variant(&out.Lines[i].VariantTitle)
	}
	for i := range out.Shipping {
		names.Word("delivery", &out.Shipping[i].Name)
	}
	return out, names.Apply(ctx, s.pool)
}

func methods(res *pricing.Result) []int64 {
	ids := []int64{}
	for _, option := range res.ShippingOptions {
		ids = append(ids, option.MethodID)
	}
	return ids
}

// notice says what the shop changed in the cart, one sentence after the other.
func (s *service) notice(ctx context.Context, sentences []*text.Message) (string, error) {
	if len(sentences) == 0 {
		return "", nil
	}
	language, err := s.language(ctx)
	said := make([]string, len(sentences))
	for i, sentence := range sentences {
		said[i] = sentence.In(language)
	}
	return strings.Join(said, " "), err
}

func (s *service) removeGone(ctx context.Context, id, detail string) (notice *text.Message, err error) {
	var gone struct {
		Lines []int64 `json:"cart_line_ids"`
	}
	if err := json.Unmarshal([]byte(detail), &gone); err != nil {
		return nil, err
	}
	products, err := rest.Rows[struct {
		ID    int64
		Title string
	}](ctx, s.pool, `WITH gone AS (DELETE FROM cart_line WHERE cart_id = $1 AND id = ANY ($2) RETURNING variant_id)
		SELECT DISTINCT p.id, p.title FROM gone JOIN product_variant v ON v.id = gone.variant_id JOIN product p ON p.id = v.product_id ORDER BY p.title`, id, gone.Lines)
	if err != nil {
		return nil, err
	}
	names, err := s.names(ctx)
	if err != nil {
		return nil, err
	}
	titles := make([]string, len(products))
	for i, p := range products {
		titles[i] = p.Title
		names.Product(p.ID, &titles[i])
	}
	if err := names.Apply(ctx, s.pool); err != nil {
		return nil, err
	}
	return text.New("%s đã ngừng bán nên được bỏ khỏi giỏ.", strings.Join(titles, ", ")), nil
}

func (s *service) placeOrder(ctx context.Context, id string, in orderBody) (Order, error) {
	var completed bool
	err := s.pool.QueryRow(ctx, `SELECT status = 'completed' FROM cart WHERE id = $1 AND NOT draft`, id).Scan(&completed)
	if errors.Is(err, pgx.ErrNoRows) {
		return Order{}, store.ErrCartNotFound
	}
	if err != nil {
		return Order{}, err
	}
	if !completed {
		if _, err := s.saveDetails(ctx, id, in.Details, true); err != nil {
			return Order{}, err
		}
		methods, err := s.payments.Methods(ctx)
		if err != nil {
			return Order{}, err
		}
		if !slices.Contains(methods, in.PaymentMethod) {
			return Order{}, conflict("Shop vừa ngừng nhận cách thanh toán này. Hãy chọn cách khác.")
		}
		if in.PaymentMethod == payment.Online {
			in.PaymentMethod = s.payments.Name()
		}
		if _, err := s.pool.Exec(ctx, `UPDATE cart SET payment_method = $2 WHERE id = $1 AND status = 'active'`, id, in.PaymentMethod); err != nil {
			return Order{}, err
		}
		if _, err := s.quote(ctx, id); err != nil && !errors.Is(err, store.ErrCartCompleted) {
			return Order{}, err
		}
		var kept bool
		if err := s.pool.QueryRow(ctx, `SELECT $2 = 0 OR shipping_method_id = $2 OR shipping_method_id IS NULL OR status <> 'active' FROM cart WHERE id = $1`, id, in.Details.ShippingID).Scan(&kept); err != nil {
			return Order{}, err
		}
		if !kept {
			return Order{}, conflict("Cách giao bạn chọn không còn dùng được cho đơn này. Hãy chọn lại.")
		}
	}
	// Ordering twice, for example with two taps, gives the same order.
	if _, _, err := s.shop.Checkout(ctx, id, in.Total); err != nil {
		return Order{}, err
	}
	return s.orderOf(ctx, id)
}
