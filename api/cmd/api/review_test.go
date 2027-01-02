package main

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"image"
	"image/jpeg"
	"math"
	"slices"
	"strings"
	"testing"
	"time"
	"uuid"

	"github.com/vanthao03596/bodego/api/internal/media"
)

type storeReviews struct {
	Reviewable []struct {
		ProductID int64
		Variants  []string
		AskFit    bool
		Review    *struct {
			Rating                            int64
			Fit, Body, Author, Status, Reason string
			Reply                             string
			Photos                            []struct{ ID string }
		}
	}
	ReviewAs string
}

type staffReview struct {
	ID, Rating                        int64
	Title, OrderNumber                string
	Fit, Body, Author, Status, Reason string
	Reply                             string
	Variants                          []string
	Photos                            []struct{ ID string }
	WrittenAt                         time.Time
}

// snap is a photo as a phone takes it, with a note of where that was.
func snap(t *testing.T) []byte {
	t.Helper()
	var out bytes.Buffer
	if err := jpeg.Encode(&out, image.NewGray(image.Rect(0, 0, 90, 120)), nil); err != nil {
		t.Fatal(err)
	}
	note := "Exif\x00\x00GPS 21.0278 105.8342"
	size := binary.BigEndian.AppendUint16(nil, uint16(len(note)+2))
	return slices.Concat(out.Bytes()[:2], []byte{0xff, 0xe1}, size, []byte(note), out.Bytes()[2:])
}

func snapBody(t *testing.T) string {
	return base64.StdEncoding.EncodeToString(snap(t))
}

// deliver sends everything of an order, and says that it arrived.
func (b *browser) deliver(o *orderDetail) {
	b.t.Helper()
	b.ship(o, o.FulfillmentOrders[0].Lines[0].Remaining)
	b.act(o, fmt.Sprintf("/fulfillments/%d/delivery", o.Fulfillments[0].ID), `{"status":"delivered"}`)
}

// lastOrder is the one that was placed last.
func (b *browser) lastOrder() (o orderDetail) {
	b.t.Helper()
	var orders struct{ Items []struct{ ID int64 } }
	b.want(200, "GET", "/v1/orders?dir=desc", "").decode(b.t, &orders)
	b.want(200, "GET", fmt.Sprintf("/v1/orders/%d", orders.Items[0].ID), "").decode(b.t, &o)
	return o
}

func TestCustomersReviewWhatTheyBought(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	app := staff.app
	cart, placed := buyFor(t, visitor, p.Variants[0].ID, 2, receiver, "cod")
	o := staff.lastOrder()
	var seen storeReviews
	look := func() storeReviews {
		t.Helper()
		seen = storeReviews{}
		visitor.want(200, "GET", cart, "").decode(t, &seen)
		return seen
	}
	say := func(more string) string { return fmt.Sprintf(`{"productId":%d,%s}`, p.ID, more) }

	// Not before it has arrived.
	if look(); len(seen.Reviewable) != 0 {
		t.Errorf("before the delivery: %+v", seen)
	}
	visitor.says(409, "POST", cart+"/reviews", say(`"rating":5`), "sau khi nhận hàng")
	visitor.want(409, "POST", cart+"/photos", `{"photo":"`+snapBody(t)+`"}`)
	staff.deliver(&o)
	if look(); len(seen.Reviewable) != 1 || !seen.Reviewable[0].AskFit || seen.Reviewable[0].Review != nil || !slices.Equal(seen.Reviewable[0].Variants, []string{"M"}) || seen.ReviewAs != "An N." {
		t.Errorf("after the delivery: %+v", seen)
	}
	visitor.want(409, "POST", cart+"/reviews", fmt.Sprintf(`{"productId":%d,"rating":5}`, p.ID+1))
	for _, wrong := range []string{`"rating":0`, `"rating":6`, `"rating":5,"fit":"huge"`, `"rating":5,"body":"` + strings.Repeat("a", 2001) + `"`} {
		visitor.want(422, "POST", cart+"/reviews", say(wrong))
	}

	// A photo without the place where it was taken. The library doesn't have it.
	upload := func(path, more string) string {
		t.Helper()
		var photo ref2
		visitor.want(200, "POST", path, `{`+more+`"photo":"`+snapBody(t)+`"}`).decode(t, &photo)
		return photo.ID
	}
	first, second := upload(cart+"/photos", ""), upload(cart+"/photos", "")
	if first == second {
		t.Error("the same photo twice is one image")
	}
	if file := visitor.want(200, "GET", "/images/"+first, ""); strings.Contains(file.body, "GPS") || !strings.HasPrefix(file.body, "\xff\xd8") {
		t.Errorf("the photo still says where it was taken: %q", file.body[:min(60, len(file.body))])
	}
	visitor.says(422, "POST", cart+"/photos", `{"photo":"`+base64.StdEncoding.EncodeToString([]byte("<svg/>"))+`"}`, "Không mở được ảnh")
	var library struct{ Total int }
	staff.want(200, "GET", "/v1/images", "").decode(t, &library)
	if library.Total != 0 {
		t.Errorf("the library has %d photos of customers", library.Total)
	}

	wrote := say(`"rating":4,"fit":"tight","body":" Vải  mát.\r\n\r\n\r\n\r\nGọi 0901234567 \u0000","author":"An\nN.","photoIds":["` + second + `","` + first + `"]`)
	visitor.want(200, "POST", cart+"/reviews", wrote).decode(t, &seen)
	own := seen.Reviewable[0].Review
	if own == nil || own.Rating != 4 || own.Fit != "tight" || own.Body != "Vải mát.\n\nGọi 0901234567" || own.Author != "An N." || own.Status != "waiting" || len(own.Photos) != 2 || own.Photos[0].ID != second {
		t.Fatalf("what the customer said: %+v", own)
	}

	type product struct {
		Reviews struct {
			Count, Tight, Photos int64
			Average              float64
			Stars                []int64
			Items                []struct {
				ID, Rating          int64
				Body, Author, Reply string
				Variants            []string
				Photos              []struct{ ID string }
			}
		}
	}
	onWebsite := func() (out product) {
		t.Helper()
		visitor.want(200, "GET", "/v1/store/products/tee", "").decode(t, &out)
		return out
	}
	if r := onWebsite().Reviews; r.Count != 0 || len(r.Items) != 0 || r.Average != 0 {
		t.Errorf("nobody has read it yet, but the website shows %+v", r)
	}

	list := func(b *browser, query string, want int) []staffReview {
		t.Helper()
		var page struct {
			Items []staffReview
			Total int
		}
		b.want(200, "GET", "/v1/reviews"+query, "").decode(t, &page)
		if page.Total != want || len(page.Items) != want {
			t.Errorf("/v1/reviews%s has %d, want %d", query, page.Total, want)
		}
		return page.Items
	}
	r := list(staff, "?status=waiting", 1)[0]
	if r.Title != "Tee" || r.OrderNumber != placed.Number || !slices.Equal(r.Variants, []string{"M"}) || len(r.Photos) != 2 || !strings.Contains(r.Body, "0901234567") {
		t.Errorf("staff read %+v", r)
	}
	for query, want := range map[string]int{"?q=vai+mat": 1, "?q=tee": 1, "?q=0901234567": 1, "?rating=4&photos=true": 1, "?rating=5": 0, "?status=declined": 0} {
		list(staff, query, want)
	}
	// People who may not see phone numbers can't find them here either.
	seller := app.staff(t, "seller", "products.view")
	if got := list(seller, "?q=tee", 1)[0]; strings.Contains(got.Body, "0901234567") {
		t.Errorf("seller reads %q", got.Body)
	}
	list(seller, "?q=0901234567", 0)
	answer := func(b *browser, status int, more string) staffReview {
		t.Helper()
		var out staffReview
		res := b.want(status, "PATCH", fmt.Sprintf("/v1/reviews/%d", r.ID), fmt.Sprintf(`{"writtenAt":%q,%s}`, r.WrittenAt.Format(time.RFC3339Nano), more))
		if status == 200 {
			res.decode(t, &out)
		}
		return out
	}
	answer(seller, 403, `"status":"published"`)

	waiting := func(want int64) {
		t.Helper()
		var counts struct{ Waiting int64 }
		staff.want(200, "GET", "/v1/reviews/counts", "").decode(t, &counts)
		var todo struct{ Reviews *int64 }
		staff.want(200, "GET", "/v1/dashboard/todo", "").decode(t, &todo)
		if counts.Waiting != want || todo.Reviews == nil || *todo.Reviews != want {
			t.Errorf("%d and %v wait, want %d", counts.Waiting, todo.Reviews, want)
		}
	}
	waiting(1)
	answer(staff, 200, `"status":"published","reply":"Cảm ơn An."`)
	waiting(0)
	if got := onWebsite().Reviews; got.Count != 1 || got.Average != 4 || got.Tight != 1 || got.Photos != 1 || !slices.Equal(got.Stars, []int64{0, 0, 0, 1, 0}) ||
		got.Items[0].Author != "An N." || got.Items[0].Reply != "Cảm ơn An." || len(got.Items[0].Photos) != 2 {
		t.Errorf("the website shows %+v", got)
	}
	if got := look().Reviewable[0].Review; got.Status != "published" || got.Reply != "Cảm ơn An." {
		t.Errorf("the customer sees %+v", got)
	}
	list(seller, "?q=0901234567", 1) // Anyone can read it on the website.

	// Sent again without a change, it stays. With one, staff read it again first.
	visitor.want(200, "POST", cart+"/reviews", wrote)
	waiting(0)
	who := `"number":"` + placed.Number + `","phone":`
	visitor.want(404, "POST", "/v1/store/orders/lookup/reviews", `{`+who+`"0901234568",`+say(`"rating":1`)[1:])
	visitor.want(404, "POST", "/v1/store/orders/lookup/photos", `{`+who+`"0901234568","photo":"`+snapBody(t)+`"}`)
	third := upload("/v1/store/orders/lookup/photos", who+`"0901234567",`)
	visitor.want(200, "POST", "/v1/store/orders/lookup/reviews", `{`+who+`"0901234567",`+say(`"rating":2,"photoIds":["` + first + `","` + third + `"]`)[1:]).decode(t, &seen)
	if own := seen.Reviewable[0].Review; own.Rating != 2 || own.Status != "waiting" || own.Reply != "" || len(own.Photos) != 2 || seen.ReviewAs == "An N." {
		t.Errorf("changed: %+v", seen)
	}
	waiting(1)
	if got := onWebsite().Reviews; got.Count != 0 {
		t.Errorf("the website shows what nobody has read: %+v", got)
	}
	answer(staff, 409, `"status":"published"`) // What staff had read was the old one.
	r = list(staff, "", 1)[0]
	answer(staff, 422, `"status":"declined"`)
	answer(staff, 200, `"status":"declined","reason":"private"`)
	if got := look().Reviewable[0].Review; got.Status != "declined" || got.Reason != "private" {
		t.Errorf("declined: %+v", got)
	}
	answer(staff, 200, `"status":"published"`)

	// The photo that they took out goes after a day, and those of the review stay.
	app.exec(t, `UPDATE image SET created_at = now() - interval '2 days'`)
	app.startJobs(t)
	if _, err := app.jobs.Insert(t.Context(), media.LeftPhotosArgs{}, nil); err != nil {
		t.Fatal(err)
	}
	for start := time.Now(); get[int](t, app, `SELECT count(*) FROM image WHERE from_customer`) != 2; time.Sleep(20 * time.Millisecond) {
		if time.Since(start) > 10*time.Second {
			t.Fatal("the photo that nobody uses is still there")
		}
	}
	visitor.want(404, "GET", "/images/"+second, "")
	visitor.says(422, "POST", cart+"/reviews", say(`"rating":2,"photoIds":["`+second+`"]`), "Có ảnh không còn nữa")
}

type ref2 struct{ ID string }

// Someone else's photo and an image of the shop can't be in a review.
func TestReviewPhotosAreTheCustomersOwn(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	var carts [2]string
	var photos [2]ref2
	for i := range carts {
		carts[i], _ = buyFor(t, visitor, p.Variants[0].ID, 1, receiver, "cod")
		o := staff.lastOrder()
		staff.deliver(&o)
		visitor.want(200, "POST", carts[i]+"/photos", `{"photo":"`+snapBody(t)+`"}`).decode(t, &photos[i])
	}
	body := func(id string) string {
		return fmt.Sprintf(`{"productId":%d,"rating":5,"photoIds":[%q]}`, p.ID, id)
	}
	visitor.want(200, "POST", carts[0]+"/reviews", body(photos[0].ID))
	visitor.want(422, "POST", carts[1]+"/reviews", body(photos[0].ID))
	var own ref2
	staff.want(201, "POST", "/v1/images", photo(t, 40, 40, 1), "Content-Type", "image/png").decode(t, &own)
	visitor.want(422, "POST", carts[1]+"/reviews", body(own.ID))
	visitor.want(422, "POST", carts[1]+"/reviews", body(uuid.New().String()))
	// Nor can staff put the photo of a customer on a product.
	staff.want(404, "GET", "/v1/images/"+photos[1].ID, "")
}

// The numbers of the website come to what the reviews say, whichever are published.
func TestReviewNumbers(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	app := staff.app
	app.exec(t, `INSERT INTO orders (number, currency, subtotal, created_at) SELECT '#R' || n, 'VND', 0, now() FROM generate_series(1, 60) n`)
	app.exec(t, `INSERT INTO product_review (order_id, product_id, rating, fit, body, status, reason, written_at)
		SELECT id, $1, 1 + n % 5, (ARRAY['tight', 'right', 'loose', NULL])[1 + n % 4], 'r' || n, s, CASE s WHEN 'declined' THEN 'spam' END, now() - n * interval '1 hour'
		FROM (SELECT id, row_number() OVER (ORDER BY id) AS n FROM orders) o, LATERAL (SELECT (ARRAY['published', 'published', 'waiting', 'declined'])[1 + (n / 3) % 4] AS s) x`, p.ID)
	var seen struct {
		Reviews struct {
			Count, Tight, Right, Loose int64
			Average                    float64
			Stars                      []int64
			Items                      []struct{ ID int64 }
		}
	}
	visitor.want(200, "GET", "/v1/store/products/tee", "").decode(t, &seen)
	r := seen.Reviews
	count := func(where string) int64 {
		return get[int64](t, app, `SELECT count(*) FROM product_review WHERE status = 'published' AND `+where)
	}
	sum := int64(0)
	for i, n := range r.Stars {
		sum += n * int64(i+1)
		if want := count(fmt.Sprintf("rating = %d", i+1)); n != want {
			t.Errorf("%d reviews with %d stars, want %d", n, i+1, want)
		}
	}
	if r.Count != count("true") || r.Tight != count("fit = 'tight'") || r.Right != count("fit = 'right'") || r.Loose != count("fit = 'loose'") || math.Abs(r.Average-float64(sum)/float64(r.Count)) > 0.051 {
		t.Errorf("numbers: %+v", r)
	}
	// The card in a list says the same.
	var cards struct {
		Items []struct {
			ReviewCount int64
			Rating      float64
		}
	}
	visitor.want(200, "GET", "/v1/store/products", "").decode(t, &cards)
	if c := cards.Items[0]; c.ReviewCount != r.Count || c.Rating != r.Average {
		t.Errorf("the card says %+v, the page %+v", c, r)
	}
	// Each page has other ones, and together they are all.
	for only, where := range map[string]string{"all": "true", "5": "rating = 5", "4": "rating = 4", "low": "rating <= 3", "photos": "false"} {
		found, want := map[int64]bool{}, int(count(where))
		for page := 1; page <= want/6+1; page++ {
			var out struct {
				Items []struct{ ID int64 }
				Total int
			}
			visitor.want(200, "GET", fmt.Sprintf("/v1/store/products/tee/reviews?only=%s&page=%d", only, page), "").decode(t, &out)
			for _, item := range out.Items {
				found[item.ID] = true
			}
			if len(out.Items) > 0 && out.Total != want {
				t.Errorf("%s has %d, want %d", only, out.Total, want)
			}
		}
		if len(found) != want {
			t.Errorf("the pages of %s have %d reviews, want %d", only, len(found), want)
		}
	}
	visitor.want(404, "GET", "/v1/store/products/none/reviews", "")
	staff.want(200, "PATCH", fmt.Sprintf("/v1/products/%d", p.ID), `{"status":"draft"}`)
	visitor.want(404, "GET", "/v1/store/products/tee/reviews", "")
}

// Only what comes in sizes to wear asks whether it fits.
func TestReviewsAskWhetherItFits(t *testing.T) {
	staff, visitor, p := openWebsite(t)
	cart, _ := buyFor(t, visitor, p.Variants[0].ID, 1, receiver, "cod")
	o := staff.lastOrder()
	staff.deliver(&o)
	for _, c := range []struct {
		option, value string
		want          bool
	}{
		{"Size", "XL", true}, {"Kiểu", "2XL", true}, {"Size", "Free size", true}, {"Cỡ giày", "39", true}, {"Kích cỡ", "40.5", true},
		{"Màu", "Đen", false}, {"Dung tích", "50", false}, {"Dung lượng", "64GB", false}, {"Màu", "Xl bóng", false}, {"Kích thước", "A4", false},
	} {
		staff.app.exec(t, `UPDATE product_option SET name = $1`, c.option)
		staff.app.exec(t, `UPDATE product_option_value SET name = $1 WHERE id = (SELECT min(id) FROM product_option_value)`, c.value)
		staff.app.exec(t, `UPDATE product_option_value SET name = 'Khác ' || id WHERE id <> (SELECT min(id) FROM product_option_value)`)
		var seen storeReviews
		visitor.want(200, "GET", cart, "").decode(t, &seen)
		if got := seen.Reviewable[0].AskFit; got != c.want {
			t.Errorf("%s %s: %v, want %v", c.option, c.value, got, c.want)
		}
	}
}
