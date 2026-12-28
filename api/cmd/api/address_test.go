package main

import (
	"fmt"
	"strings"
	"testing"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/email/smtptest"
)

// A shop in the United States: states, ZIP codes and given names first.
func TestAddressesInAnotherCountry(t *testing.T) {
	server := smtptest.New(t)
	staff, visitor, p := openWebsite(t, withEmails(server))
	staff.app.startJobs(t)
	staff.want(200, "PATCH", "/v1/regional-settings", `{"country":"US","currency":"USD","timezone":"America/New_York","dateFormat":"MM/dd/yyyy"}`)
	zone := func(name, state string, price int) string {
		return fmt.Sprintf(`{"name":%q,"regions":[{"country":"US","city":%q}],
			"methods":[{"name":"UPS","active":true,"rateBasis":"flat","freeFrom":null,"minDays":1,"maxDays":1,"rates":[{"fromValue":0,"price":%d}]}]}`, name, state, price)
	}
	staff.want(422, "POST", "/v1/shipping-zones", zone("Bavaria", "Bavaria", 1))
	staff.want(201, "POST", "/v1/shipping-zones", zone("All", "*", 900))
	if made := staff.want(201, "POST", "/v1/shipping-zones", zone("West", "California", 400)); !strings.Contains(made.body, `"city":"CA"`) {
		t.Errorf("the zone: %s", made.body)
	}
	staff.want(422, "POST", "/v1/shipping-zones", zone("Again", "ca", 1))

	// What can't be right is said while the customer is still typing, and isn't kept.
	var c storeCart
	visitor.want(200, "POST", "/v1/store/carts", fmt.Sprintf(`{"variantId":%d,"quantity":1}`, p.Variants[0].ID)).decode(t, &c)
	path := "/v1/store/carts/" + c.ID
	save := func(phone, state, postcode string) (fields []string) {
		t.Helper()
		c = storeCart{}
		res := visitor.want(200, "PUT", path+"/details", fmt.Sprintf(`{"name":"Mary Ann Smith","note":"","phone":%q,"address1":"1 Market St","address2":"Apt 4","city":"San Francisco","state":%q,"postcode":%q}`,
			phone, state, postcode))
		res.decode(t, &c)
		for _, problem := range c.Problems {
			if !strings.Contains(res.body, fmt.Sprintf(`"field":%q`, problem.Field)) { // The website reads it by this name, and Go by any case.
				t.Errorf("problems: %s", res.body)
			}
			fields = append(fields, problem.Field)
		}
		return fields
	}
	if wrong := save("0901 234 567", "Bavaria", "9410"); strings.Join(wrong, " ") != "phone state postcode" || c.Details.Phone != "" || c.Details.Postcode != "" || c.Details.City != "San Francisco" {
		t.Errorf("wrong: %v, %+v", wrong, c.Details)
	}
	if wrong := save("415.555.2671", "New York", "94105 1234"); wrong != nil || c.ShippingTotal != 900 || c.Details.Phone != "(415) 555-2671" || c.Details.State != "NY" || c.Details.Postcode != "94105-1234" {
		t.Errorf("New York: %v, %+v", wrong, c)
	}
	if save("+1 415 555 2671", "CA", ""); c.ShippingTotal != 400 || c.Details.Name != "Mary Ann Smith" {
		t.Errorf("California: %+v", c)
	}
	const mary = `{"name":"Mary Ann Smith","note":"","phone":"4155552671","email":"mary@example.com","address1":"1 Market St","address2":"Apt 4","ward":"none","city":"San Francisco","state":"CA","postcode":"94105"}`
	for without, says := range map[string]string{"CA": "Chọn bang", "94105": "mã bưu chính", "San Francisco": "thành phố", "1 Market St": "tên đường"} {
		if res := visitor.want(422, "POST", path+"/order", fmt.Sprintf(`{"details":%s,"paymentMethod":"cod","total":%d}`, strings.Replace(mary, without, " ", 1), c.Total)); !strings.Contains(res.body, says) {
			t.Errorf("without %s: %s", without, res.body)
		}
	}
	var o, found storeOrder
	visitor.want(200, "POST", path+"/order", fmt.Sprintf(`{"details":%s,"paymentMethod":"cod","total":%d}`, mary, c.Total)).decode(t, &o)
	if strings.Join(o.Address.Lines, "|") != "1 Market St|Apt 4|San Francisco, CA 94105" || o.Address.Name != "Mary Ann Smith" || o.Address.Phone != "(415) 555-2671" || o.Address.Country != "" {
		t.Errorf("order: %+v", o)
	}
	says(t, server.Next(t), "mary@example.com", "Đã nhận đơn "+o.Number, "Mary Ann Smith, (415) 555-2671, 1 Market St, Apt 4, San Francisco, CA 94105")
	visitor.want(200, "POST", "/v1/store/orders/lookup", fmt.Sprintf(`{"number":%q,"phone":"1 (415) 555-2671"}`, o.Number)).decode(t, &found)
	if found.Number != o.Number || strings.Join(found.Address.Lines, "|") != "San Francisco, CA" || found.Address.Phone != "" {
		t.Errorf("lookup: %+v", found)
	}

	// Staff find her by any way to write the number, and by state.
	type row struct {
		ID         int64
		Name, City string
		Customer   string
	}
	list := func(b *browser, path string) []row {
		t.Helper()
		var page struct{ Items []row }
		b.want(200, "GET", path, "").decode(t, &page)
		return page.Items
	}
	for _, q := range []string{"415-555-2671", "%2B14155552671", "5552671", "mary+ann", "smith"} {
		if orders, customers := list(staff, "/v1/orders?q="+q), list(staff, "/v1/customers?q="+q); len(orders) != 1 || orders[0].City != "CA" || len(customers) != 1 || customers[0].Name != "Mary Ann Smith" {
			t.Errorf("%s: %+v, %+v", q, orders, customers)
		}
	}
	if len(list(staff, "/v1/orders?city=CA")) != 1 || len(list(staff, "/v1/orders?city=NY")) != 0 {
		t.Error("orders by state")
	}
	if body := staff.want(200, "GET", "/v1/reports/sales?by=city&range=7d", "").body; !strings.Contains(body, `"CA"`) || strings.Contains(body, "San Francisco") {
		t.Errorf("sales by state: %s", body)
	}
	order := fmt.Sprintf("/v1/orders/%d", list(staff, "/v1/orders")[0].ID)
	viewer := staff.app.staff(t, "looker", "orders.view", "customers.view")
	seen := viewer.want(200, "GET", order, "").body
	for _, hidden := range []string{"Market", "Apt 4", "94105", "5552671"} {
		if strings.Contains(seen, hidden) {
			t.Errorf("%s isn't hidden: %s", hidden, seen)
		}
	}
	if !strings.Contains(seen, "+1 ••••2671") || !strings.Contains(seen, "San Francisco") {
		t.Errorf("hides too much: %s", seen)
	}

	// The rules are those of the country that the parcel goes to.
	change := func(status int, address string) (d orderDetail) {
		t.Helper()
		staff.want(status, "PATCH", order, `{"shippingAddress":`+address+`}`).decode(t, &d)
		return d
	}
	change(422, `{"address1":"1 Raffles Place","country":"US"}`)
	change(422, `{"address1":"1 Raffles Place","postcode":"0486","country":"SG"}`)
	change(422, `{"address1":"1 Raffles Place","postcode":"048616","phone":"0901234567","country":"SG"}`)
	d := change(200, `{"address1":"1 Raffles Place","city":"Singapore","state":"SG","postcode":"048 616","phone":"8123 4567","country":"SG"}`)
	if d.ShippingAddress["phone"] != "+6581234567" || d.ShippingAddress["postcode"] != "048616" || d.ShippingAddress["city"] != "" || d.ShippingAddress["state"] != "" {
		t.Errorf("sent to Singapore: %+v", d.ShippingAddress)
	}
	visitor.want(200, "GET", path+"/order", "").decode(t, &found)
	if found.Address.Country != "SG" || strings.Join(found.Address.Lines, "|") != "1 Raffles Place|Singapore 048616" || found.Address.Phone != "+65 8123 4567" {
		t.Errorf("the customer sees: %+v", found.Address)
	}
	if d = change(200, `{"address1":"1 Broadway","city":"New York","state":"New York","postcode":"10004"}`); d.ShippingAddress["country"] != "US" || d.ShippingAddress["state"] != "NY" {
		t.Errorf("without a country: %+v", d.ShippingAddress)
	}
}

// Staff take an order for someone in a country without states or cities to choose from.
func TestDraftForSingapore(t *testing.T) {
	staff, p, _ := openShop(t)
	staff.want(200, "PATCH", "/v1/regional-settings", `{"country":"SG"}`)
	staff.want(201, "POST", "/v1/shipping-zones", `{"name":"SG","regions":[{"country":"SG","city":"*"}],
		"methods":[{"name":"Local","active":true,"rateBasis":"flat","freeFrom":null,"minDays":1,"maxDays":1,"rates":[{"fromValue":0,"price":400}]}]}`)
	path := "/v1/draft-orders/" + uuid.New().String()
	body := func(phone, address, method string) string {
		return fmt.Sprintf(`{"phone":%q,"address":{"first_name":"Ah Kow","last_name":"Tan",%s},"lines":[{"variantId":%d,"quantity":1}],"shippingMethodId":%s,"paymentMethod":"cod"}`,
			phone, address, p.Variants[0].ID, method)
	}
	staff.want(422, "PUT", path, body("0901234567", `"address1":"1 Raffles Place"`, "null"))
	var q quoteBody
	staff.want(200, "PUT", path, body("8123 4567", `"address1":"1 Raffles Place"`, "null")).decode(t, &q)
	if len(q.ShippingOptions) != 1 || q.ShippingOptions[0].Price != 400 {
		t.Fatalf("quote: %+v", q)
	}
	method := fmt.Sprint(q.ShippingOptions[0].MethodID)
	staff.want(200, "PUT", path, body("8123 4567", `"address1":"1 Raffles Place"`, method)).decode(t, &q)
	if res := staff.want(422, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total)); !strings.Contains(res.body, "Nhập đủ địa chỉ") {
		t.Errorf("without a postal code: %s", res.body)
	}
	staff.want(200, "PUT", path, body("8123 4567", `"address1":"1 Raffles Place","postcode":"048616"`, method)).decode(t, &q)
	var o orderDetail
	staff.want(201, "POST", path+"/place", fmt.Sprintf(`{"total":%d}`, q.Total)).decode(t, &o)
	if o.Phone != "+6581234567" || o.ShippingAddress["country"] != "SG" || o.ShippingAddress["city"] != "" {
		t.Errorf("order: %+v", o)
	}
}
