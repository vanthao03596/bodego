-- Dữ liệu demo: dựng lại những gì đã tạo trên store Shopify demo ngày 25/12/2026.
-- Chạy trên database trống, sau ecommerce_schema.sql:
--   createdb shop_demo
--   psql -d shop_demo -v ON_ERROR_STOP=1 -f ecommerce_schema.sql -f place_order.sql -f mark_as_paid.sql -f order_operations.sql -f demo_data.sql
-- Dữ liệu dừng ở lúc #1005 đã thu tiền và #1006 còn chờ thu. Sau đó tôi đã huỷ cả hai trên store;
-- ở đây để nguyên cho bạn tự thử, xem các câu mẫu ở đầu order_operations.sql.
-- ID ghi cố định cho dễ đọc; cuối file có đặt lại sequence để INSERT tiếp bình thường.

BEGIN;

-- 1. SẢN PHẨM: áo có 2 size, và một món không có lựa chọn
INSERT INTO product (id, title, handle, status) OVERRIDING SYSTEM VALUE VALUES
  (1, 'Schema Test Tee', 'schema-test-tee', 'active'),
  (2, 'hihi',            'hihi',            'active');

INSERT INTO product_option (id, product_id, name, position) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'Size', 1);
INSERT INTO product_option_value (id, option_id, name, position) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'M', 1),
  (2, 1, 'L', 2);

INSERT INTO inventory_item (id, sku, requires_shipping) OVERRIDING SYSTEM VALUE VALUES
  (1, 'TEE-M', true),
  (2, NULL,    true),
  (3, '4',     false);

INSERT INTO product_variant (id, product_id, inventory_item_id, title, position, price, oversell) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 1, 'M',             1, 150000, false),
  (2, 1, 2, 'L',             2, 150000, false),
  (3, 2, 3, 'Default Title', 1, 5,      true);

INSERT INTO variant_option_value (product_id, variant_id, option_id, option_value_id) VALUES
  (1, 1, 1, 1),
  (1, 2, 1, 2);

-- Bộ sưu tập: giá trên 100.000đ, cộng thêm hihi chọn tay. Kết quả do rebuild_collection() tính ra
INSERT INTO collection (id, title, handle) OVERRIDING SYSTEM VALUE VALUES (1, 'Schema Test Collection', 'schema-test-collection');
INSERT INTO collection_condition (collection_id, field, relation, value) VALUES (1, 'price', 'gt', '100000');
INSERT INTO collection_pick (collection_id, product_id, mode) VALUES (1, 2, 'include');
SELECT rebuild_collection(1) AS products_in_collection;

-- Nhóm khách. Nhóm 2 là VÍ DỤ THÊM: store Shopify chưa gắn được bảng giá cho ai nên không có dữ liệu thật
INSERT INTO customer_group (id, name, min_orders) OVERRIDING SYSTEM VALUE VALUES
  (1, 'Đã mua ít nhất một lần', 1),
  (2, 'Khách sỉ (ví dụ thêm)',  NULL);

-- 2. KÊNH BÁN VÀ GIÁ
INSERT INTO channel (id, name) OVERRIDING SYSTEM VALUE VALUES
  (1, 'Online Store'), (2, 'Point of Sale'), (3, 'Headless');
INSERT INTO product_publication (channel_id, product_id, publish_at) VALUES
  (1, 1, '2026-12-25 13:49:10+00'),
  (2, 1, '2026-12-25 13:49:10+00'),
  (3, 1, '2026-12-25 13:49:10+00');

-- Giảm chung 5%, riêng áo ghi đè 120.000đ và 100.000đ khi mua từ 10 cái
INSERT INTO price_list (id, name, currency, adjustment_bps) OVERRIDING SYSTEM VALUE VALUES
  (1, 'Schema Test Catalog', 'VND', -500);
INSERT INTO price_list_price (price_list_id, variant_id, min_qty, price) VALUES
  (1, 1, 1, 120000), (1, 1, 10, 100000),
  (1, 2, 1, 120000), (1, 2, 10, 100000);
INSERT INTO price_list_assignment (price_list_id, customer_group_id) VALUES (1, 2);

-- 3. KHUYẾN MÃI
INSERT INTO discount (id, title, method, kind, class, value_type, value, min_subtotal,
                      buys_quantity, gets_quantity, gets_all, usage_limit, once_per_customer,
                      combines_product, combines_order, combines_shipping, starts_at, used_count)
OVERRIDING SYSTEM VALUE VALUES
  (1, 'BUY2GET1',       'code',      'buy_x_get_y',      'product', 'percentage', 10000, NULL,
   2, 1, false, 100, true,   false, true,  true, '2026-12-25 13:51:03+00', 1),
  (2, 'Auto 10% order', 'automatic', 'amount_off_order', 'order',   'percentage', 1000,  200000,
   NULL, NULL, true, NULL, false,  true,  false, true, '2026-12-25 13:52:30+00', 0);
INSERT INTO discount (id, title, method, kind, class, value_type, value, max_shipping_price, gets_all, starts_at)
OVERRIDING SYSTEM VALUE VALUES
  (3, 'VIP15',    'code', 'amount_off_products', 'product',  'fixed',      15000, NULL,  false, '2026-12-25 15:12:27+00'),
  (4, 'FREESHIP', 'code', 'free_shipping',       'shipping', 'percentage', 10000, 50000, true,  '2026-12-25 15:17:03+00');
INSERT INTO discount_code (id, discount_id, code) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'BUY2GET1'), (2, 3, 'VIP15'), (3, 4, 'FREESHIP');
INSERT INTO discount_target (id, discount_id, role, product_id, variant_id, collection_id) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'buys', NULL, 1,    NULL),   -- mua 2 áo size M
  (2, 1, 'gets', 2,    NULL, NULL),   -- tặng 1 hihi
  (3, 3, 'gets', NULL, NULL, 1);      -- VIP15 trừ một lần 15.000đ cho hàng trong bộ sưu tập
INSERT INTO discount_customer_group (discount_id, group_id) VALUES (3, 1);

-- PHÍ VẬN CHUYỂN: đúng các mức đang cài trên store
INSERT INTO shipping_zone (id, name) OVERRIDING SYSTEM VALUE VALUES (1, 'Domestic'), (2, 'Rest of World');
INSERT INTO shipping_zone_region (country, zone_id) VALUES ('VN', 1), ('*', 2);
INSERT INTO shipping_method (id, zone_id, name, rate_basis, free_from, min_days, max_days) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'Standard',     'flat',   NULL,   NULL, NULL),
  (2, 1, 'Giao nhanh',   'flat',   500000, 1,    2),
  (3, 1, 'Theo can nang','weight', NULL,   3,    5),
  (4, 2, 'Standard',     'flat',   NULL,   NULL, NULL);
INSERT INTO shipping_rate (method_id, from_value, price) VALUES
  (1, 0, 0),
  (2, 0, 30000),
  (3, 0, 20000), (3, 1001, 40000),    -- đến hết 1 kg: 20.000đ; từ 1.001 g: 40.000đ
  (4, 0, 460000);

-- 4. ĐƠN #1004: 2 áo M + 1 hihi, áp cả hai khuyến mãi, VAT 10%
INSERT INTO orders (id, number, currency, subtotal, discount_total, tax_total,
                    financial_status, fulfillment_status, return_status, created_at) OVERRIDING SYSTEM VALUE VALUES
  (1, '#1004', 'VND', 300005, 30005, 27000, 'partially_refunded', 'partially_fulfilled', 'returned', '2026-12-25 13:54:43+00');
INSERT INTO order_line (id, order_id, product_id, variant_id, inventory_item_id, title, variant_title, sku,
                        unit_price, quantity, requires_shipping) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 1, 1, 1, 'Schema Test Tee', 'M',  'TEE-M', 150000, 2, true),
  (2, 1, 2, 3, 3, 'hihi',            NULL, '4',     5,      1, false);
INSERT INTO discount_application (order_id, index, discount_id, code, title, value_type, value, allocation) VALUES
  (1, 0, 2, NULL,       'Auto 10% order', 'percentage', 1000,  'across'),
  (1, 1, 1, 'BUY2GET1', 'BUY2GET1',       'percentage', 10000, 'each');
INSERT INTO discount_allocation (order_id, order_line_id, index, amount) VALUES
  (1, 1, 0, 30000), (1, 2, 0, 0),
  (1, 1, 1, 0),     (1, 2, 1, 5);
INSERT INTO tax_line (id, order_line_id, title, rate_bps, amount) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'VAT', 1000, 27000);
INSERT INTO discount_redemption (discount_id, order_id) VALUES (1, 1), (2, 1);
INSERT INTO payment_transaction (id, order_id, kind, status, gateway, amount, idempotency_key, created_at)
OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'sale', 'success', 'manual', 297000, '10000000-0000-0000-0000-000000000001', '2026-12-25 13:54:43+00');

-- 5. TỒN KHO: số dư hiện tại, và sổ cái dẫn tới số dư đó
INSERT INTO location (id, name, priority) OVERRIDING SYSTEM VALUE VALUES (1, 'TPHCM', 2), (2, 'VIETNAM', 1);
INSERT INTO stock_level (location_id, inventory_item_id, available, committed) VALUES
  (1, 1, 11, 0),
  (2, 1, 3,  4),
  (1, 2, 0,  0),
  (2, 2, 0,  0),
  (2, 3, 9,  1);

INSERT INTO stock_movement (idempotency_key, location_id, inventory_item_id, state, delta, quantity_after,
                            reason, reference_type, reference_id, created_at) VALUES
  -- số dư mang sang của hihi: hàng có từ trước, Shopify không hiện dòng gốc (lịch sử chỉ giữ 180 ngày).
  -- Cần dòng này để cộng sổ ra đúng số dư; ngày giờ là quy ước.
  ('00000000-0000-0000-0000-000000000005', 2, 3, 'available', 10, 10, 'opening_balance', NULL, NULL, '2026-12-25 00:00:00+00'),
  -- tồn ban đầu khi tạo áo
  ('00000000-0000-0000-0000-000000000001', 1, 1, 'available', 10, 10, 'initial', NULL, NULL, '2026-12-25 13:49:10+00'),
  ('00000000-0000-0000-0000-000000000001', 2, 1, 'available',  5,  5, 'initial', NULL, NULL, '2026-12-25 13:49:10+00'),
  -- sửa tay 5 -> 8
  ('00000000-0000-0000-0000-000000000002', 2, 1, 'available',  3,  8, 'manual_adjustment', NULL, NULL, '2026-12-25 13:49:55+00'),
  -- đặt đơn #1004: available chuyển sang committed
  ('00000000-0000-0000-0000-000000000003', 2, 1, 'available', -2,  6, 'order_created', 'order', 1, '2026-12-25 13:54:43+00'),
  ('00000000-0000-0000-0000-000000000003', 2, 1, 'committed',  2,  2, 'order_created', 'order', 1, '2026-12-25 13:54:43+00'),
  ('00000000-0000-0000-0000-000000000003', 2, 3, 'available', -1,  9, 'order_created', 'order', 1, '2026-12-25 13:54:43+00'),
  ('00000000-0000-0000-0000-000000000003', 2, 3, 'committed',  1,  1, 'order_created', 'order', 1, '2026-12-25 13:54:43+00'),
  -- giao 1 áo: trừ committed, on_hand tự giảm theo
  ('00000000-0000-0000-0000-000000000004', 2, 1, 'committed', -1,  1, 'order_fulfilled', 'order', 1, '2026-12-25 13:55:10+00'),
  -- khách đặt đơn #1005 trên web
  ('c0000000-0000-4000-8000-000000001005', 2, 1, 'available', -2,  4, 'order_created', 'order', 2, '2026-12-25 14:35:56+00'),
  ('c0000000-0000-4000-8000-000000001005', 2, 1, 'committed',  2,  3, 'order_created', 'order', 2, '2026-12-25 14:35:56+00'),
  -- nhận lại 1 áo của #1004: giao từ VIETNAM nhưng nhập vào TPHCM
  ('00000000-0000-0000-0000-000000000006', 1, 1, 'available',  1, 11, 'restock', 'order_return', 1, '2026-12-25 15:19:01+00'),
  -- đơn #1006
  ('c0000000-0000-4000-8000-000000001006', 2, 1, 'available', -1,  3, 'order_created', 'order', 3, '2026-12-25 15:26:00+00'),
  ('c0000000-0000-4000-8000-000000001006', 2, 1, 'committed',  1,  4, 'order_created', 'order', 3, '2026-12-25 15:26:00+00');

-- 6. GIAO HÀNG: áo cần vận chuyển, hihi thì không, nên tách hai việc cần giao; mới giao 1/2 áo
INSERT INTO fulfillment_order (id, order_id, location_id, delivery_method, status) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 2, 'shipping', 'in_progress'),
  (2, 1, 2, 'none',     'open');
INSERT INTO fulfillment_order_line (id, fulfillment_order_id, order_line_id, quantity, remaining_quantity) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 1, 2, 1),
  (2, 2, 2, 1, 1);
INSERT INTO fulfillment (id, order_id, name, idempotency_key, created_at) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, '#1004-F1', '00000000-0000-0000-0000-000000000004', '2026-12-25 13:55:10+00');
INSERT INTO fulfillment_line (fulfillment_id, fulfillment_order_line_id, quantity) VALUES (1, 1, 1);

-- Trả 1 áo vì chật: đơn giảm còn 148.500đ, hàng về kho TPHCM, shop nợ khách 148.500đ
INSERT INTO order_return (id, order_id, name, status, idempotency_key, created_at, closed_at) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, '#1004-R1', 'closed', '10000000-0000-0000-0000-000000000002', '2026-12-25 15:18:27+00', '2026-12-25 15:19:01+00');
INSERT INTO return_line (id, return_id, fulfillment_id, fulfillment_order_line_id, quantity, reason) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 1, 1, 1, 'too_small');
-- Sau đó trả khách 100.000đ và coi như xong: 48.500đ chênh lệch ghi vào adjustment (Shopify gọi là refund_discrepancy)
INSERT INTO refund (id, order_id, kind, return_id, adjustment, idempotency_key, created_at) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 'return',  1,    0,      '00000000-0000-0000-0000-000000000006', '2026-12-25 15:19:00+00'),
  (2, 1, 'payment', NULL, -48500, '10000000-0000-0000-0000-000000000003', '2026-12-25 16:15:09+00');
INSERT INTO refund_line (id, refund_id, order_line_id, return_line_id, quantity, restock_type, location_id, subtotal, discount, tax) OVERRIDING SYSTEM VALUE VALUES
  (1, 1, 1, 1, 1, 'return', 1, 150000, 15000, 13500);
INSERT INTO payment_transaction (id, order_id, parent_id, refund_id, kind, status, gateway, amount, idempotency_key, created_at) OVERRIDING SYSTEM VALUE VALUES
  (5, 1, 1, 2, 'refund', 'success', 'manual', 100000, '10000000-0000-0000-0000-000000000003', '2026-12-25 16:15:09+00');

INSERT INTO order_event (order_id, type, payload, created_at) VALUES
  (1, 'order_placed',           '{"from_draft": "#D5"}',   '2026-12-25 13:54:43+00'),
  (1, 'order_sale_success',     '{"amount": 297000}',      '2026-12-25 13:54:43+00'),
  (1, 'order_confirmed',        '{}',                      '2026-12-25 13:54:43+00'),
  (1, 'order_return_created',   '{"return": "#1004-R1"}',  '2026-12-25 15:18:27+00'),
  (1, 'order_return_processed', '{"return": "#1004-R1"}',  '2026-12-25 15:19:00+00'),
  (1, 'order_return_closed',    '{"return": "#1004-R1"}',  '2026-12-25 15:19:01+00'),
  (1, 'order_refund_success',   '{"amount": 100000, "owed_before": 148500}', '2026-12-25 16:15:09+00');

-- 7. KHÁCH HÀNG: một khách tạo tay trong admin, một khách sinh ra khi đặt hàng trên web
INSERT INTO customer (id, email, first_name, last_name, created_at) OVERRIDING SYSTEM VALUE VALUES
  (1, NULL,                      'Schema', 'Test', '2026-12-25 13:59:37+00'),
  (2, 'schema.test@example.com', 'Khach',  'Thu',  '2026-12-25 14:35:56+00');
INSERT INTO customer_group_member (group_id, customer_id) VALUES (2, 1);   -- ví dụ thêm
INSERT INTO customer_address (id, customer_id, is_default, address) OVERRIDING SYSTEM VALUE VALUES
  (1, 2, true, '{"first_name": "Khach", "last_name": "Thu", "address1": "1 Duong Thu Nghiem", "city": "Ho Chi Minh", "country": "VN"}');

-- 8. GIỎ ĐÃ THÀNH ĐƠN #1005: 2 áo M, giảm 10%, trả tiền khi nhận hàng
INSERT INTO cart (id, customer_id, channel_id, currency, status, email, shipping_address, shipping_method_id, payment_method, created_at, updated_at)
SELECT 'c0000000-0000-4000-8000-000000001005', 2, 1, 'VND', 'completed', 'schema.test@example.com', address, 1, 'cod',
       '2026-12-25 14:30:00+00', '2026-12-25 14:35:56+00' FROM customer_address WHERE id = 1;
INSERT INTO cart_line (id, cart_id, variant_id, quantity) OVERRIDING SYSTEM VALUE VALUES
  (1, 'c0000000-0000-4000-8000-000000001005', 1, 2);

INSERT INTO orders (id, number, customer_id, cart_id, channel_id, email, currency, subtotal, discount_total, tax_total, financial_status,
                    shipping_address, billing_address, created_at) OVERRIDING SYSTEM VALUE
SELECT 2, '#1005', customer_id, id, channel_id, email, currency, 300000, 30000, 27000, 'paid',
       shipping_address, shipping_address, updated_at FROM cart WHERE id = 'c0000000-0000-4000-8000-000000001005';
INSERT INTO order_shipping_line (id, order_id, shipping_method_id, title, price) OVERRIDING SYSTEM VALUE VALUES (1, 2, 1, 'Standard', 0);
INSERT INTO order_line (id, order_id, product_id, variant_id, inventory_item_id, title, variant_title, sku, unit_price, quantity, requires_shipping) OVERRIDING SYSTEM VALUE VALUES
  (3, 2, 1, 1, 1, 'Schema Test Tee', 'M', 'TEE-M', 150000, 2, true);
INSERT INTO discount_application (order_id, index, discount_id, code, title, value_type, value, allocation) VALUES
  (2, 0, 2, NULL, 'Auto 10% order', 'percentage', 1000, 'across');
INSERT INTO discount_allocation (order_id, order_line_id, index, amount) VALUES (2, 3, 0, 30000);
INSERT INTO tax_line (id, order_line_id, title, rate_bps, amount) OVERRIDING SYSTEM VALUE VALUES (2, 3, 'VAT', 1000, 27000);
INSERT INTO discount_redemption (discount_id, order_id, customer_key) VALUES (2, 2, 'schema.test@example.com');
INSERT INTO payment_transaction (id, order_id, kind, status, gateway, amount, idempotency_key, created_at) OVERRIDING SYSTEM VALUE VALUES
  (2, 2, 'sale', 'pending', 'cod', 297000, 'c0000000-0000-4000-8000-000000001005', '2026-12-25 14:35:57+00');
-- "Mark as paid": giao dịch chờ giữ nguyên, thêm một giao dịch success trỏ về nó
INSERT INTO payment_transaction (id, order_id, parent_id, kind, status, gateway, amount, idempotency_key, created_at) OVERRIDING SYSTEM VALUE VALUES
  (3, 2, 2, 'sale', 'success', 'cod', 297000, 'a0000000-0000-4000-8000-000000001005', '2026-12-25 16:05:15+00');
INSERT INTO fulfillment_order (id, order_id, location_id, delivery_method) OVERRIDING SYSTEM VALUE VALUES (3, 2, 2, 'shipping');
INSERT INTO fulfillment_order_line (id, fulfillment_order_id, order_line_id, quantity, remaining_quantity) OVERRIDING SYSTEM VALUE VALUES (3, 3, 3, 2, 2);
INSERT INTO order_event (order_id, type, payload, created_at) VALUES
  (2, 'order_placed',       '{"cart_id": "c0000000-0000-4000-8000-000000001005"}', '2026-12-25 14:35:56+00'),
  (2, 'order_sale_pending', '{"amount": 297000, "gateway": "cod"}',                '2026-12-25 14:35:57+00'),
  (2, 'order_sale_success', '{"amount": 297000, "gateway": "cod", "manual": true}', '2026-12-25 16:05:15+00');

-- 9. ĐƠN #1006: 1 áo M, "Giao nhanh" 30.000đ, mã FREESHIP trừ đúng vào dòng phí ship
INSERT INTO cart (id, customer_id, channel_id, currency, status, email, shipping_address, shipping_method_id, payment_method, created_at, updated_at)
SELECT 'c0000000-0000-4000-8000-000000001006', 2, 1, 'VND', 'completed', 'schema.test@example.com', address, 2, 'cod',
       '2026-12-25 15:24:00+00', '2026-12-25 15:26:00+00' FROM customer_address WHERE id = 1;
INSERT INTO cart_line (id, cart_id, variant_id, quantity) OVERRIDING SYSTEM VALUE VALUES
  (4, 'c0000000-0000-4000-8000-000000001006', 1, 1);
INSERT INTO cart_discount_code (cart_id, discount_code_id) VALUES ('c0000000-0000-4000-8000-000000001006', 3);

INSERT INTO orders (id, number, customer_id, cart_id, channel_id, email, currency, subtotal, discount_total, shipping_total, tax_total,
                    shipping_address, billing_address, created_at) OVERRIDING SYSTEM VALUE
SELECT 3, '#1006', customer_id, id, channel_id, email, currency, 150000, 30000, 30000, 15000,
       shipping_address, shipping_address, updated_at FROM cart WHERE id = 'c0000000-0000-4000-8000-000000001006';
INSERT INTO order_line (id, order_id, product_id, variant_id, inventory_item_id, title, variant_title, sku, unit_price, quantity, requires_shipping) OVERRIDING SYSTEM VALUE VALUES
  (4, 3, 1, 1, 1, 'Schema Test Tee', 'M', 'TEE-M', 150000, 1, true);
INSERT INTO order_shipping_line (id, order_id, shipping_method_id, title, price) OVERRIDING SYSTEM VALUE VALUES (2, 3, 2, 'Giao nhanh', 30000);
INSERT INTO discount_application (order_id, index, discount_id, code, title, value_type, value, allocation, target) VALUES
  (3, 0, 4, 'FREESHIP', 'FREESHIP', 'percentage', 10000, 'each', 'shipping_line');
INSERT INTO discount_allocation (order_id, shipping_line_id, index, amount) VALUES (3, 2, 0, 30000);
INSERT INTO tax_line (id, order_line_id, title, rate_bps, amount) OVERRIDING SYSTEM VALUE VALUES (3, 4, 'VAT', 1000, 15000);
INSERT INTO discount_redemption (discount_id, order_id, customer_key) VALUES (4, 3, 'schema.test@example.com');
INSERT INTO payment_transaction (id, order_id, kind, status, gateway, amount, idempotency_key, created_at) OVERRIDING SYSTEM VALUE VALUES
  (4, 3, 'sale', 'pending', 'cod', 165000, 'c0000000-0000-4000-8000-000000001006', '2026-12-25 15:26:00+00');
INSERT INTO fulfillment_order (id, order_id, location_id, delivery_method) OVERRIDING SYSTEM VALUE VALUES (4, 3, 2, 'shipping');
INSERT INTO fulfillment_order_line (id, fulfillment_order_id, order_line_id, quantity, remaining_quantity) OVERRIDING SYSTEM VALUE VALUES (4, 4, 4, 1, 1);
INSERT INTO order_event (order_id, type, payload, created_at) VALUES
  (3, 'order_placed', '{"cart_id": "c0000000-0000-4000-8000-000000001006"}', '2026-12-25 15:26:00+00');

-- 10. GIỎ ĐANG MỞ để bạn thử place_order: cùng áo M nhưng khác ghi chú nên thành hai dòng
INSERT INTO cart (id, channel_id, currency, email, shipping_address, shipping_method_id, payment_method) VALUES
  ('c0000000-0000-4000-8000-000000000001', 1, 'VND', 'khach.moi@example.com',
   '{"first_name": "Khach", "last_name": "Moi", "address1": "2 Duong Thu Nghiem", "city": "Ho Chi Minh", "country": "VN"}', 1, 'cod');
INSERT INTO cart_line (id, cart_id, variant_id, quantity, properties) OVERRIDING SYSTEM VALUE VALUES
  (2, 'c0000000-0000-4000-8000-000000000001', 1, 2, '{"Notes": "goi qua"}'),
  (3, 'c0000000-0000-4000-8000-000000000001', 1, 1, '{}');

-- Đặt lại sequence cho các bảng đã ghi ID cố định
SELECT count(setval(pg_get_serial_sequence(t, 'id'), m)) AS sequences_reset
FROM (VALUES
  ('product', 2), ('product_option', 1), ('product_option_value', 2), ('inventory_item', 3),
  ('product_variant', 3), ('collection', 1), ('customer_group', 2), ('channel', 3), ('price_list', 1),
  ('discount', 4), ('discount_code', 3), ('discount_target', 3), ('shipping_zone', 2), ('shipping_method', 4),
  ('orders', 3), ('order_line', 4), ('order_shipping_line', 2), ('tax_line', 3), ('payment_transaction', 5),
  ('location', 2), ('fulfillment_order', 4), ('fulfillment_order_line', 4), ('fulfillment', 1),
  ('order_return', 1), ('return_line', 1), ('refund', 2), ('refund_line', 1),
  ('customer', 2), ('customer_address', 1), ('cart_line', 4)
) AS s(t, m);
SELECT setval('order_number_seq', 1006) AS last_order_number;

COMMIT;

-- Tính lại trạng thái cả ba đơn rồi so với trạng thái đã ghi ở trên
CREATE FUNCTION pg_temp.status_check() RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE before text;
BEGIN
  SELECT string_agg(concat_ws(' ', financial_status, fulfillment_status, return_status), ',' ORDER BY id) INTO before FROM orders;
  PERFORM refresh_order_status(id) FROM orders;
  RETURN before = (SELECT string_agg(concat_ws(' ', financial_status, fulfillment_status, return_status), ',' ORDER BY id) FROM orders);
END $$;

-- KIỂM TRA: cả mười dòng phải ra true. Con số so sánh là số Shopify hiển thị
SELECT 'tổng đơn: #1004 và #1005 297.000đ, #1006 165.000đ' AS kiem_tra,
       array_agg(total ORDER BY id) = '{297000,297000,165000}' AS dung FROM orders WHERE id <= 3
UNION ALL
SELECT 'giảm giá theo dòng = giảm giá của đơn',
       bool_and(o.discount_total = (SELECT sum(amount) FROM discount_allocation a WHERE a.order_id = o.id)) FROM orders o
UNION ALL
SELECT 'đã thu #1004 và #1005 đủ 297.000đ, #1006 còn chờ COD 165.000đ',
       array_agg(paid ORDER BY order_id) = '{297000,297000,0}' AND min(balance) = -165000 FROM order_balance
UNION ALL
SELECT 'cộng sổ cái = số dư kho', bool_and(l.available = m.available AND l.committed = m.committed)
FROM stock_level l
CROSS JOIN LATERAL (
  SELECT coalesce(sum(delta) FILTER (WHERE state = 'available'), 0) AS available,
         coalesce(sum(delta) FILTER (WHERE state = 'committed'), 0) AS committed
  FROM stock_movement
  WHERE location_id = l.location_id AND inventory_item_id = l.inventory_item_id
) m
UNION ALL
SELECT 'trả 1 áo giảm 148.500đ; đã trả khách 100.000đ, #1004 hết nợ', refunded = 100000 AND balance = 0 AND
       (SELECT sum(subtotal - discount + tax) FROM refund_line WHERE refund_id = 1) = 148500 FROM order_balance WHERE order_id = 1
UNION ALL
SELECT 'trạng thái ghi trong đơn = trạng thái tính lại từ dữ liệu gốc', pg_temp.status_check()
UNION ALL
SELECT 'áo đã giao 1, đã trả 1, còn trả được 0', returnable = 0 FROM returnable_line WHERE order_line_id = 1
UNION ALL
SELECT 'bộ sưu tập có áo và hihi', array_agg(product_id ORDER BY product_id) = '{1,2}' FROM collection_product WHERE collection_id = 1
UNION ALL
SELECT 'giỏ đang mở thấy 3 cách giao: 0đ, 20.000đ, 30.000đ', array_agg(price ORDER BY price) = '{0,20000,30000}'
FROM shipping_options('c0000000-0000-4000-8000-000000000001', 405000)
UNION ALL
SELECT 'giá áo M: khách lẻ 150.000đ, khách sỉ 120.000đ, sỉ mua 10 cái 100.000đ',
       (variant_price(1, 1, 'VND', 1, NULL), variant_price(1, 1, 'VND', 1, 1), variant_price(1, 10, 'VND', 1, 1)) = (150000::bigint, 120000::bigint, 100000::bigint);
