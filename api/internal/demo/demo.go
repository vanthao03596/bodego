// Package demo fills an empty database with a small clothing shop, so there is
// something to look at. Orders go through the same functions as real ones.
package demo

import (
	"context"
	"errors"
	"fmt"
	"math"
	"math/rand/v2"
	"strings"
	"time"
	"uuid"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/vanthao03596/bodego/api/internal/store"
)

// ErrNotEmpty protects a real shop from demo data.
var ErrNotEmpty = errors.New("the database already has products or orders; demo data only goes into an empty one")

type product struct {
	title, handle, status, material string
	colors, sizes                   []string
	price, compareAt                int64
	weight, stock                   int
}

var products = []product{
	{"Áo thun cotton cổ tròn", "ao-thun-cotton-co-tron", "active", "Cotton", []string{"Trắng", "Đen", "Xám"}, []string{"S", "M", "L", "XL"}, 189_000, 0, 180, 60},
	{"Áo sơ mi linen tay dài", "ao-so-mi-linen-tay-dai", "active", "Linen", []string{"Trắng", "Be"}, []string{"M", "L", "XL"}, 459_000, 549_000, 250, 40},
	{"Áo polo pique", "ao-polo-pique", "active", "Cotton", []string{"Navy", "Trắng"}, []string{"M", "L", "XL"}, 329_000, 0, 230, 45},
	{"Áo khoác denim", "ao-khoac-denim", "active", "Denim", nil, []string{"M", "L"}, 789_000, 0, 800, 18},
	{"Quần jean ống đứng", "quan-jean-ong-dung", "active", "Denim", []string{"Xanh đậm", "Đen"}, []string{"29", "30", "31", "32"}, 599_000, 699_000, 650, 30},
	{"Quần chinos slim", "quan-chinos-slim", "active", "Cotton", []string{"Be", "Đen"}, []string{"29", "30", "31", "32"}, 489_000, 0, 450, 30},
	{"Quần short kaki", "quan-short-kaki", "active", "Cotton", []string{"Be", "Rêu"}, []string{"M", "L"}, 299_000, 0, 300, 35},
	{"Váy midi xếp ly", "vay-midi-xep-ly", "active", "Polyester", []string{"Đen", "Kem"}, []string{"S", "M", "L"}, 529_000, 0, 350, 25},
	{"Đầm linen dáng suông", "dam-linen-dang-suong", "active", "Linen", []string{"Kem"}, []string{"S", "M", "L"}, 659_000, 0, 380, 20},
	{"Mũ lưỡi trai", "mu-luoi-trai", "active", "Cotton", []string{"Đen", "Be"}, nil, 179_000, 0, 90, 50},
	{"Túi tote canvas", "tui-tote-canvas", "active", "Canvas", nil, nil, 149_000, 0, 200, 90},
	{"Tất cổ cao (3 đôi)", "tat-co-cao-3-doi", "active", "Cotton", nil, nil, 99_000, 0, 120, 120},
	{"Thắt lưng da bò", "that-lung-da-bo", "active", "Da", []string{"Nâu", "Đen"}, nil, 389_000, 0, 220, 4},
	{"Áo len cổ lọ", "ao-len-co-lo", "draft", "Len", []string{"Kem"}, []string{"M", "L"}, 559_000, 0, 420, 0},
	{"Áo thun Tết 2026", "ao-thun-tet-2026", "archived", "Cotton", nil, []string{"M", "L"}, 219_000, 0, 180, 0},
}

// cuts are the values of the specs about shape, by the handle of the product.
var cuts = map[string][]string{
	"ao-thun-cotton-co-tron": {"Vừa", "Cổ tròn", "Ngắn tay"},
	"ao-so-mi-linen-tay-dai": {"Rộng", "Cổ sơ mi", "Dài tay"},
	"ao-polo-pique":          {"Vừa", "Cổ bẻ", "Ngắn tay"},
	"ao-khoac-denim":         {"Rộng", "Cổ bẻ", "Dài tay"},
	"quan-jean-ong-dung":     {"Suông", "Cạp vừa", "Dài tới mắt cá"},
	"quan-chinos-slim":       {"Ôm", "Cạp vừa", "Dài tới mắt cá"},
	"quan-short-kaki":        {"Vừa", "Cạp chun", "Trên gối"},
	"vay-midi-xep-ly":        {"Vừa", "Qua gối"},
	"dam-linen-dang-suong":   {"Suông", "Cổ tròn", "Sát nách", "Ngang gối"},
	"ao-len-co-lo":           {"Vừa", "Cổ lọ", "Dài tay"},
	"ao-thun-tet-2026":       {"Rộng", "Cổ tròn", "Ngắn tay"},
}

var (
	familyNames = []string{"Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi", "Đỗ", "Ngô"}
	givenNames  = []string{"An", "Bình", "Chi", "Dũng", "Giang", "Hà", "Khánh", "Linh", "Minh", "Ngọc", "Phúc", "Quỳnh", "Sơn", "Trang", "Vy"}
	latin       = []string{"an", "binh", "chi", "dung", "giang", "ha", "khanh", "linh", "minh", "ngoc", "phuc", "quynh", "son", "trang", "vy"}
	streets     = []string{"Lê Lợi", "Nguyễn Trãi", "Trần Hưng Đạo", "Hai Bà Trưng", "Điện Biên Phủ", "Võ Văn Tần"}
	cities      = []string{"Hồ Chí Minh", "Hồ Chí Minh", "Hà Nội", "Đà Nẵng", "Cần Thơ"}
)

const (
	customerCount = 45
	orderCount    = 140
	days          = 75 // Enough for the last 30 days and the 30 before.
)

type shop struct {
	*store.Store
	random   *rand.Rand
	channel  int64
	location int64
	staff    []int64
	variants []int64
	methods  []int64
}

// Fill adds the demo shop, in Vietnam. The same seed always gives the same shop.
func Fill(ctx context.Context, pool *pgxpool.Pool, s *store.Store) error {
	var used bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM product) OR EXISTS (SELECT 1 FROM orders) OR EXISTS (SELECT 1 FROM location)`).Scan(&used); err != nil {
		return err
	}
	if used {
		return ErrNotEmpty
	}
	d := &shop{Store: s, random: rand.New(rand.NewPCG(1, 2))} //nolint:gosec // Repeatable on purpose.
	for _, step := range []func(context.Context) error{d.settings, d.templates, d.products, d.collections, d.customers, d.priceLists, d.discounts, d.orders, d.unfinished, d.reviews, d.translate} {
		if err := step(ctx); err != nil {
			return err
		}
	}
	return nil
}

func (d *shop) settings(ctx context.Context) error {
	if err := d.id(ctx, &d.channel, `SELECT id FROM channel WHERE website`); err != nil {
		return err
	}
	if err := d.id(ctx, &d.location, `INSERT INTO location (name, priority, pickup) VALUES ('Kho TP.HCM', 1, true) RETURNING id`); err != nil {
		return err
	}
	if err := d.ids(ctx, &d.staff, `INSERT INTO users (name, email, role_id, status)
		SELECT n.name, n.email, r.id, 'invited' FROM (VALUES ('Trần Ngọc Lan', 'lan@example.com'), ('Lê Quang Minh', 'minh@example.com'), ('Phạm Thu Hà', 'ha@example.com')) AS n(name, email), staff_role r
		WHERE r.id = 2 RETURNING id`); err != nil {
		return err
	}
	return d.exec(ctx, `
		INSERT INTO channel (name) VALUES ('Shopee'), ('Cửa hàng');
		INSERT INTO location (name, priority) VALUES ('Kho Hà Nội', 2);
		INSERT INTO category (name) VALUES ('Áo'), ('Quần'), ('Váy đầm'), ('Phụ kiện');
		INSERT INTO shipping_zone (name) VALUES ('Toàn quốc'), ('Quốc tế');
		INSERT INTO shipping_zone_region (country, zone_id) SELECT CASE name WHEN 'Quốc tế' THEN '*' ELSE 'VN' END, id FROM shipping_zone;
		INSERT INTO shipping_method (zone_id, name, rate_basis, free_from, min_days, max_days)
		  SELECT z.id, m.name, m.basis, m.free_from, m.min_days, m.max_days FROM shipping_zone z JOIN (VALUES
		    ('Toàn quốc', 'Giao tiêu chuẩn', 'flat', 700000, 3, 5), ('Toàn quốc', 'Giao nhanh', 'flat', NULL, 1, 2),
		    ('Quốc tế', 'Giao quốc tế', 'weight', NULL, 7, 14)) AS m(zone, name, basis, free_from, min_days, max_days) ON m.zone = z.name;
		INSERT INTO shipping_rate (method_id, from_value, price) SELECT m.id, r.from_value, r.price FROM shipping_method m JOIN (VALUES
		    ('Giao tiêu chuẩn', 0, 30000), ('Giao nhanh', 0, 50000), ('Giao quốc tế', 0, 350000), ('Giao quốc tế', 1001, 600000)) AS r(name, from_value, price) USING (name);
		INSERT INTO customer_group (name, min_orders) VALUES ('Khách quen', 3), ('VIP', NULL);
		UPDATE return_setting SET days = 7`)
}

func (d *shop) products(ctx context.Context) error {
	if err := d.exec(ctx, `INSERT INTO image_folder (name) VALUES ('Ảnh sản phẩm')`); err != nil {
		return err
	}
	for n, p := range products {
		var id int64
		if err := d.id(ctx, &id, `INSERT INTO product (title, handle, status, description, category_id)
			VALUES ($1, $2, $3, $4, (SELECT id FROM category WHERE name = $5)) RETURNING id`,
			p.title, p.handle, p.status, description(p), category(p)); err != nil {
			return err
		}
		if err := d.exec(ctx, `INSERT INTO product_publication (channel_id, product_id) SELECT id, $1::bigint FROM channel WHERE id = $2 OR name = 'Cửa hàng' OR $1::bigint % 2 = 0`, id, d.channel); err != nil {
			return err
		}
		if err := d.specs(ctx, id, p); err != nil {
			return err
		}
		if err := d.pictures(ctx, id, p); err != nil {
			return err
		}
		position := 0
		for _, option := range []struct {
			name, display string
			values        []string
		}{{"Màu", "color", p.colors}, {"Size", "buttons", p.sizes}} {
			if len(option.values) == 0 {
				continue
			}
			position++
			if err := d.exec(ctx, `WITH o AS (INSERT INTO product_option (product_id, name, position, display) VALUES ($1, $2, $3, $5) RETURNING id)
				INSERT INTO product_option_value (option_id, name, position) SELECT o.id, v.name, v.n FROM o, unnest($4::text[]) WITH ORDINALITY v(name, n)`,
				id, option.name, position, option.values, option.display); err != nil {
				return err
			}
		}
		position = 0
		for _, color := range orNone(p.colors) {
			for _, size := range orNone(p.sizes) {
				position++
				if err := d.variant(ctx, id, p, position, fmt.Sprintf("SP%02d-%02d", n+1, position), color, size); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

// category goes by the first word of the title.
func category(p product) string {
	switch word, _, _ := strings.Cut(p.title, " "); word {
	case "Áo":
		return "Áo"
	case "Quần":
		return "Quần"
	case "Váy", "Đầm":
		return "Váy đầm"
	}
	return "Phụ kiện"
}

func description(p product) string {
	return "<p><strong>" + p.title + "</strong>, chất liệu " + strings.ToLower(p.material) + ", dễ phối đồ và mặc được quanh năm.</p>" +
		"<ul><li>Đổi trả trong 7 ngày</li><li>Giặt máy ở nhiệt độ thường</li></ul>"
}

// templates gives the clothes the specs that customers ask for, and the ones that have to be on the label.
func (d *shop) templates(ctx context.Context) error {
	return d.exec(ctx, `
		INSERT INTO spec_value (spec_id, name, position) SELECT id, 'Công ty TNHH Áo Quần Mẫu, 12 Lê Lợi, Quận 1, TP. Hồ Chí Minh', 1 FROM spec WHERE name = 'Đơn vị chịu trách nhiệm';
		INSERT INTO spec_value (spec_id, name, position) SELECT id, 'Canvas', 100 FROM spec WHERE name = 'Chất liệu';
		INSERT INTO category_spec (category_id, spec_id, group_name, position, needed, highlight)
		  SELECT c.id, s.id, t.group_name, t.position, t.needed, t.highlight FROM (VALUES
		    ('', 'Chất liệu', 'Chất liệu & Kiểu dáng', 1, true, true), ('Áo Quần Váy đầm', 'Kiểu dáng', 'Chất liệu & Kiểu dáng', 2, false, true),
		    ('Áo Váy đầm', 'Kiểu cổ', 'Chất liệu & Kiểu dáng', 3, false, false), ('Áo Váy đầm', 'Kiểu tay', 'Chất liệu & Kiểu dáng', 4, false, false),
		    ('Quần', 'Kiểu cạp', 'Chất liệu & Kiểu dáng', 5, false, false), ('Quần Váy đầm', 'Độ dài', 'Chất liệu & Kiểu dáng', 6, false, false),
		    ('', 'Thành phần', 'Bảo quản & Nhãn hàng', 7, true, false), ('', 'Hướng dẫn sử dụng và bảo quản', 'Bảo quản & Nhãn hàng', 8, true, false),
		    ('', 'Cảnh báo', 'Bảo quản & Nhãn hàng', 9, false, false), ('', 'Xuất xứ', 'Bảo quản & Nhãn hàng', 10, true, false),
		    ('', 'Đơn vị chịu trách nhiệm', 'Bảo quản & Nhãn hàng', 11, true, false), ('', 'Năm sản xuất', 'Bảo quản & Nhãn hàng', 12, false, false)
		  ) AS t (categories, spec, group_name, position, needed, highlight)
		  JOIN spec s ON s.name = t.spec JOIN category c ON t.categories = '' OR strpos(t.categories, c.name) > 0`)
}

// specs fills in what the product data and cuts say.
func (d *shop) specs(ctx context.Context, id int64, p product) error {
	if err := d.exec(ctx, `
		INSERT INTO product_spec (product_id, spec_id, type, value_id)
		  SELECT $1, s.id, s.type, v.id FROM spec s JOIN spec_value v ON v.spec_id = s.id
		  WHERE s.name = 'Chất liệu' AND v.name = $2::text OR s.name = 'Xuất xứ' AND v.name = 'Việt Nam' OR s.name = 'Đơn vị chịu trách nhiệm'
		     OR s.name IN ('Kiểu dáng', 'Kiểu cổ', 'Kiểu tay', 'Kiểu cạp', 'Độ dài') AND v.name = ANY ($3::text[])`, id, p.material, cuts[p.handle]); err != nil {
		return err
	}
	return d.exec(ctx, `INSERT INTO product_spec (product_id, spec_id, type, text)
		SELECT $1, id, type, CASE name WHEN 'Thành phần' THEN $2 ELSE 'Giặt máy ở nhiệt độ thường, không dùng thuốc tẩy' END
		FROM spec WHERE name IN ('Thành phần', 'Hướng dẫn sử dụng và bảo quản')`, id, "100% "+strings.ToLower(p.material))
}

// pictures adds two images for each color: all of the product, and from closer by.
func (d *shop) pictures(ctx context.Context, id int64, p product) error {
	for i, paint := range orNone(p.colors) {
		for j, alt := range picturesOf(p, paint) {
			data, err := picture(p.title, paint, float64(j+1))
			if err != nil {
				return err
			}
			if err := d.exec(ctx, `WITH i AS (INSERT INTO image (content_type, data, size, name, folder_id) VALUES ('image/png', $2::bytea, octet_length($2::bytea), $3, (SELECT id FROM image_folder)) RETURNING id)
				INSERT INTO product_image (product_id, image_id, alt, position) SELECT $1, i.id, $3, $4 FROM i`,
				id, data, alt, 2*i+j+1); err != nil {
				return err
			}
		}
	}
	return nil
}

// picturesOf is what the pictures of a product in this color show.
func picturesOf(p product, color string) []string {
	all := strings.Trim(p.title+", "+strings.ToLower(color), " ,")
	return []string{all, all + ", cận cảnh"}
}

func orNone(values []string) []string {
	if len(values) == 0 {
		return []string{""}
	}
	return values
}

func (d *shop) variant(ctx context.Context, productID int64, p product, position int, sku, color, size string) error {
	title := strings.Trim(color+" / "+size, " /")
	if title == "" {
		title = "Default Title"
	}
	var item, variant int64
	if err := d.id(ctx, &item, `INSERT INTO inventory_item (sku, unit_cost, weight_g) VALUES ($1, $2, $3) RETURNING id`, sku, p.price*45/100, p.weight); err != nil {
		return err
	}
	if err := d.id(ctx, &variant, `INSERT INTO product_variant (product_id, inventory_item_id, title, position, price, compare_at_price, image_ids)
		VALUES ($1, $2, $3, $4, $5, nullif($6::bigint, 0), ARRAY(SELECT image_id FROM product_image WHERE product_id = $1 AND alt = ANY ($7) ORDER BY position)) RETURNING id`,
		productID, item, title, position, p.price, p.compareAt, picturesOf(p, color)); err != nil {
		return err
	}
	if err := d.exec(ctx, `INSERT INTO variant_option_value (product_id, variant_id, option_id, option_value_id)
		SELECT o.product_id, $2::bigint, o.id, v.id FROM product_option o JOIN product_option_value v ON v.option_id = o.id
		WHERE o.product_id = $1 AND v.name = CASE o.name WHEN 'Màu' THEN $3::text ELSE $4::text END`, productID, variant, color, size); err != nil {
		return err
	}
	if p.status == "active" {
		d.variants = append(d.variants, variant)
	}
	if p.stock == 0 {
		return nil
	}
	_, err := d.AdjustStock(ctx, uuid.New().String(), d.location, item, int64(p.stock+d.random.IntN(p.stock/2+1)), "initial", 0)
	return err
}

func (d *shop) collections(ctx context.Context) error {
	return d.exec(ctx, `
		INSERT INTO collection (title, handle) VALUES ('Đồ linen', 'do-linen'), ('Dưới 200k', 'duoi-200k'), ('Hàng mới về', 'hang-moi-ve');
		INSERT INTO collection_condition (collection_id, field, attribute_key, relation, value)
		  SELECT id, 'attribute', 'Chất liệu', 'eq', 'Linen' FROM collection WHERE handle = 'do-linen';
		INSERT INTO collection_condition (collection_id, field, relation, value) SELECT id, 'price', 'lt', '200000' FROM collection WHERE handle = 'duoi-200k';
		INSERT INTO collection_pick (collection_id, product_id, mode) SELECT c.id, p.id, 'include' FROM collection c, product p
		  WHERE c.handle = 'hang-moi-ve' AND p.handle IN ('ao-khoac-denim', 'vay-midi-xep-ly', 'dam-linen-dang-suong');
		SELECT rebuild_collection(id) FROM collection`)
}

func (d *shop) customers(ctx context.Context) error {
	for i := range customerCount {
		given := i % len(givenNames)
		family := familyNames[(i*7)%len(familyNames)]
		if err := d.exec(ctx, `WITH c AS (
			  INSERT INTO customer (email, phone, first_name, last_name, state, accepts_marketing, created_at)
			  VALUES ($1::text, $2::text, $3::text, $4::text, $5, $6, now() - make_interval(hours => $7::int)) RETURNING id)
			INSERT INTO customer_address (customer_id, is_default, address) SELECT id, true, jsonb_build_object('first_name', $3::text, 'last_name', $4::text,
			  'phone', $2::text, 'address1', $8::text, 'city', $9::text, 'country', 'VN') FROM c`,
			fmt.Sprintf("%s%02d@example.com", latin[given], i+1), fmt.Sprintf("+8490%07d", 1_000_000+i*7919), givenNames[given], family,
			[]string{"active", "guest"}[i%2], i%3 == 0, (customerCount-i)*days*24/customerCount,
			fmt.Sprintf("%d %s", 10+i*3, streets[i%len(streets)]), cities[i%len(cities)]); err != nil {
			return err
		}
	}
	return d.exec(ctx, `INSERT INTO customer_group_member (group_id, customer_id) SELECT g.id, c.id FROM customer_group g, customer c WHERE g.name = 'VIP' AND c.id % 9 = 0`)
}

func (d *shop) priceLists(ctx context.Context) error {
	if err := d.exec(ctx, `INSERT INTO price_list (name, currency, adjustment_bps) VALUES ('Giá VIP', 'VND', -1000), ('Giá Shopee', 'VND', 500)`); err != nil {
		return err
	}
	return d.exec(ctx, `
		INSERT INTO price_list_assignment (price_list_id, customer_group_id, priority) SELECT l.id, g.id, 10 FROM price_list l, customer_group g WHERE l.name = 'Giá VIP' AND g.name = 'VIP';
		INSERT INTO price_list_assignment (price_list_id, channel_id, priority) SELECT l.id, c.id, 20 FROM price_list l, channel c WHERE l.name = 'Giá Shopee' AND c.name = 'Shopee';
		INSERT INTO price_list_price (price_list_id, variant_id, min_qty, price) SELECT l.id, v.id, q.min_qty, q.price
		  FROM price_list l, product_variant v JOIN product p ON p.id = v.product_id, (VALUES (1, 129000), (10, 119000)) AS q(min_qty, price)
		  WHERE l.name = 'Giá VIP' AND p.handle = 'tui-tote-canvas'`)
}

func (d *shop) discounts(ctx context.Context) error {
	return d.exec(ctx, `
		INSERT INTO discount (title, method, kind, class, value_type, value, min_subtotal, gets_all, once_per_customer, usage_limit, combines_shipping, starts_at, ends_at) VALUES
		  ('Chào bạn mới', 'code', 'amount_off_order', 'order', 'percentage', 1000, NULL, true, true, 500, true, now() - interval '90 days', NULL),
		  ('Miễn phí ship', 'code', 'free_shipping', 'shipping', 'percentage', 10000, 300000, true, false, NULL, true, now() - interval '90 days', NULL),
		  ('Giảm 50k đơn từ 1 triệu', 'automatic', 'amount_off_order', 'order', 'fixed', 50000, 1000000, true, false, NULL, true, now() - interval '90 days', NULL),
		  ('Tuần lễ linen', 'code', 'amount_off_products', 'product', 'percentage', 1500, NULL, false, false, NULL, true, now() + interval '7 days', now() + interval '14 days');
		INSERT INTO discount_code (discount_id, code) SELECT d.id, c.code FROM discount d JOIN (VALUES
		  ('Chào bạn mới', 'WELCOME10'), ('Miễn phí ship', 'FREESHIP'), ('Tuần lễ linen', 'LINEN15')) AS c(title, code) USING (title);
		INSERT INTO discount_target (discount_id, role, collection_id) SELECT d.id, 'gets', c.id FROM discount d, collection c WHERE d.title = 'Tuần lễ linen' AND c.handle = 'do-linen'`)
}

func (d *shop) orders(ctx context.Context) error {
	if err := d.ids(ctx, &d.methods, `SELECT m.id FROM shipping_method m JOIN shipping_zone z ON z.id = m.zone_id WHERE z.name = 'Toàn quốc' ORDER BY m.id`); err != nil {
		return err
	}
	var customers []int64
	if err := d.ids(ctx, &customers, `SELECT id FROM customer ORDER BY id`); err != nil {
		return err
	}
	for i := range orderCount {
		// More orders lately than long ago.
		left := 1 - float64(i)/orderCount
		age := time.Duration(math.Pow(left, 1.4) * days * 24 * float64(time.Hour))
		if err := d.order(ctx, customers[d.random.IntN(len(customers))], age); err != nil {
			return fmt.Errorf("order %d: %w", i+1, err)
		}
	}
	// The first stock came in before the first order.
	if err := d.exec(ctx, `UPDATE stock_movement SET created_at = (SELECT min(created_at) FROM orders) - interval '1 day' WHERE reason = 'initial'`); err != nil {
		return err
	}
	// Two that sell well are almost gone.
	var popular []int64
	if err := d.ids(ctx, &popular, `SELECT l.inventory_item_id FROM order_line l JOIN orders o ON o.id = l.order_id JOIN stock_level s ON s.inventory_item_id = l.inventory_item_id AND s.location_id = $1
		WHERE o.created_at > now() - interval '30 days' AND o.cancelled_at IS NULL AND s.available > 1 GROUP BY 1 ORDER BY sum(l.quantity) DESC, 1 LIMIT 2`, d.location); err != nil {
		return err
	}
	for _, item := range popular {
		var available int64
		if err := d.DB.QueryRow(ctx, `SELECT available FROM stock_level WHERE inventory_item_id = $1 AND location_id = $2`, item, d.location).Scan(&available); err != nil {
			return err
		}
		if _, err := d.AdjustStock(ctx, uuid.New().String(), d.location, item, 1-available, "correction", 0); err != nil {
			return err
		}
	}
	return nil
}

// unfinished adds what is still going on: a draft, carts that customers left, and stock on its way.
func (d *shop) unfinished(ctx context.Context) error {
	if err := d.exec(ctx, `
		INSERT INTO cart (customer_id, channel_id, currency, email, phone, shipping_address, payment_method, draft, note, updated_at)
		  SELECT c.id, CASE WHEN c.id % 4 <> 0 THEN $1::bigint END, 'VND', c.email, c.phone, a.address, 'bank_transfer', c.id % 4 = 0,
		         CASE WHEN c.id % 4 = 0 THEN 'Gọi lại sau 17h' END, now() - make_interval(hours => 3 + c.id::int * 5)
		  FROM customer c JOIN customer_address a ON a.customer_id = c.id AND a.is_default WHERE c.id <= 8`, d.channel); err != nil {
		return err
	}
	if err := d.exec(ctx, `INSERT INTO cart_line (cart_id, variant_id, quantity) SELECT c.id, ($1::bigint[])[1 + c.customer_id * 7 % cardinality($1::bigint[])], 1 + c.customer_id % 2
		FROM cart c WHERE c.status = 'active'`, d.variants); err != nil {
		return err
	}
	var items []int64
	if err := d.ids(ctx, &items, `SELECT s.inventory_item_id FROM stock_level s WHERE s.location_id = $1 AND s.available >= 20 ORDER BY 1 LIMIT 5`, d.location); err != nil {
		return err
	}
	var second int64
	if err := d.id(ctx, &second, `SELECT id FROM location WHERE id <> $1 LIMIT 1`, d.location); err != nil {
		return err
	}
	if _, err := d.CreateTransfer(ctx, uuid.New().String(), store.Transfer{FromLocationID: d.location, ToLocationID: second, Reference: "Bổ sung kho Hà Nội",
		ExpectedOn: time.Now().AddDate(0, 0, 3).Format(time.DateOnly), Items: []store.TransferItem{{InventoryItemID: items[0], Quantity: 10}, {InventoryItemID: items[1], Quantity: 8}}}, 0); err != nil {
		return err
	}
	if err := d.purchases(ctx, items); err != nil {
		return err
	}
	if _, err := d.SetAside(ctx, uuid.New().String(), d.location, items[4], 3, "quality_check", 0); err != nil {
		return err
	}
	return d.ask(ctx)
}

// ask has the customer whose parcel arrived last ask on the website for their money back, which nobody has answered.
func (d *shop) ask(ctx context.Context) error {
	var id int64
	item := store.ReturnItem{Quantity: 1, Reason: "not_as_described", Note: "Màu ngoài đời đậm hơn trong ảnh"}
	if err := d.DB.QueryRow(ctx, `SELECT l.order_id, r.fulfillment_id, r.fulfillment_order_line_id FROM returnable_line r JOIN order_line l ON l.id = r.order_line_id JOIN fulfillment f ON f.id = r.fulfillment_id
		WHERE f.delivery_status = 'delivered' AND r.returnable > 0 AND NOT EXISTS (SELECT 1 FROM order_return WHERE order_id = l.order_id)
		ORDER BY f.delivery_changed_at DESC, 2, 3 LIMIT 1`).Scan(&id, &item.FulfillmentID, &item.FulfillmentOrderLineID); err != nil {
		return err
	}
	_, err := d.CreateReturn(ctx, uuid.New().String(), store.NewReturn{OrderID: id, Requested: true, Online: true, Items: []store.ReturnItem{item}}, 0)
	return err
}

// reviews has customers say something about more than half of what arrived. Nobody has read the last ones yet.
func (d *shop) reviews(ctx context.Context) error {
	words := [][]string{
		{"Nhận hàng bị rách một đường ở mép, mình đã nhắn shop để đổi."},
		{"Đường may bên trong còn chỉ thừa, mình phải tự cắt.", "Vải mỏng hơn mình nghĩ."},
		{"Tạm được. Màu ngoài đời đậm hơn trong ảnh một chút."},
		{"Đẹp, đúng mô tả. Trừ một sao vì giao chậm hơn dự kiến một ngày.", "", "Ổn so với giá tiền. Giặt hai lần vẫn chưa phai màu."},
		{"Chất dày dặn, may chắc chắn, màu y như hình.", "Mua lần thứ hai rồi, lần nào cũng ưng.", "", "Giao nhanh, gói cẩn thận. Hàng đúng như ảnh.",
			"Mình phân vân mãi mới đặt, nhận hàng thì ưng ngay.\nĐi làm hay đi chơi đều hợp, giặt máy vẫn giữ dáng. Sẽ mua thêm màu khác.", "Chất lượng tốt hơn mình nghĩ với giá này."},
	}
	replies := map[int]string{1: "Shop xin lỗi bạn. Shop đã gửi cái khác, bạn không mất thêm phí nào nhé.", 2: "Shop xin lỗi bạn, shop sẽ kiểm tra kỹ hơn trước khi gửi."}
	found, err := d.DB.Query(ctx, `SELECT l.order_id, l.product_id, min(p.title), coalesce(min(split_part(l.variant_title, ' / ', 1)), ''), min(c.first_name) || ' ' || left(min(c.last_name), 1) || '.',
		  coalesce(bool_or(l.variant_title ~ '(^| / )(S|M|L|XL|[0-9]{2})$'), false)
		FROM order_line l JOIN orders o ON o.id = l.order_id JOIN product p ON p.id = l.product_id JOIN customer c ON c.id = o.customer_id
		WHERE EXISTS (SELECT 1 FROM fulfillment f WHERE f.order_id = o.id AND f.delivery_status = 'delivered') GROUP BY 1, 2 ORDER BY min(o.created_at), 2`)
	if err != nil {
		return err
	}
	type bought struct {
		Order, Product       int64
		Title, Color, Author string
		Sized                bool
	}
	all, err := pgx.CollectRows(found, pgx.RowToStructByPos[bought])
	if err != nil {
		return err
	}
	for i, b := range all {
		if i%5 > 2 {
			continue
		}
		rating := []int{5, 5, 4, 5, 3, 5, 5, 4, 5, 2, 5, 4, 5, 5, 1, 5, 4}[i%17]
		body, status, fit := words[rating-1][i/5%len(words[rating-1])], "published", ""
		switch left := len(all) - i; {
		case left <= 8:
			status = "waiting"
		case left <= 13:
			body, status, rating = "Nhận dạy lái xe, học phí ưu đãi, gọi ngay 0900 000 000.", "declined", 5
		}
		if b.Sized {
			fit = []string{"right", "right", "tight", "right", "right", "loose", ""}[i%7]
		}
		if i%11 == 0 {
			b.Author = ""
		}
		var id int64
		if err := d.id(ctx, &id, `INSERT INTO product_review (order_id, product_id, rating, fit, body, author, status, reason, reply, written_at)
			SELECT $1, $2, $3, nullif($4, ''), $5, $6, $7, CASE $7 WHEN 'declined' THEN 'spam' END, CASE $7 WHEN 'published' THEN $8 ELSE '' END,
			  least(now() - make_interval(mins => $9), max(delivery_changed_at) + make_interval(hours => $9 % 90)) FROM fulfillment WHERE order_id = $1 RETURNING id`,
			b.Order, b.Product, rating, fit, body, b.Author, status, replies[rating], 20+37*(len(all)-i)); err != nil {
			return err
		}
		if i%4 != 0 || status == "declined" {
			continue
		}
		for n := range 1 + i%3 {
			data, err := picture(b.Title, b.Color, 1.15+0.3*float64(n))
			if err != nil {
				return err
			}
			if err := d.exec(ctx, `WITH i AS (INSERT INTO image (content_type, data, size, from_customer) VALUES ('image/png', $2::bytea, octet_length($2::bytea), true) RETURNING id)
				INSERT INTO review_image (review_id, position, image_id) SELECT $1, $3, id FROM i`, id, data, n+1); err != nil {
				return err
			}
		}
	}
	return nil
}

// purchases orders three times: one arrived today, one is on its way and one is still a draft.
func (d *shop) purchases(ctx context.Context, items []int64) error {
	if err := d.exec(ctx, `
		INSERT INTO supplier (name, contact_name, phone, email, address, payment_terms) VALUES
		  ('Xưởng may Tân Bình', 'Chị Lan', '028 3811 0000', 'lan@xuongmay.example', '12 Trường Chinh, Tân Bình, Hồ Chí Minh', 'net30'),
		  ('Dệt may Phú Thọ', 'Anh Hùng', '0210 384 0000', 'hung@detmay.example', 'KCN Thụy Vân, Việt Trì, Phú Thọ', 'in_advance'),
		  ('Phụ kiện Minh Quân', '', '0901 000 000', '', '', 'cod')`); err != nil {
		return err
	}
	for _, o := range []struct {
		supplier, reference string
		ordered             int // Days ago.
		expected            int // Days from now.
		items               []int64
		quantity            int
		place               bool
	}{
		{"Xưởng may Tân Bình", "HD-0138", 12, 0, items[:2], 60, true},
		{"Xưởng may Tân Bình", "HD-0142", 2, 7, items[2:4], 50, true},
		{"Dệt may Phú Thọ", "", 0, 0, items[4:5], 40, false},
	} {
		var id int64
		if err := d.id(ctx, &id, `INSERT INTO purchase_order (supplier_id, to_location_id, reference, payment_terms, expected_on, created_at)
			SELECT id, $2, $3, payment_terms, CASE WHEN $6 THEN current_date + $5::integer END, now() - make_interval(days => $4) FROM supplier WHERE name = $1 RETURNING id`,
			o.supplier, d.location, o.reference, o.ordered, o.expected, o.place); err != nil {
			return err
		}
		if err := d.exec(ctx, `INSERT INTO purchase_order_line (purchase_order_id, inventory_item_id, title, variant_title, quantity, unit_cost, tax_rate_bps)
			SELECT $1, i.id, p.title, v.title, $3, i.unit_cost, 800 FROM unnest($2::bigint[]) WITH ORDINALITY AS x(id, n) JOIN inventory_item i ON i.id = x.id
			JOIN product_variant v ON v.inventory_item_id = i.id JOIN product p ON p.id = v.product_id ORDER BY x.n`, id, o.items, o.quantity); err != nil {
			return err
		}
		if err := d.exec(ctx, `INSERT INTO purchase_order_charge (purchase_order_id, kind, amount) VALUES ($1, 'shipping', 250000)`, id); err != nil {
			return err
		}
		if !o.place {
			continue
		}
		var transfer int64
		if err := d.id(ctx, &transfer, `SELECT place_purchase_order($1)`, id); err != nil {
			return err
		}
		if err := d.exec(ctx, `UPDATE purchase_order SET ordered_at = created_at WHERE id = $1`, id); err != nil {
			return err
		}
		if err := d.exec(ctx, `UPDATE stock_transfer t SET created_at = o.created_at FROM purchase_order o WHERE o.id = t.purchase_order_id AND t.id = $1`, transfer); err != nil {
			return err
		}
	}
	var transfer int64
	if err := d.id(ctx, &transfer, `SELECT id FROM stock_transfer WHERE purchase_order_id IS NOT NULL ORDER BY id LIMIT 1`); err != nil {
		return err
	}
	var lines []int64
	if err := d.ids(ctx, &lines, `SELECT id FROM stock_transfer_line WHERE transfer_id = $1 ORDER BY id`, transfer); err != nil {
		return err
	}
	return d.ReceiveTransfer(ctx, uuid.New().String(), transfer, []store.ArrivedItem{
		{LineID: lines[0], Quantity: 60, Action: "accept"},
		{LineID: lines[1], Quantity: 57, Action: "accept"},
		{LineID: lines[1], Quantity: 3, Action: "reject", Note: "Lỗi đường may"},
	}, false, 0)
}

func (d *shop) order(ctx context.Context, customer int64, age time.Duration) error {
	cart := uuid.New().String()
	var seller int64 // Staff enter the orders of the store.
	if customer%4 == 0 {
		seller = d.staff[customer/4%int64(len(d.staff))]
	}
	gateway := []string{"cod", "cod", "bank_transfer"}[d.random.IntN(3)]
	if err := d.exec(ctx, `INSERT INTO cart (id, customer_id, channel_id, currency, email, phone, shipping_address, shipping_method_id, payment_method, draft)
		SELECT $1, c.id, CASE WHEN c.id % 4 = 0 THEN (SELECT id FROM channel WHERE name = 'Cửa hàng') ELSE $3 END, 'VND', c.email, c.phone, a.address, $4, $5, $6 FROM customer c JOIN customer_address a ON a.customer_id = c.id WHERE c.id = $2`,
		cart, customer, d.channel, d.methods[d.random.IntN(len(d.methods))], gateway, seller != 0); err != nil {
		return err
	}
	for range 1 + d.random.IntN(3) {
		// Only what is still in stock.
		if err := d.exec(ctx, `INSERT INTO cart_line (cart_id, variant_id, quantity)
			SELECT $1, v.id, $3 FROM product_variant v JOIN stock_level s USING (inventory_item_id) WHERE v.id = $2 AND s.available > 5
			ON CONFLICT DO NOTHING`, cart, d.variants[d.random.IntN(len(d.variants))], 1+d.random.IntN(2)); err != nil {
			return err
		}
	}
	if d.random.IntN(4) == 0 {
		if err := d.exec(ctx, `INSERT INTO cart_discount_code (cart_id, discount_code_id) SELECT $1, id FROM discount_code WHERE code = $2`,
			cart, []string{"WELCOME10", "FREESHIP"}[d.random.IntN(2)]); err != nil {
			return err
		}
	}
	res, err := d.Quote(ctx, cart)
	if errors.Is(err, store.ErrCartEmpty) {
		return nil
	}
	if err != nil {
		return err
	}
	id, _, err := d.CheckoutDraft(ctx, cart, res.Quote.Total, seller)
	if err != nil {
		return err
	}
	if err := d.handle(ctx, id, gateway, age); err != nil {
		return err
	}
	return d.backdate(ctx, id, age)
}

// handle does what staff would have done by now.
func (d *shop) handle(ctx context.Context, id int64, gateway string, age time.Duration) error {
	luck := d.random.IntN(100)
	if luck < 5 {
		return d.Cancel(ctx, id, "customer", true, 0)
	}
	if age < 36*time.Hour && luck < 75 {
		return nil // Just came in.
	}
	if gateway == "bank_transfer" {
		if err := d.pay(ctx, id, gateway); err != nil {
			return err
		}
	}
	if luck < 12 {
		return nil // Forgotten.
	}
	if err := d.ship(ctx, id); err != nil {
		return err
	}
	if age < 4*24*time.Hour {
		return nil // On its way.
	}
	delivery := "delivered"
	if gateway == "cod" && luck < 16 {
		delivery = "refused"
	}
	if err := d.deliver(ctx, id, delivery); err != nil || delivery == "refused" {
		return err
	}
	if gateway == "cod" {
		if age < 8*24*time.Hour && luck < 50 {
			return nil // The carrier still has the money.
		}
		if err := d.pay(ctx, id, gateway); err != nil {
			return err
		}
	}
	if luck > 92 {
		return d.sendBack(ctx, id, luck)
	}
	if age > 30*24*time.Hour {
		return d.exec(ctx, `UPDATE orders SET closed_at = now() WHERE id = $1`, id)
	}
	return nil
}

func (d *shop) pay(ctx context.Context, id int64, gateway string) error {
	_, err := d.MarkAsPaid(ctx, store.ManualPayment{OrderID: id, Key: uuid.New().String(), Gateway: gateway})
	return err
}

func (d *shop) ship(ctx context.Context, id int64) error {
	var shipments []int64
	if err := d.ids(ctx, &shipments, `SELECT id FROM fulfillment_order WHERE order_id = $1 AND status = 'open' ORDER BY id`, id); err != nil {
		return err
	}
	for _, shipment := range shipments {
		if _, err := d.Fulfill(ctx, uuid.New().String(), store.Shipment{
			FulfillmentOrderID: shipment, Carrier: "GHN", TrackingNumber: fmt.Sprintf("GHN%08d", d.random.IntN(100_000_000)),
		}, 0); err != nil {
			return err
		}
	}
	return nil
}

func (d *shop) deliver(ctx context.Context, id int64, status string) error {
	var parcels []int64
	if err := d.ids(ctx, &parcels, `SELECT id FROM fulfillment WHERE order_id = $1 ORDER BY id`, id); err != nil {
		return err
	}
	for _, parcel := range parcels {
		if err := d.SetDelivery(ctx, parcel, status, 0); err != nil {
			return err
		}
	}
	return nil
}

// sendBack returns one product of an order. When the size was wrong the customer gets another one, if there is one in stock.
func (d *shop) sendBack(ctx context.Context, id int64, luck int) error {
	var item store.ReturnItem
	err := d.DB.QueryRow(ctx, `SELECT fulfillment_id, fulfillment_order_line_id FROM returnable_line r JOIN order_line l ON l.id = r.order_line_id
		WHERE l.order_id = $1 AND r.returnable > 0 ORDER BY 1, 2 LIMIT 1`, id).Scan(&item.FulfillmentID, &item.FulfillmentOrderLineID)
	if err != nil {
		return err
	}
	item.Quantity, item.Reason = 1, []string{"too_small", "changed_mind", "defective"}[luck%3]
	back := store.NewReturn{OrderID: id, Items: []store.ReturnItem{item}}
	if item.Reason == "too_small" {
		var other []int64
		if err := d.ids(ctx, &other, `SELECT v.id FROM fulfillment_order_line f JOIN order_line l ON l.id = f.order_line_id JOIN product_variant v ON v.product_id = l.product_id AND v.id <> l.variant_id
			WHERE f.id = $1 AND EXISTS (SELECT 1 FROM stock_level WHERE inventory_item_id = v.inventory_item_id AND available > 5) ORDER BY v.position DESC LIMIT 1`, item.FulfillmentOrderLineID); err != nil {
			return err
		}
		if len(other) > 0 {
			back.Exchange = []store.ExchangeItem{{VariantID: other[0], Quantity: 1}}
		}
	}
	returned, err := d.CreateReturn(ctx, uuid.New().String(), back, 0)
	if err != nil || luck > 97 {
		return err // Some are still on their way back.
	}
	if _, err := d.ProcessReturn(ctx, uuid.New().String(), store.Receipt{ReturnID: returned, LocationID: d.location}, 0); err != nil || luck > 95 {
		return err // Some haven't been refunded yet.
	}
	if len(back.Exchange) > 0 {
		if err := d.ship(ctx, id); err != nil {
			return err
		}
		return d.deliver(ctx, id, "delivered") // The two cost the same, so there's nothing to pay back.
	}
	_, err = d.RefundPayment(ctx, uuid.New().String(), store.Refund{OrderID: id}, 0)
	return err
}

// backdate moves an order and everything that happened to it into the past.
// Later steps get a few hours each, so the timeline looks real.
func (d *shop) backdate(ctx context.Context, id int64, age time.Duration) error {
	past, later := age.Seconds(), min(age.Seconds()/2, 48*3600)
	return pgx.BeginFunc(ctx, d.DB, func(tx pgx.Tx) error {
		for _, sql := range []string{
			`UPDATE orders SET created_at = now() - make_interval(secs => $2::float8), cancelled_at = CASE WHEN cancelled_at IS NOT NULL THEN now() - make_interval(secs => $2::float8 - $3::float8) END,
			   closed_at = CASE WHEN closed_at IS NOT NULL THEN now() - make_interval(secs => $2::float8 - $3::float8) END WHERE id = $1`,
			`UPDATE order_event SET created_at = now() - make_interval(secs => $2::float8 - CASE WHEN type LIKE 'order_placed%' THEN 0 ELSE $3::float8 END) WHERE order_id = $1`,
			`UPDATE payment_transaction SET created_at = now() - make_interval(secs => $2::float8 - CASE WHEN status = 'pending' THEN 0 ELSE $3::float8 END) WHERE order_id = $1`,
			`UPDATE fulfillment SET created_at = now() - make_interval(secs => $2::float8 - $3::float8),
			   delivery_changed_at = now() - make_interval(secs => $2::float8 - $3::float8) WHERE order_id = $1`,
			`UPDATE refund SET created_at = now() - make_interval(secs => $2::float8 - $3::float8) WHERE order_id = $1`,
			`UPDATE order_return SET created_at = now() - make_interval(secs => $2::float8 - $3::float8),
			   exchange_sent_at = CASE WHEN exchange_sent_at IS NOT NULL THEN now() - make_interval(secs => $2::float8 - $3::float8) END WHERE order_id = $1`,
			`UPDATE stock_movement SET created_at = now() - make_interval(secs => $2::float8 - CASE reason WHEN 'order_created' THEN 0 ELSE $3::float8 END) WHERE reference_type = 'order' AND reference_id = $1`,
		} {
			if _, err := tx.Exec(ctx, sql, id, past, later); err != nil {
				return err
			}
		}
		return nil
	})
}

// exec runs one statement with arguments, or several without.
func (d *shop) exec(ctx context.Context, sql string, args ...any) error {
	if len(args) == 0 {
		conn, err := d.DB.Acquire(ctx)
		if err != nil {
			return err
		}
		defer conn.Release()
		_, err = conn.Conn().PgConn().Exec(ctx, sql).ReadAll()
		return err
	}
	_, err := d.DB.Exec(ctx, sql, args...)
	return err
}

func (d *shop) id(ctx context.Context, id *int64, sql string, args ...any) error {
	return d.DB.QueryRow(ctx, sql, args...).Scan(id)
}

func (d *shop) ids(ctx context.Context, ids *[]int64, sql string, args ...any) error {
	rows, err := d.DB.Query(ctx, sql, args...)
	if err != nil {
		return err
	}
	*ids, err = pgx.CollectRows(rows, pgx.RowTo[int64])
	return err
}
