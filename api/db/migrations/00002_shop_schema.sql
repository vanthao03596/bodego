-- +goose Up
-- Postgres 14+. Tiền lưu bigint theo đơn vị nhỏ nhất (VND: 1 = 1đ).
-- Bán nhiều shop trên một DB: thêm shop_id vào đầu mọi khoá.

-- 1. SẢN PHẨM
CREATE TABLE product (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title       text NOT NULL,
  handle      text NOT NULL UNIQUE,
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  category_id bigint,
  attributes  jsonb NOT NULL DEFAULT '{}'      -- phần Shopify làm bằng metafield
);
CREATE TABLE product_option (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id bigint NOT NULL REFERENCES product ON DELETE CASCADE,
  name       text NOT NULL,
  position   smallint NOT NULL,
  UNIQUE (product_id, name),
  UNIQUE (product_id, id)
);
CREATE TABLE product_option_value (
  id        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  option_id bigint NOT NULL REFERENCES product_option ON DELETE CASCADE,
  name      text NOT NULL,
  position  smallint NOT NULL,
  UNIQUE (option_id, name),
  UNIQUE (option_id, id)
);
CREATE TABLE inventory_item (                  -- vật nằm trong kho, tách khỏi variant
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku               text UNIQUE,
  tracked           boolean NOT NULL DEFAULT true,
  requires_shipping boolean NOT NULL DEFAULT true,
  unit_cost         bigint,
  weight_g          integer NOT NULL DEFAULT 0
);
CREATE TABLE product_variant (                 -- thứ được bán
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id        bigint NOT NULL REFERENCES product ON DELETE CASCADE,
  inventory_item_id bigint NOT NULL UNIQUE REFERENCES inventory_item,
  title             text NOT NULL DEFAULT 'Default Title',
  position          smallint NOT NULL DEFAULT 1,
  price             bigint NOT NULL CHECK (price >= 0),
  compare_at_price  bigint,
  taxable           boolean NOT NULL DEFAULT true,
  oversell          boolean NOT NULL DEFAULT false,  -- Shopify: inventoryPolicy CONTINUE / DENY
  UNIQUE (product_id, id)
);
CREATE TABLE variant_option_value (            -- mỗi variant đúng một giá trị cho mỗi option
  product_id      bigint NOT NULL,
  variant_id      bigint NOT NULL,
  option_id       bigint NOT NULL,
  option_value_id bigint NOT NULL,
  PRIMARY KEY (variant_id, option_id),
  FOREIGN KEY (product_id, variant_id)      REFERENCES product_variant (product_id, id) ON DELETE CASCADE,
  FOREIGN KEY (product_id, option_id)       REFERENCES product_option (product_id, id),
  FOREIGN KEY (option_id, option_value_id)  REFERENCES product_option_value (option_id, id)
);
CREATE TABLE collection (                      -- bộ sưu tập = (điều kiện HOẶC chọn tay) TRỪ loại tay
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title      text NOT NULL,
  handle     text NOT NULL UNIQUE,
  match_type text NOT NULL DEFAULT 'all' CHECK (match_type IN ('all','any')),
  rebuilt_at timestamptz
);
CREATE TABLE collection_condition (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  collection_id bigint NOT NULL REFERENCES collection ON DELETE CASCADE,
  field         text NOT NULL CHECK (field IN ('price','title','category','attribute')),
  attribute_key text,
  relation      text NOT NULL,
  value         text NOT NULL,
  CHECK ((field = 'attribute') = (attribute_key IS NOT NULL)),
  CHECK (CASE field WHEN 'price'    THEN relation IN ('gt','lt','eq') AND value ~ '^[0-9]{1,18}$'
                    WHEN 'category' THEN relation = 'eq' AND value ~ '^[0-9]{1,18}$'
                    ELSE relation IN ('eq','contains') END)
);
CREATE TABLE collection_pick (                 -- phần chọn tay
  collection_id bigint NOT NULL REFERENCES collection ON DELETE CASCADE,
  product_id    bigint NOT NULL REFERENCES product ON DELETE CASCADE,
  mode          text NOT NULL CHECK (mode IN ('include','exclude')),
  PRIMARY KEY (collection_id, product_id)
);
CREATE TABLE collection_product (              -- kết quả tính sẵn, chỉ rebuild_collection() ghi vào đây
  collection_id bigint NOT NULL REFERENCES collection ON DELETE CASCADE,
  product_id    bigint NOT NULL REFERENCES product ON DELETE CASCADE,
  position      integer NOT NULL DEFAULT 0,    -- thứ tự kéo tay, giữ nguyên khi tính lại
  PRIMARY KEY (collection_id, product_id)
);
CREATE INDEX ON collection_product (product_id);

-- 2. KHÁCH HÀNG VÀ NHÓM KHÁCH
CREATE TABLE customer (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email             text,
  phone             text,                      -- lưu dạng +84...
  first_name        text,
  last_name         text,
  state             text NOT NULL DEFAULT 'guest' CHECK (state IN ('guest','active','disabled')),
  accepts_marketing boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX customer_email_ci ON customer (lower(email));
CREATE UNIQUE INDEX customer_phone_uq ON customer (phone);
CREATE TABLE customer_address (                -- sổ địa chỉ; đơn hàng giữ bản chụp riêng
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES customer ON DELETE CASCADE,
  is_default  boolean NOT NULL DEFAULT false,
  address     jsonb NOT NULL                   -- first_name, last_name, phone, address1, ward, city, country
);
CREATE UNIQUE INDEX customer_address_one_default ON customer_address (customer_id) WHERE is_default;
CREATE INDEX ON customer_address (customer_id);
CREATE TABLE customer_group (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name       text NOT NULL UNIQUE,
  min_orders integer CHECK (min_orders > 0)    -- 1 = ai đã có ít nhất 1 đơn; NULL = chỉ gồm người xếp tay
);
CREATE TABLE customer_group_member (           -- người xếp tay
  group_id    bigint NOT NULL REFERENCES customer_group ON DELETE CASCADE,
  customer_id bigint NOT NULL REFERENCES customer ON DELETE CASCADE,
  PRIMARY KEY (group_id, customer_id)
);

-- 3. KÊNH BÁN VÀ GIÁ THEO NGỮ CẢNH
CREATE TABLE channel (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE
);
CREATE TABLE product_publication (
  channel_id   bigint NOT NULL REFERENCES channel ON DELETE CASCADE,
  product_id   bigint NOT NULL REFERENCES product ON DELETE CASCADE,
  publish_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel_id, product_id)
);
CREATE TABLE price_list (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           text NOT NULL,
  currency       char(3) NOT NULL,
  adjustment_bps integer NOT NULL DEFAULT 0    -- -500 = giảm 5% so với giá gốc
);
CREATE TABLE price_list_price (                -- chỉ lưu giá ghi đè; min_qty > 1 = giá theo bậc
  price_list_id bigint NOT NULL REFERENCES price_list ON DELETE CASCADE,
  variant_id    bigint NOT NULL REFERENCES product_variant ON DELETE CASCADE,
  min_qty       integer NOT NULL DEFAULT 1 CHECK (min_qty >= 1),
  price         bigint NOT NULL CHECK (price >= 0),
  PRIMARY KEY (price_list_id, variant_id, min_qty)
);
CREATE TABLE price_list_assignment (           -- bảng giá áp cho ai; cả hai cột NULL = mọi khách, mọi kênh
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  price_list_id     bigint NOT NULL REFERENCES price_list ON DELETE CASCADE,
  channel_id        bigint REFERENCES channel ON DELETE CASCADE,
  customer_group_id bigint REFERENCES customer_group ON DELETE CASCADE,
  priority          smallint NOT NULL DEFAULT 100   -- khớp nhiều dòng thì lấy số nhỏ nhất
);

-- 4. TỒN KHO: số dư + sổ cái
CREATE TABLE location (
  id       bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name     text NOT NULL,
  priority smallint NOT NULL DEFAULT 100       -- số nhỏ được chọn trước khi chia đơn về kho
);
CREATE TABLE stock_level (
  location_id       bigint NOT NULL REFERENCES location,
  inventory_item_id bigint NOT NULL REFERENCES inventory_item,
  available         integer NOT NULL DEFAULT 0,          -- được âm khi oversell
  committed         integer NOT NULL DEFAULT 0 CHECK (committed >= 0),
  unavailable       integer NOT NULL DEFAULT 0 CHECK (unavailable >= 0),
  incoming          integer NOT NULL DEFAULT 0 CHECK (incoming >= 0),
  on_hand           integer GENERATED ALWAYS AS (available + committed + unavailable) STORED,
  PRIMARY KEY (location_id, inventory_item_id)
);
CREATE TABLE stock_movement (                  -- chỉ INSERT, không UPDATE / DELETE
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  idempotency_key   uuid NOT NULL,
  location_id       bigint NOT NULL,
  inventory_item_id bigint NOT NULL,
  state             text NOT NULL CHECK (state IN ('available','committed','unavailable','incoming')),
  delta             integer NOT NULL CHECK (delta <> 0),
  quantity_after    integer NOT NULL,
  reason            text NOT NULL,             -- order_created, order_fulfilled, order_cancelled, restock, manual_adjustment...
  reference_type    text,
  reference_id      bigint,
  actor_id          bigint,
  created_at        timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (location_id, inventory_item_id) REFERENCES stock_level,
  UNIQUE (idempotency_key, location_id, inventory_item_id, state)
);

-- 5. KHUYẾN MÃI
CREATE TABLE discount (
  id                  bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title               text NOT NULL,
  method              text NOT NULL CHECK (method IN ('code','automatic')),
  kind                text NOT NULL CHECK (kind IN ('amount_off_products','amount_off_order','buy_x_get_y','free_shipping')),
  class               text NOT NULL CHECK (class IN ('product','order','shipping')),
  value_type          text NOT NULL CHECK (value_type IN ('percentage','fixed')),
  value               bigint NOT NULL CHECK (value >= 0),   -- percentage tính theo bps: 1000 = 10%
  per_item            boolean NOT NULL DEFAULT false,  -- giảm số tiền cố định: true = trừ từng món, false = trừ một lần cho cả đơn
  max_shipping_price  bigint,                          -- miễn phí ship chỉ áp khi phí không quá mức này
  min_subtotal        bigint,
  min_quantity        integer,
  buys_quantity       integer,
  gets_quantity       integer,
  uses_per_order      integer CHECK (uses_per_order > 0),  -- mua X tặng Y lặp tối đa mấy lần trong một đơn; NULL = không giới hạn
  buys_all            boolean NOT NULL DEFAULT false,
  gets_all            boolean NOT NULL DEFAULT false,  -- cờ rõ ràng, không suy từ "bảng target rỗng"
  usage_limit         integer,
  once_per_customer   boolean NOT NULL DEFAULT false,
  combines_product    boolean NOT NULL DEFAULT false,
  combines_order      boolean NOT NULL DEFAULT false,
  combines_shipping   boolean NOT NULL DEFAULT false,
  starts_at           timestamptz NOT NULL,
  ends_at             timestamptz,
  used_count          integer NOT NULL DEFAULT 0,  -- chỉ tăng khi có giới hạn lượt; còn lại đếm từ discount_redemption
  CHECK (ends_at IS NULL OR ends_at > starts_at),
  CHECK (kind <> 'buy_x_get_y' OR (buys_quantity > 0 AND gets_quantity > 0)),
  CHECK (value_type <> 'percentage' OR value <= 10000),
  CHECK (class = CASE kind WHEN 'amount_off_order' THEN 'order' WHEN 'free_shipping' THEN 'shipping' ELSE 'product' END),
  CHECK (max_shipping_price IS NULL OR class = 'shipping')
);
CREATE INDEX discount_automatic ON discount (starts_at) WHERE method = 'automatic';
CREATE TABLE discount_code (                   -- một chương trình, nhiều mã
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  discount_id bigint NOT NULL REFERENCES discount ON DELETE CASCADE,
  code        text NOT NULL
);
CREATE UNIQUE INDEX discount_code_ci ON discount_code (lower(code));
CREATE TABLE discount_target (                 -- điều kiện mua (buys) và phần được giảm (gets)
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  discount_id   bigint NOT NULL REFERENCES discount ON DELETE CASCADE,
  role          text NOT NULL CHECK (role IN ('buys','gets')),
  product_id    bigint REFERENCES product ON DELETE CASCADE,
  variant_id    bigint REFERENCES product_variant ON DELETE CASCADE,
  collection_id bigint REFERENCES collection ON DELETE CASCADE,
  CHECK (num_nonnulls(product_id, variant_id, collection_id) = 1)
);
CREATE INDEX ON discount_target (discount_id);
CREATE TABLE discount_customer_group (         -- không có dòng nào = mọi khách đều dùng được
  discount_id bigint NOT NULL REFERENCES discount ON DELETE CASCADE,
  group_id    bigint NOT NULL REFERENCES customer_group,  -- cố ý không CASCADE: xoá nhóm mà mất dòng này thì mã thành mở cho tất cả
  PRIMARY KEY (discount_id, group_id)
);

-- 6. PHÍ VẬN CHUYỂN: vùng -> phương thức -> bậc giá
CREATE TABLE shipping_zone (
  id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL UNIQUE
);
CREATE TABLE shipping_zone_region (            -- '*' = tất cả; dòng cụ thể hơn thắng
  country text NOT NULL,                       -- 'VN' hoặc '*'
  city    text NOT NULL DEFAULT '*',           -- so khớp đúng chữ với địa chỉ, nên dùng mã tỉnh thành khi chạy thật
  zone_id bigint NOT NULL REFERENCES shipping_zone ON DELETE CASCADE,
  PRIMARY KEY (country, city),                 -- một nơi chỉ thuộc một vùng
  CHECK (country <> '*' OR city = '*')
);
CREATE TABLE shipping_method (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  zone_id    bigint NOT NULL REFERENCES shipping_zone ON DELETE CASCADE,
  name       text NOT NULL,
  active     boolean NOT NULL DEFAULT true,
  rate_basis text NOT NULL DEFAULT 'flat' CHECK (rate_basis IN ('flat','weight','subtotal')),
  free_from  bigint,                           -- tiền hàng SAU giảm giá đạt mức này thì miễn phí
  min_days   smallint,
  max_days   smallint,
  CHECK (max_days >= min_days),
  UNIQUE (zone_id, name)
);
CREATE TABLE shipping_rate (                   -- mỗi bậc chỉ ghi điểm bắt đầu, nên không thể hở hay chồng nhau
  method_id  bigint NOT NULL REFERENCES shipping_method ON DELETE CASCADE,
  from_value bigint NOT NULL DEFAULT 0 CHECK (from_value >= 0),  -- gram hoặc tiền hàng, tuỳ rate_basis
  price      bigint CHECK (price >= 0),        -- NULL = từ mức này trở lên không nhận giao
  PRIMARY KEY (method_id, from_value)
);

-- 7. GIỎ HÀNG = CHECKOUT: cùng một bản ghi, điền dần thông tin
CREATE TABLE cart (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),  -- không dùng số tăng dần, vì ai đoán được ID là xem được giỏ
  customer_id      bigint REFERENCES customer ON DELETE SET NULL,
  channel_id       bigint REFERENCES channel,
  currency         char(3) NOT NULL,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','expired')),
  email            text,
  phone            text,
  shipping_address jsonb,
  billing_address  jsonb,                      -- NULL = giống địa chỉ giao
  shipping_method_id bigint REFERENCES shipping_method ON DELETE SET NULL,  -- không lưu phí: luôn tính lại bằng shipping_options()
  payment_method   text,
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cart_abandoned ON cart (updated_at) WHERE status = 'active';  -- giỏ bỏ quên = active + có liên hệ + lâu không đổi
CREATE TABLE cart_line (                       -- không lưu giá: luôn đọc giá mới bằng variant_price()
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cart_id         uuid NOT NULL REFERENCES cart ON DELETE CASCADE,
  variant_id      bigint NOT NULL REFERENCES product_variant ON DELETE CASCADE,
  quantity        integer NOT NULL CHECK (quantity > 0),
  properties      jsonb NOT NULL DEFAULT '{}', -- ghi chú, khắc tên... khác nhau thì thành dòng khác
  properties_hash text GENERATED ALWAYS AS (md5(properties::text)) STORED,
  UNIQUE (cart_id, variant_id, properties_hash)
);
CREATE TABLE cart_discount_code (
  cart_id          uuid NOT NULL REFERENCES cart ON DELETE CASCADE,
  discount_code_id bigint NOT NULL REFERENCES discount_code ON DELETE CASCADE,
  PRIMARY KEY (cart_id, discount_code_id)
);

-- 8. ĐƠN HÀNG: bản chụp lúc mua
CREATE SEQUENCE order_number_seq START 1001;   -- có thể nhảy số khi giao dịch bị huỷ
CREATE TABLE orders (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  number             text NOT NULL UNIQUE,
  customer_id        bigint REFERENCES customer ON DELETE SET NULL,
  cart_id            uuid UNIQUE REFERENCES cart,  -- UNIQUE: một giỏ chỉ ra tối đa một đơn
  channel_id         bigint REFERENCES channel,
  email              text,
  phone              text,
  currency           char(3) NOT NULL,
  subtotal           bigint NOT NULL,          -- trước giảm giá
  discount_total     bigint NOT NULL DEFAULT 0,   -- gồm cả phần giảm phí ship
  shipping_total     bigint NOT NULL DEFAULT 0,   -- trước giảm giá
  tax_total          bigint NOT NULL DEFAULT 0,
  total              bigint GENERATED ALWAYS AS (subtotal - discount_total + shipping_total + tax_total) STORED,
  shipping_address   jsonb,                    -- bản chụp, không trỏ sang sổ địa chỉ
  billing_address    jsonb,
  financial_status   text NOT NULL DEFAULT 'pending',      -- pending, partially_paid, paid... Ba trục trạng thái độc lập
  fulfillment_status text NOT NULL DEFAULT 'unfulfilled',
  return_status      text NOT NULL DEFAULT 'no_return',
  cancelled_at       timestamptz,
  cancel_reason      text,                     -- customer, inventory, fraud, declined, staff, other
  closed_at          timestamptz,              -- lưu trữ: không còn gì phải làm với đơn này
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON orders (customer_id);
CREATE TABLE order_line (
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id          bigint NOT NULL REFERENCES orders,
  product_id        bigint REFERENCES product ON DELETE SET NULL,
  variant_id        bigint REFERENCES product_variant ON DELETE SET NULL,
  inventory_item_id bigint REFERENCES inventory_item,  -- giữ riêng: xoá variant rồi vẫn biết trừ, nhập kho món nào
  title             text NOT NULL,             -- chép lại, không JOIN khi hiển thị đơn cũ
  variant_title     text,
  sku               text,
  unit_price        bigint NOT NULL,
  quantity          integer NOT NULL CHECK (quantity > 0),
  requires_shipping boolean NOT NULL,
  properties        jsonb NOT NULL DEFAULT '{}',
  UNIQUE (order_id, id)
);
CREATE TABLE order_shipping_line (             -- phí ship là một dòng riêng của đơn, có giảm giá riêng
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id           bigint NOT NULL REFERENCES orders,
  shipping_method_id bigint REFERENCES shipping_method ON DELETE SET NULL,
  title              text NOT NULL,
  price              bigint NOT NULL CHECK (price >= 0),
  UNIQUE (order_id, id)
);
CREATE TABLE discount_application (            -- bản chụp chương trình đã áp vào đơn
  order_id    bigint NOT NULL REFERENCES orders,
  index       smallint NOT NULL,
  discount_id bigint REFERENCES discount ON DELETE SET NULL,
  code        text,
  title       text NOT NULL,
  value_type  text NOT NULL,
  value       bigint NOT NULL,
  allocation  text NOT NULL CHECK (allocation IN ('across','each')),
  target      text NOT NULL DEFAULT 'line_item' CHECK (target IN ('line_item','shipping_line')),
  PRIMARY KEY (order_id, index)
);
CREATE TABLE discount_allocation (             -- số tiền giảm của từng dòng hàng, hoặc của dòng phí ship
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id         bigint NOT NULL,
  index            smallint NOT NULL,
  order_line_id    bigint,
  shipping_line_id bigint,
  amount           bigint NOT NULL CHECK (amount >= 0),
  CHECK (num_nonnulls(order_line_id, shipping_line_id) = 1),
  UNIQUE (order_line_id, index),
  UNIQUE (shipping_line_id, index),
  FOREIGN KEY (order_id, order_line_id)    REFERENCES order_line (order_id, id),
  FOREIGN KEY (order_id, shipping_line_id) REFERENCES order_shipping_line (order_id, id),
  FOREIGN KEY (order_id, index)            REFERENCES discount_application
);
CREATE TABLE tax_line (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_line_id bigint NOT NULL REFERENCES order_line,
  title         text NOT NULL,
  rate_bps      integer NOT NULL,
  amount        bigint NOT NULL
);
CREATE INDEX ON tax_line (order_line_id);
CREATE TABLE discount_redemption (             -- ai đã dùng; customer_key = email hoặc SĐT
  discount_id  bigint NOT NULL REFERENCES discount,
  order_id     bigint NOT NULL REFERENCES orders,
  customer_key text,
  PRIMARY KEY (discount_id, order_id)
);
CREATE INDEX ON discount_redemption (discount_id, customer_key);

-- 9. GIAO HÀNG: việc cần giao (fulfillment_order) khác lần đã giao (fulfillment)
CREATE TABLE fulfillment_order (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id        bigint NOT NULL REFERENCES orders,
  location_id     bigint NOT NULL REFERENCES location,
  delivery_method text NOT NULL CHECK (delivery_method IN ('shipping','pickup','none')),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','closed','cancelled'))
);
CREATE INDEX ON fulfillment_order (order_id);
CREATE TABLE fulfillment_order_line (
  id                   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  fulfillment_order_id bigint NOT NULL REFERENCES fulfillment_order,
  order_line_id        bigint NOT NULL REFERENCES order_line,
  quantity             integer NOT NULL CHECK (quantity > 0),
  remaining_quantity   integer NOT NULL,
  CHECK (remaining_quantity BETWEEN 0 AND quantity)
);
CREATE INDEX ON fulfillment_order_line (fulfillment_order_id);
CREATE INDEX ON fulfillment_order_line (order_line_id);
CREATE TABLE fulfillment (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id        bigint NOT NULL REFERENCES orders,
  name            text NOT NULL UNIQUE,        -- #1004-F1
  status          text NOT NULL DEFAULT 'success',
  carrier         text,
  tracking_number text,
  idempotency_key uuid NOT NULL UNIQUE,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON fulfillment (order_id);
CREATE TABLE fulfillment_line (
  fulfillment_id            bigint NOT NULL REFERENCES fulfillment,
  fulfillment_order_line_id bigint NOT NULL REFERENCES fulfillment_order_line,
  quantity                  integer NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (fulfillment_id, fulfillment_order_line_id)
);

-- 10. TRẢ HÀNG VÀ TIỀN: ba việc tách rời
--   order_return         khách xin trả món nào, vì sao
--   refund, refund_line  giá trị đơn giảm bao nhiêu, hàng nhập lại kho nào (có thể chưa trả đồng nào)
--   payment_transaction  tiền thực sự đi ra
CREATE TABLE order_return (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id     bigint NOT NULL REFERENCES orders,
  name         text NOT NULL UNIQUE,           -- #1004-R1
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('requested','open','closed','declined','cancelled')),
  shipping_fee bigint NOT NULL DEFAULT 0 CHECK (shipping_fee >= 0),  -- phí gửi trả tính cho khách
  idempotency_key uuid NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  closed_at    timestamptz
);
CREATE INDEX ON order_return (order_id);
CREATE TABLE return_line (                     -- trỏ vào lần ĐÃ GIAO, vì chưa giao thì không có gì để trả
  id                        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  return_id                 bigint NOT NULL REFERENCES order_return,
  fulfillment_id            bigint NOT NULL,
  fulfillment_order_line_id bigint NOT NULL,
  quantity                  integer NOT NULL CHECK (quantity > 0),
  reason                    text NOT NULL,     -- too_small, changed_mind, not_as_described, wrong_item...
  note                      text,
  restocking_fee            bigint NOT NULL DEFAULT 0 CHECK (restocking_fee >= 0),
  FOREIGN KEY (fulfillment_id, fulfillment_order_line_id) REFERENCES fulfillment_line,
  UNIQUE (return_id, fulfillment_id, fulfillment_order_line_id)
);
CREATE INDEX ON return_line (fulfillment_id, fulfillment_order_line_id);
CREATE TABLE refund (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id   bigint NOT NULL REFERENCES orders,
  kind       text NOT NULL CHECK (kind IN ('removal','return','payment')),  -- bỏ món chưa giao; nhận hàng trả; trả tiền cho khách
  return_id  bigint REFERENCES order_return,
  adjustment bigint NOT NULL DEFAULT 0,        -- giảm thêm ngoài tiền hàng (đền bù, hoàn phí ship); số âm = giữ lại phí
  reason     text,
  idempotency_key uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'return') = (return_id IS NOT NULL))
);
CREATE INDEX ON refund (order_id);
CREATE INDEX ON refund (return_id);
CREATE TABLE refund_line (
  id             bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  refund_id      bigint NOT NULL REFERENCES refund,
  order_line_id  bigint NOT NULL REFERENCES order_line,
  return_line_id bigint REFERENCES return_line,
  quantity       integer NOT NULL CHECK (quantity > 0),
  restock_type   text NOT NULL CHECK (restock_type IN ('cancel','return','no_restock')),
  location_id    bigint REFERENCES location,   -- kho nhận lại, không nhất thiết là kho đã giao
  subtotal       bigint NOT NULL,
  discount       bigint NOT NULL DEFAULT 0,
  tax            bigint NOT NULL DEFAULT 0,
  CHECK ((restock_type = 'no_restock') = (location_id IS NULL))
);
CREATE INDEX ON refund_line (refund_id);
CREATE INDEX ON refund_line (order_line_id);
CREATE INDEX ON refund_line (return_line_id);
CREATE TABLE payment_transaction (             -- chỉ INSERT; mỗi lần tiền đổi trạng thái là một dòng mới trỏ về dòng trước
  id                bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id          bigint NOT NULL REFERENCES orders,
  parent_id         bigint REFERENCES payment_transaction,
  refund_id         bigint REFERENCES refund,
  kind              text NOT NULL CHECK (kind IN ('authorization','capture','sale','void','refund')),
  status            text NOT NULL CHECK (status IN ('pending','success','failure')),
  gateway           text NOT NULL,
  gateway_reference text,                      -- mã giao dịch bên cổng thanh toán
  amount            bigint NOT NULL,
  idempotency_key   uuid NOT NULL UNIQUE,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (amount > 0 OR (kind = 'void' AND amount = 0)),
  CHECK (kind <> 'refund' OR (parent_id IS NOT NULL AND refund_id IS NOT NULL))
);
CREATE INDEX ON payment_transaction (order_id);
CREATE INDEX ON payment_transaction (parent_id);
CREATE UNIQUE INDEX payment_gateway_reference ON payment_transaction (gateway, gateway_reference, status) WHERE kind = 'sale';
CREATE TABLE order_event (                     -- timeline chỉ ghi thêm
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id   bigint NOT NULL REFERENCES orders,
  type       text NOT NULL,                    -- order_placed, order_sale_success...
  actor_id   bigint,
  payload    jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON order_event (order_id);

-- 11. HÀM VÀ VIEW ĐỌC
-- +goose StatementBegin
CREATE FUNCTION customer_in_group(p_customer_id bigint, p_group_id bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM customer_group_member WHERE group_id = p_group_id AND customer_id = p_customer_id)
      OR EXISTS (SELECT 1 FROM customer_group g WHERE g.id = p_group_id AND g.min_orders <=
                   (SELECT count(*) FROM orders WHERE customer_id = p_customer_id AND cancelled_at IS NULL));
$$;
-- +goose StatementEnd

-- Giá của một variant cho đúng khách, đúng kênh, đúng số lượng
-- +goose StatementBegin
CREATE FUNCTION variant_price(p_variant_id bigint, p_quantity bigint, p_currency char(3), p_channel_id bigint, p_customer_id bigint)
RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT coalesce(
           (SELECT o.price FROM price_list_price o
            WHERE o.price_list_id = pl.id AND o.variant_id = v.id AND o.min_qty <= p_quantity
            ORDER BY o.min_qty DESC LIMIT 1),
           round(v.price * (10000 + coalesce(pl.adjustment_bps, 0)) / 10000.0)::bigint)
  FROM product_variant v
  LEFT JOIN LATERAL (
    SELECT l.id, l.adjustment_bps
    FROM price_list l JOIN price_list_assignment a ON a.price_list_id = l.id
    WHERE l.currency = p_currency
      AND (a.channel_id IS NULL OR a.channel_id = p_channel_id)
      AND (a.customer_group_id IS NULL OR customer_in_group(p_customer_id, a.customer_group_id))
    ORDER BY a.priority, a.id LIMIT 1) pl ON true
  WHERE v.id = p_variant_id;
$$;
-- +goose StatementEnd

-- Các cách giao khả dụng cho một giỏ. p_merchandise = tiền hàng sau giảm giá, chưa thuế
-- +goose StatementBegin
CREATE FUNCTION shipping_options(p_cart_id uuid, p_merchandise bigint)
RETURNS TABLE (method_id bigint, name text, price bigint, min_days smallint, max_days smallint)
LANGUAGE sql STABLE AS $$
  WITH c AS (
    SELECT shipping_address->>'country' AS country, shipping_address->>'city' AS city,
           (SELECT sum(i.weight_g::bigint * l.quantity)
            FROM cart_line l JOIN product_variant v ON v.id = l.variant_id JOIN inventory_item i ON i.id = v.inventory_item_id
            WHERE l.cart_id = p_cart_id AND i.requires_shipping) AS weight_g   -- NULL = không có món nào cần giao
    FROM cart WHERE id = p_cart_id
  ), z AS (
    SELECT r.zone_id FROM shipping_zone_region r, c
    WHERE r.country IN (c.country, '*') AND r.city IN (c.city, '*') AND c.country IS NOT NULL
    ORDER BY r.country = '*', r.city = '*' LIMIT 1
  )
  SELECT m.id, m.name, CASE WHEN p_merchandise >= m.free_from THEN 0 ELSE t.price END, m.min_days, m.max_days
  FROM c CROSS JOIN z
  JOIN shipping_method m ON m.zone_id = z.zone_id AND m.active
  CROSS JOIN LATERAL (
    SELECT r.price FROM shipping_rate r
    WHERE r.method_id = m.id
      AND r.from_value <= CASE m.rate_basis WHEN 'weight' THEN c.weight_g WHEN 'subtotal' THEN p_merchandise ELSE 0 END
    ORDER BY r.from_value DESC LIMIT 1) t
  WHERE c.weight_g IS NOT NULL AND t.price IS NOT NULL
  ORDER BY 3, 1;
$$;
-- +goose StatementEnd

-- Tính lại bộ sưu tập. Gọi khi sửa điều kiện, và khi sản phẩm hay giá thay đổi (nên đẩy vào hàng đợi)
-- +goose StatementBegin
CREATE FUNCTION rebuild_collection(p_collection_id bigint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  v_match text;
  v_ids   bigint[];
BEGIN
  SELECT match_type INTO v_match FROM collection WHERE id = p_collection_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'COLLECTION_NOT_FOUND'; END IF;

  SELECT coalesce(array_agg(w.id), '{}') INTO v_ids FROM (
    (SELECT p.id
     FROM product p
     JOIN collection_condition k ON k.collection_id = p_collection_id
     CROSS JOIN LATERAL (SELECT coalesce(CASE k.field
       WHEN 'price'    THEN EXISTS (SELECT 1 FROM product_variant v WHERE v.product_id = p.id AND
                              CASE k.relation WHEN 'gt' THEN v.price > k.value::bigint WHEN 'lt' THEN v.price < k.value::bigint ELSE v.price = k.value::bigint END)
       WHEN 'category' THEN p.category_id = k.value::bigint
       ELSE CASE k.relation WHEN 'eq' THEN lower(t.txt) = lower(k.value) ELSE strpos(lower(t.txt), lower(k.value)) > 0 END
     END, false) AS ok
     FROM (SELECT CASE k.field WHEN 'title' THEN p.title ELSE p.attributes->>k.attribute_key END AS txt) t) m
     GROUP BY p.id
     HAVING CASE v_match WHEN 'all' THEN bool_and(m.ok) ELSE bool_or(m.ok) END
     UNION
     SELECT product_id FROM collection_pick WHERE collection_id = p_collection_id AND mode = 'include')
    EXCEPT
    SELECT product_id FROM collection_pick WHERE collection_id = p_collection_id AND mode = 'exclude') w;

  DELETE FROM collection_product WHERE collection_id = p_collection_id AND product_id <> ALL (v_ids);
  INSERT INTO collection_product (collection_id, product_id) SELECT p_collection_id, unnest(v_ids) ON CONFLICT DO NOTHING;
  UPDATE collection SET rebuilt_at = now() WHERE id = p_collection_id;
  RETURN cardinality(v_ids);
END $$;
-- +goose StatementEnd

-- Mỗi dòng đã giao còn được trả bao nhiêu. Phiếu đã đóng chỉ tính số thực nhận, phần khách không gửi về được trả lại quyền trả.
CREATE VIEW returnable_line AS
SELECT f.order_id, fl.fulfillment_id, fl.fulfillment_order_line_id, fol.order_line_id,
       fl.quantity - coalesce((SELECT sum(CASE WHEN r.status = 'closed'
                                               THEN (SELECT coalesce(sum(x.quantity), 0) FROM refund_line x WHERE x.return_line_id = rl.id)
                                               ELSE rl.quantity END)
                               FROM return_line rl JOIN order_return r ON r.id = rl.return_id
                               WHERE rl.fulfillment_id = fl.fulfillment_id AND rl.fulfillment_order_line_id = fl.fulfillment_order_line_id
                                 AND r.status NOT IN ('declined','cancelled')), 0) AS returnable
FROM fulfillment_line fl
JOIN fulfillment f ON f.id = fl.fulfillment_id
JOIN fulfillment_order_line fol ON fol.id = fl.fulfillment_order_line_id;

-- Đơn hiện còn đáng giá bao nhiêu và ai đang nợ ai. balance > 0: shop nợ khách; < 0: khách còn phải trả
CREATE VIEW order_balance AS
SELECT o.id AS order_id, o.number, o.total AS original_total, o.total - r.reduced AS current_total,
       p.paid, p.refunded, p.paid - p.refunded - (o.total - r.reduced) AS balance
FROM orders o
CROSS JOIN LATERAL (
  SELECT coalesce((SELECT sum(l.subtotal - l.discount + l.tax) FROM refund_line l JOIN refund f ON f.id = l.refund_id WHERE f.order_id = o.id), 0)
       + coalesce((SELECT sum(f.adjustment) FROM refund f WHERE f.order_id = o.id), 0) AS reduced) r
CROSS JOIN LATERAL (
  SELECT coalesce(sum(t.amount) FILTER (WHERE t.kind IN ('sale','capture')), 0) AS paid,
         coalesce(sum(t.amount) FILTER (WHERE t.kind = 'refund'), 0) AS refunded
  FROM payment_transaction t WHERE t.order_id = o.id AND t.status = 'success') p;

-- 12. HÀM NỘI BỘ: các hàm thao tác gọi tới, ứng dụng không gọi trực tiếp

-- Khoá đơn. Mọi thao tác trên đơn đều qua đây trước, nên hai người làm cùng lúc thì người sau thấy kết quả của người trước.
-- +goose StatementBegin
CREATE FUNCTION lock_order(p_order_id bigint) RETURNS orders
LANGUAGE plpgsql AS $$
DECLARE o orders;
BEGIN
  SELECT * INTO o FROM orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'ORDER_NOT_FOUND'; END IF;
  RETURN o;
END $$;
-- +goose StatementEnd

-- Đổi tồn kho và ghi sổ trong cùng một lệnh. Món không theo dõi tồn thì bỏ qua.
-- +goose StatementBegin
CREATE FUNCTION move_stock(p_key uuid, p_location_id bigint, p_inventory_item_id bigint, p_available integer, p_committed integer,
                           p_reason text, p_reference_type text, p_reference_id bigint, p_actor_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE s stock_level;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM inventory_item WHERE id = p_inventory_item_id AND tracked) THEN RETURN; END IF;
  INSERT INTO stock_level (location_id, inventory_item_id) VALUES (p_location_id, p_inventory_item_id) ON CONFLICT DO NOTHING;
  UPDATE stock_level SET available = available + p_available, committed = committed + p_committed
   WHERE location_id = p_location_id AND inventory_item_id = p_inventory_item_id RETURNING * INTO s;
  INSERT INTO stock_movement (idempotency_key, location_id, inventory_item_id, state, delta, quantity_after, reason, reference_type, reference_id, actor_id)
  SELECT p_key, p_location_id, p_inventory_item_id, m.state, m.delta, m.quantity_after, p_reason, p_reference_type, p_reference_id, p_actor_id
  FROM (VALUES ('available', p_available, s.available), ('committed', p_committed, s.committed)) AS m(state, delta, quantity_after)
  WHERE m.delta <> 0;
END $$;
-- +goose StatementEnd

-- Ghi một dòng giảm giá trị đơn cho p_quantity món. Tiền giảm và thuế chia theo số món;
-- phần lẻ được tính luỹ kế, nên trả từng món một cộng lại vẫn đúng bằng trả cả dòng.
-- +goose StatementBegin
CREATE FUNCTION add_refund_line(p_refund_id bigint, p_order_line_id bigint, p_return_line_id bigint, p_quantity integer,
                                p_restock_type text, p_location_id bigint) RETURNS void
LANGUAGE sql AS $$
  INSERT INTO refund_line (refund_id, order_line_id, return_line_id, quantity, restock_type, location_id, subtotal, discount, tax)
  SELECT p_refund_id, l.id, p_return_line_id, p_quantity, p_restock_type, p_location_id, l.unit_price * p_quantity,
         round(d.amount * (x.done + p_quantity) / l.quantity) - round(d.amount * x.done / l.quantity),
         round(t.amount * (x.done + p_quantity) / l.quantity) - round(t.amount * x.done / l.quantity)
  FROM order_line l
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::numeric AS amount FROM discount_allocation WHERE order_line_id = l.id) d
  CROSS JOIN LATERAL (SELECT coalesce(sum(amount), 0)::numeric AS amount FROM tax_line WHERE order_line_id = l.id) t
  CROSS JOIN LATERAL (SELECT coalesce(sum(quantity), 0) AS done FROM refund_line WHERE order_line_id = l.id) x
  WHERE l.id = p_order_line_id;
$$;
-- +goose StatementEnd

-- Giá trị đơn không xuống dưới 0. Xảy ra khi đã đền bù khách một khoản, rồi khách trả lại hết hàng:
-- khoản đã đền bù phải trừ vào số còn phải trả.
-- +goose StatementBegin
CREATE FUNCTION floor_order_total(p_refund_id bigint) RETURNS void
LANGUAGE sql AS $$
  UPDATE refund f SET adjustment = f.adjustment + b.current_total
  FROM order_balance b WHERE f.id = p_refund_id AND b.order_id = f.order_id AND b.current_total < 0;
$$;
-- +goose StatementEnd

-- Tính lại ba trạng thái của đơn từ dữ liệu gốc. Trạng thái không bao giờ được gán tay.
-- +goose StatementBegin
CREATE FUNCTION refresh_order_status(p_order_id bigint) RETURNS void
LANGUAGE sql AS $$
  UPDATE orders o SET
    financial_status = CASE
      WHEN o.total = 0 THEN 'paid'                                    -- giảm hết 100%: không có gì để thu
      WHEN b.paid = 0 AND b.current_total <= 0 THEN 'voided'          -- huỷ khi chưa thu
      WHEN b.paid = 0 THEN 'pending'
      WHEN b.refunded >= b.paid THEN 'refunded'
      WHEN b.refunded > 0 THEN 'partially_refunded'
      WHEN b.balance < 0 THEN 'partially_paid'
      ELSE 'paid' END,
    fulfillment_status = CASE
      WHEN f.remaining = 0 AND f.fulfilled = 0 THEN 'not_required'
      WHEN f.remaining = 0 THEN 'fulfilled'
      WHEN f.fulfilled = 0 THEN 'unfulfilled'
      ELSE 'partially_fulfilled' END,
    return_status = CASE
      WHEN r.open THEN 'in_progress' WHEN r.requested THEN 'requested' WHEN r.closed THEN 'returned' ELSE 'no_return' END,
    closed_at = CASE WHEN o.cancelled_at IS NULL THEN o.closed_at     -- đơn huỷ tự lưu trữ khi hai bên hết nợ nhau
                     WHEN b.balance = 0 THEN coalesce(o.closed_at, now()) END
  FROM order_balance b,
       (SELECT coalesce(sum(l.remaining_quantity), 0) AS remaining,
               coalesce(sum((SELECT sum(quantity) FROM fulfillment_line WHERE fulfillment_order_line_id = l.id)), 0) AS fulfilled
        FROM fulfillment_order_line l JOIN fulfillment_order fo ON fo.id = l.fulfillment_order_id WHERE fo.order_id = p_order_id) f,
       (SELECT coalesce(bool_or(status = 'open'), false) AS open, coalesce(bool_or(status = 'requested'), false) AS requested,
               coalesce(bool_or(status = 'closed'), false) AS closed FROM order_return WHERE order_id = p_order_id) r
  WHERE o.id = p_order_id AND b.order_id = o.id;
$$;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DO $$ BEGIN RAISE EXCEPTION 'the shop schema has no down migration: restore a backup instead'; END $$;
-- +goose StatementEnd
