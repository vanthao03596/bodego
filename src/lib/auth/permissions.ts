/*
 * What a role can let people do. The API has the same list, in
 * api/internal/auth/permission.go, and is what enforces it. A permission that only
 * one of the two knows does nothing here, or is refused there.
 */

export const permissionGroups = [
  {
    label: 'Đơn hàng',
    permissions: {
      'orders.view': 'Xem đơn hàng',
      'orders.edit': 'Tạo và sửa đơn',
      'orders.pay': 'Ghi nhận thu tiền',
      'orders.ship': 'Giao hàng',
      'orders.return': 'Nhận đổi trả',
      'orders.cancel': 'Hủy đơn, bớt hàng',
      'orders.refund': 'Hoàn tiền',
    },
  },
  {
    label: 'Khách hàng',
    permissions: {
      'customers.view': 'Xem khách hàng',
      'customers.edit': 'Thêm và sửa khách hàng',
      'customers.delete': 'Xóa khách hàng',
    },
  },
  {
    label: 'Sản phẩm',
    permissions: {
      'products.view': 'Xem sản phẩm và bộ sưu tập',
      'products.edit': 'Thêm và sửa sản phẩm, bộ sưu tập, danh mục',
      'products.delete': 'Xóa sản phẩm, bộ sưu tập, danh mục',
    },
  },
  {
    label: 'Kho',
    permissions: {
      'inventory.view': 'Xem tồn kho',
      'inventory.adjust': 'Kiểm kho và chỉnh tồn',
      'inventory.transfer': 'Chuyển kho',
    },
  },
  {
    label: 'Khuyến mãi và bảng giá',
    permissions: {
      'discounts.view': 'Xem khuyến mãi và bảng giá',
      'discounts.edit': 'Thêm, sửa và xóa khuyến mãi, bảng giá',
    },
  },
  {
    label: 'Báo cáo',
    permissions: { 'reports.view': 'Xem doanh thu và trang tổng quan' },
  },
  {
    label: 'Cài đặt',
    permissions: {
      'settings.edit': 'Sửa kênh bán hàng, vận chuyển, địa điểm, nhóm khách hàng',
    },
  },
] as const

type KeysOf<T> = T extends unknown ? keyof T : never
export type Permission = KeysOf<(typeof permissionGroups)[number]['permissions']>
