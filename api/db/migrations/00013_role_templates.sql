-- +goose Up
-- Roles to start from. They can be changed or deleted like any other.
INSERT INTO staff_role (name, description, permissions) VALUES
  ('Bán hàng', 'Nhận đơn, thu tiền, giao hàng và chăm sóc khách. Không hoàn tiền, không hủy đơn.', '{orders.view,orders.edit,orders.pay,orders.ship,orders.return,customers.view,customers.edit,products.view,inventory.view,discounts.view}'),
  ('Kho', 'Giao hàng, nhận hàng trả, kiểm kho và chuyển kho.', '{orders.view,orders.ship,orders.return,products.view,inventory.view,inventory.adjust,inventory.transfer}'),
  ('Kế toán', 'Đối soát tiền: thu, hoàn tiền và xem doanh thu.', '{orders.view,orders.pay,orders.refund,customers.view,products.view,inventory.view,discounts.view,reports.view}')
ON CONFLICT DO NOTHING;

-- +goose Down
-- Only those that nobody has.
DELETE FROM staff_role r WHERE name IN ('Bán hàng', 'Kho', 'Kế toán') AND NOT EXISTS (SELECT 1 FROM users u WHERE u.role_id = r.id);
