package main

import (
	"fmt"
	"html"
	"net/url"
	"regexp"
	"strings"
	"testing"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/email/smtptest"
	"github.com/vanthao03596/bodego/api/internal/payment/stripetest"
)

var vietnamese = regexp.MustCompile(`[À-ỹ]`)

// A shop that speaks English does so wherever customers read something: errors, filters, emails and the
// payment page, whatever language the staff chose.
func TestEnglishForCustomers(t *testing.T) {
	server := smtptest.New(t)
	staff, visitor, p := openWebsite(t, withEmails(server))
	staff.app.startJobs(t)
	inEnglish := func(what, text string, says ...string) {
		t.Helper()
		text = strings.ReplaceAll(html.UnescapeString(text), "Tiệm Áo", "The shop's name")
		if found := vietnamese.FindString(text); found != "" {
			t.Errorf("%s has %q: %s", what, found, text)
		}
		for _, words := range says {
			if !strings.Contains(text, words) {
				t.Errorf("%s doesn't say %q: %s", what, words, text)
			}
		}
	}

	var settings struct{ Language string }
	staff.want(200, "GET", "/v1/regional-settings", "").decode(t, &settings)
	if settings.Language != "vi" {
		t.Errorf("a new shop speaks %q", settings.Language)
	}
	staff.want(422, "PATCH", "/v1/regional-settings", `{"language":"xx"}`)
	staff.want(200, "PATCH", "/v1/regional-settings", `{"country":"US","currency":"USD","language":"en","timezone":"America/New_York","timeFormat":"12h"}`)
	staff.want(200, "PATCH", "/v1/me", `{"language":"vi"}`)
	visitor.want(200, "GET", "/v1/store/shop", "").decode(t, &settings)
	if settings.Language != "en" {
		t.Errorf("the website speaks %q", settings.Language)
	}
	staff.want(201, "POST", "/v1/shipping-zones", `{"name":"US","regions":[{"country":"US","city":"*"}],
		"methods":[{"name":"UPS","active":true,"rateBasis":"flat","freeFrom":null,"minDays":1,"maxDays":3,"rates":[{"fromValue":0,"price":900}]}]}`)

	lined := newSpec(t, staff, `{"name":"Lined","type":"boolean","filter":true}`)
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), fmt.Sprintf(`{"specs":[{"id":%d,"yes":true}]}`, lined.ID))
	var list struct{ Total int }
	res := visitor.want(200, "GET", "/v1/store/products?values=Lined:yes", "")
	inEnglish("the filter", res.body, `"name":"yes"`)
	if res.decode(t, &list); list.Total != 1 {
		t.Errorf("%d products are lined", list.Total)
	}

	variant := p.Variants[0].ID
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, variant)).decode(t, &c)
	cart := "/v1/store/carts/" + c.ID
	const mary = `{"name":"Mary Smith","note":"","phone":"4155552671","email":"mary@example.com","address1":"1 Market St","city":"San Francisco","state":"CA","postcode":"94105"}`
	order := func(details string, total int64) string {
		return fmt.Sprintf(`{"details":%s,"paymentMethod":"bank_transfer","total":%d}`, details, total)
	}
	for _, refused := range []struct {
		status             int
		method, path, body string
		says               string
	}{
		{409, "POST", cart + "/lines", fmt.Sprintf(`{"variantId":%d,"quantity":10}`, variant), "your cart already has 1."},
		{409, "PATCH", fmt.Sprintf("%s/lines/%d", cart, c.Lines[0].ID+1), `{"quantity":1}`, "no longer in your cart"},
		{422, "POST", cart + "/codes", `{"code":"NOPE"}`, "This code doesn't exist"},
		{409, "POST", cart + "/order", order(mary, c.Total+1), "The total has just changed"},
		{422, "POST", cart + "/order", order(strings.Replace(mary, "94105", "9410", 1), c.Total), "This ZIP code isn't right. Enter one such as "},
		{422, "POST", cart + "/order", order(strings.Replace(mary, "Mary Smith", "", 1), c.Total), "Enter the recipient's name."},
		{422, "POST", "/v1/store/orders/lookup", `{"number":"1001","phone":"12"}`, "Enter a phone number, such as ("},
		{404, "POST", "/v1/store/orders/lookup", `{"number":"1001","phone":"4155552671"}`, "We can't find this order"},
		{404, "GET", "/v1/store/carts/" + uuid.New().String(), "", "This cart no longer exists."},
	} {
		inEnglish(refused.says, visitor.want(refused.status, refused.method, refused.path, refused.body).body, refused.says)
	}
	inEnglish("a wrong number", visitor.want(200, "PUT", cart+"/details", strings.Replace(mary, "4155552671", "12", 1)).body, "Enter a phone number, such as (")

	// What the shop changes by itself.
	staff.want(201, "POST", "/v1/discounts", `{"title":"Less","method":"code","codes":["LESS"],"kind":"amount_off_order","valueType":"fixed","value":1000,"startsAt":"2026-01-01T00:00:00Z"}`)
	visitor.want(200, "POST", cart+"/codes", `{"code":"LESS"}`)
	if _, err := staff.app.pool.Exec(t.Context(), `UPDATE discount SET ends_at = '2026-01-02T00:00:00Z'`); err != nil {
		t.Fatal(err)
	}
	inEnglish("the notice", visitor.want(200, "GET", cart, "").body, `"notice":"The code LESS was removed. This code has expired."`)

	placed := func(payment string) (address string, o storeOrder) {
		return buyFor(t, visitor, variant, 1, mary, payment)
	}
	page, o := placed("bank_transfer")
	const to = "mary@example.com"
	m := server.Next(t)
	says(t, m, to, "Order "+o.Number+" is waiting for your bank transfer", website+"/orders/"+strings.Split(page, "/")[4], "Please transfer $", "Please pay before ",
		"Quantity 1", "Delivery method", "UPS", "Replies to this email aren't read.", "!arrives around")
	inEnglish("the email", m.Subject+m.Text+m.HTML)
	if !strings.Contains(m.HTML, `<html lang="en">`) || !regexp.MustCompile(` (AM|PM)\.`).MatchString(m.Text) {
		t.Errorf("language and time: %s", m.Text)
	}

	page, o = placed("cod")
	m = server.Next(t)
	says(t, m, to, "We've received your order "+o.Number, "Thank you for your order. You pay $", "UPS, arrives around ")
	inEnglish("the email", m.Subject+m.Text+m.HTML)
	var orders struct {
		Items []struct {
			ID     int64
			Number string
		}
	}
	staff.want(200, "GET", "/v1/orders?dir=desc", "").decode(t, &orders)
	path := fmt.Sprintf("/v1/orders/%d", orders.Items[0].ID)
	var detail orderDetail
	staff.want(200, "GET", path, "").decode(t, &detail)
	line := detail.FulfillmentOrders[0].Lines[0].ID
	staff.want(200, "POST", path+"/fulfillments", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":1}],"carrier":"UPS","trackingNumber":"1Z"}`,
		uuid.New(), detail.FulfillmentOrders[0].ID, line)).decode(t, &detail)
	m = server.Next(t)
	says(t, m, to, "Order "+o.Number+" is on its way", "In this parcel", "Tracking number", "1Z", "to the courier")
	inEnglish("the email", m.Subject+m.Text+m.HTML)

	parcel := detail.Fulfillments[0].ID
	staff.want(200, "PATCH", "/v1/return-settings", `{"days":7}`)
	staff.want(200, "POST", fmt.Sprintf("%s/fulfillments/%d/delivery", path, parcel), `{"status":"delivered"}`)
	request := func(quantity int) string {
		return fmt.Sprintf(`{"key":"%s","items":[{"parcelId":%d,"lineId":%d,"quantity":%d,"reason":"other"}]}`, uuid.New(), parcel, line, quantity)
	}
	inEnglish("the request", visitor.want(409, "POST", page+"/returns", request(2)).body, "This order has just changed.")
	visitor.want(200, "POST", page+"/returns", request(1))
	staff.want(200, "GET", path, "").decode(t, &detail)
	staff.want(200, "POST", fmt.Sprintf("%s/returns/%d/decline", path, detail.Returns[0].ID), `{"reason":"Worn"}`)
	m = server.Next(t)
	says(t, m, to, "We can't accept your return "+o.Number+"-R1", "Reason: Worn", "What you wanted to return")
	inEnglish("the email", m.Subject+m.Text+m.HTML)

	var link struct{ URL string }
	unpaid := orders.Items[1]
	staff.want(200, "POST", fmt.Sprintf("/v1/orders/%d/payment-link", unpaid.ID), "").decode(t, &link)
	pay := strings.TrimPrefix(link.URL, staff.app.url)
	inEnglish("the page to pay", visitor.want(200, "GET", pay, "").body, `<html lang="en">`, "<title>Pay for order "+unpaid.Number+"</title>", "Amount to pay", "Test mode")
	inEnglish("a wrong link", visitor.want(404, "GET", "/pay/nope", "").body, "This payment link isn't right.")
	inEnglish("the gateway", visitor.want(200, "GET", "/payments/fake?"+url.Values{"language": {"en"}, "amount": {"1"}, "currency": {"USD"}, "country": {"US"}}.Encode(), "").body, "Pretend the payment works")

	if res := staff.want(422, "POST", "/v1/customers", `{"phone":"12"}`); !strings.Contains(res.body, "Nhập số điện thoại, ví dụ (") {
		t.Errorf("staff read: %s", res.body)
	}
}

// The website can have a page in another language than the shop's. It says so with each question.
func TestLanguageOfThePage(t *testing.T) {
	stripe := stripetest.New(t)
	staff, visitor, p := openWebsite(t, withStripe(stripe))
	says := func(language string, status int, method, path, body, words string) {
		t.Helper()
		if res := visitor.want(status, method, path, body, "Accept-Language", language); !strings.Contains(res.body, words) {
			t.Errorf("%s %s in %q: %s", method, path, language, res.body)
		}
	}
	lost := "/v1/store/carts/" + uuid.New().String()
	says("en", 404, "GET", lost, "", "This cart no longer exists.")
	says("xx", 404, "GET", lost, "", "Giỏ hàng này không còn nữa.")
	says("", 404, "GET", lost, "", "Giỏ hàng này không còn nữa.")
	says("en", 200, "GET", "/v1/store/shop", "", `"language":"vi"`)

	path, placed := buy(t, visitor, p.Variants[0].ID, 1, "", "online")
	id := strings.Split(path, "/")[4]
	// Going to pay in one language and then in the other: the page that was open closes.
	pays := func(language, own, name string) {
		t.Helper()
		says(language, 200, "POST", path+"/payment", "", "https://checkout.stripe.test/")
		form := stripe.Pages()[len(stripe.Pages())-1]
		if got := form.Get("cancel_url"); got != "https://shop.example"+own+id {
			t.Errorf("back from the payment in %s: %s", language, got)
		}
		if got := form.Get("line_items[0][price_data][product_data][name]"); form.Get("locale") != language || got != name+placed.Number {
			t.Errorf("the payment is in %s: %s", form.Get("locale"), got)
		}
	}
	pays("en", "/en/orders/", "Order ")
	pays("vi", "/don-hang/", "Đơn hàng ")
	staff.want(200, "PATCH", "/v1/regional-settings", `{"language":"en"}`)
	pays("en", "/orders/", "Order ")
	pays("vi", "/vi/don-hang/", "Đơn hàng ")
}

// An order remembers what its customer reads. The emails and the page to pay are in that, whatever the shop's own
// language is, and staff can correct it.
func TestLanguageOfTheOrder(t *testing.T) {
	server := smtptest.New(t)
	staff, visitor, p := openWebsite(t, withEmails(server))
	staff.app.startJobs(t)
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"title":"Áo lụa"}`)
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d/translations/en", p.ID), `{"translatedTitle":"Silk shirt","words":[{"kind":"option","name":"M","text":"Medium"}]}`)
	staff.want(204, "PUT", "/v1/translations/words", `{"language":"en","words":[{"kind":"delivery","name":"Giao hàng","text":"Standard"}]}`)
	const to = "mary@example.com"

	// They fill the cart in one language and order in another.
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, p.Variants[0].ID), "Accept-Language", "vi").decode(t, &c)
	var cart struct{ Language string }
	staff.want(200, "GET", "/v1/draft-orders/"+c.ID, "").decode(t, &cart)
	if cart.Language != "vi" {
		t.Errorf("the cart is in %q", cart.Language)
	}
	var placed storeOrder
	visitor.want(200, "POST", "/v1/store/carts/"+c.ID+"/order", fmt.Sprintf(`{"details":%s,"paymentMethod":"bank_transfer","total":%d}`,
		strings.Replace(receiver, "{", fmt.Sprintf(`{"email":%q,`, to), 1), c.Total), "Accept-Language", "en").decode(t, &placed)
	m := server.Next(t)
	says(t, m, to, "Order "+placed.Number+" is waiting for your bank transfer", website+"/en/orders/"+c.ID, "Silk shirt", "Medium. Quantity 1", "Standard", website+"/en", "!Áo lụa", "!Giao hàng")

	var orders struct {
		Items []struct{ ID, CustomerID int64 }
	}
	staff.want(200, "GET", "/v1/orders", "").decode(t, &orders)
	path := fmt.Sprintf("/v1/orders/%d", orders.Items[0].ID)
	var o struct {
		orderDetail
		Language   string
		CustomerID int64
	}
	staff.want(200, "GET", path, "").decode(t, &o)
	if o.Language != "en" {
		t.Errorf("the order is in %q", o.Language)
	}
	var customer struct{ Language *string }
	staff.want(200, "GET", fmt.Sprintf("/v1/customers/%d", o.CustomerID), "").decode(t, &customer)
	if customer.Language == nil || *customer.Language != "en" {
		t.Errorf("the customer reads %v", customer.Language)
	}
	var link struct{ URL string }
	staff.want(200, "POST", path+"/payment-link", "").decode(t, &link)
	pays := func(language, title, pay string) {
		t.Helper()
		page := strings.TrimPrefix(link.URL, staff.app.url)
		if body := html.UnescapeString(visitor.want(200, "GET", page, "").body); !strings.Contains(body, `<html lang="`+language+`">`) || !strings.Contains(body, title+placed.Number) {
			t.Errorf("the page to pay in %s: %s", language, body)
		}
		if body := visitor.want(200, "POST", page, "").body; !strings.Contains(body, pay) {
			t.Errorf("the gateway in %s: %s", language, body)
		}
	}
	pays("en", "Pay for order ", "Pretend the payment works")

	// Staff heard that it's the other one.
	staff.want(422, "PATCH", path, `{"language":"xx"}`)
	staff.want(200, "PATCH", path, `{"language":"vi"}`)
	pays("vi", "Thanh toán đơn hàng ", "Giả lập thanh toán")
	line := o.FulfillmentOrders[0].Lines[0].ID
	staff.want(200, "PATCH", "/v1/regional-settings", `{"language":"en"}`)
	staff.want(200, "POST", path+"/fulfillments", fmt.Sprintf(`{"key":"%s","fulfillmentOrderId":%d,"items":[{"fulfillmentOrderLineId":%d,"quantity":1}]}`, uuid.New(), o.FulfillmentOrders[0].ID, line))
	says(t, server.Next(t), to, "Đơn "+placed.Number+" đang trên đường tới bạn", website+"/vi/don-hang/"+c.ID, "Áo lụa", "M. Số lượng 1")

	// Staff say it for the orders that they enter. Without that it's the shop's, and there is no page of the order.
	for language, page := range map[string]string{`"language":"vi",`: "/vi/tra-cuu-don?ma=", "": "/track-order?number="} {
		body := strings.Replace(draft(p.Variants[0].ID, 1, c.ShippingID, ""), "{", "{"+language, 1)
		place(t, staff, body)
		m := server.Next(t)
		if !strings.Contains(m.Text, website+page) {
			t.Errorf("with %q: %s", language, m.Text)
		}
	}
}

// Staff read the shop's language until they choose their own. Errors come in it too.
func TestLanguageOfStaff(t *testing.T) {
	app := newTestApp(t)
	alice, bob := app.login(t, "alice"), app.staff(t, "bob", "products.view", "products.edit", "orders.ship")
	reads := func(b *browser, want string) {
		t.Helper()
		var me struct{ Language string }
		if b.want(200, "GET", "/v1/me", "").decode(t, &me); me.Language != want {
			t.Errorf("the panel is in %q, not %q", me.Language, want)
		}
	}
	says := func(b *browser, status int, method, path, body, want string) {
		t.Helper()
		if got := b.want(status, method, path, body).body; !strings.Contains(got, want) {
			t.Errorf("%s %s doesn't say %q: %s", method, path, want, got)
		}
	}
	reads(alice, "vi")
	alice.want(200, "PATCH", "/v1/regional-settings", `{"language":"en"}`)
	says(app.browser(t), 200, "GET", "/v1/language", "", `"en"`)
	reads(alice, "en")
	alice.want(422, "PATCH", "/v1/me", `{"language":"xx"}`)
	says(alice, 200, "PATCH", "/v1/me", `{"language":"vi"}`, `"language":"vi"`)
	reads(alice, "vi")
	reads(bob, "en")

	size := `{"title":"A","handle":"a","options":[{"name":"Size","values":["S","S"]}],"variants":[{"optionValues":["S"],"price":1,"oversell":false,"requiresShipping":true,"taxable":true,"tracked":false}]}`
	says(alice, 422, "POST", "/v1/products", size, "Phân loại Size có hai giá trị trùng nhau.")
	says(bob, 422, "POST", "/v1/products", size, `"detail":"The option Size has the same value twice."`)
	says(bob, 422, "POST", "/v1/products", `{"title":"A","handle":"","variants":[]}`, `"message":"Add at least 1."`)
	says(bob, 403, "GET", "/v1/customers", "", "Your role doesn't allow this. Ask an admin.")
	says(bob, 404, "GET", "/v1/products/999", "", "Not found.")
	says(bob, 200, "POST", "/v1/orders/batch/shipments", `{"key":"`+uuid.New().String()+`","items":[{"orderId":999}]}`, "There is nothing left to ship.")
	says(bob, 200, "POST", "/v1/products/import", `{"rows":[{"line":2,"title":"A","price":"x"}],"status":"draft","channelIds":[],"preview":true}`, "“x” isn't an amount.")
}

// What a new shop starts with is in its language too, until it has its own.
func TestNewShopInEnglish(t *testing.T) {
	app := newTestApp(t)
	alice := app.login(t, "alice")
	names := func() (all string) {
		t.Helper()
		if err := app.pool.QueryRow(t.Context(), `SELECT string_agg(name, '|' ORDER BY name) FROM (SELECT name FROM staff_role UNION ALL SELECT description FROM staff_role
			UNION ALL SELECT name FROM color UNION ALL SELECT name FROM spec UNION ALL SELECT name FROM spec_value) n`).Scan(&all); err != nil {
			t.Fatal(err)
		}
		return all
	}
	speak := func(language string) {
		t.Helper()
		alice.want(200, "PATCH", "/v1/regional-settings", `{"language":"`+language+`"}`)
	}
	before := names()
	speak("en")
	if got := vietnamese.FindString(names()); got != "" || strings.Contains(names(), "Kho|") {
		t.Errorf("%q is left in %s", got, names())
	}
	speak("vi")
	if names() != before {
		t.Errorf("there and back:\n%s\n%s", before, names())
	}

	// What the shop has already changed stays, and nothing gets a name that is taken.
	for _, change := range []string{`UPDATE color SET name = 'Đen tuyền' WHERE name = 'Đen'`, `INSERT INTO color (name, hex) VALUES ('white', '#fffffe')`} {
		if _, err := app.pool.Exec(t.Context(), change); err != nil {
			t.Fatal(err)
		}
	}
	speak("en")
	if got := names(); !strings.Contains(got, "|Đen tuyền|") || !strings.Contains(got, "|Trắng|") || !strings.Contains(got, "|Red|") {
		t.Error(got)
	}
	// Products find their colors by name.
	alice.want(201, "POST", "/v1/products", `{"title":"Shirt","handle":"shirt","options":[],"variants":[{"optionValues":[],"price":1,"oversell":false,"requiresShipping":true,"taxable":true,"tracked":false}]}`)
	speak("vi")
	if got := names(); !strings.Contains(got, "|Red|") || !strings.Contains(got, "|Kho|") {
		t.Error(got)
	}
}
