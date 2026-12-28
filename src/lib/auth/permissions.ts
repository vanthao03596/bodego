import { t } from '../text'

/*
 * What a role can let people do. The API has the same list, in
 * api/internal/auth/permission.go, and is what enforces it. A permission that only
 * one of the two knows does nothing here, or is refused there.
 */

export const permissionGroups = [
  {
    label: t('Đơn hàng'),
    permissions: {
      'orders.view': t('Xem đơn hàng'),
      'orders.edit': t('Tạo và sửa đơn'),
      'orders.pay': t('Ghi nhận thu tiền'),
      'orders.ship': t('Giao hàng // a permission'),
      'orders.return': t('Nhận đổi trả'),
      'orders.cancel': t('Hủy đơn, bớt hàng'),
      'orders.refund': t('Hoàn tiền'),
    },
  },
  {
    label: t('Khách hàng'),
    permissions: {
      'customers.view': t('Xem khách hàng'),
      'customers.edit': t('Thêm và sửa khách hàng'),
      'customers.delete': t('Xóa khách hàng'),
    },
  },
  {
    label: t('Sản phẩm'),
    permissions: {
      'products.view': t('Xem sản phẩm và bộ sưu tập'),
      'products.edit': t('Thêm và sửa sản phẩm, bộ sưu tập, danh mục, bảng màu'),
      'products.delete': t('Xóa sản phẩm, biến thể còn hàng, bộ sưu tập, danh mục, màu'),
    },
  },
  {
    label: t('Kho'),
    permissions: {
      'inventory.view': t('Xem tồn kho'),
      'inventory.adjust': t('Kiểm kho và chỉnh tồn'),
      'inventory.transfer': t('Chuyển kho và nhận hàng về kho'),
      'purchases.view': t('Xem đơn nhập, giá nhập và nhà cung cấp'),
      'purchases.edit': t('Tạo và sửa đơn nhập, nhà cung cấp'),
    },
  },
  {
    label: t('Khuyến mãi và bảng giá'),
    permissions: {
      'discounts.view': t('Xem khuyến mãi và bảng giá'),
      'discounts.edit': t('Thêm, sửa và xóa khuyến mãi, bảng giá'),
    },
  },
  {
    label: t('Báo cáo'),
    permissions: { 'reports.view': t('Xem báo cáo và số liệu bán hàng trên trang tổng quan') },
  },
  {
    label: t('Dữ liệu nhạy cảm'),
    permissions: {
      'costs.view': t('Xem giá vốn và lãi của đơn, sửa giá vốn nếu sửa được sản phẩm'),
      'contacts.view': t('Xem đầy đủ SĐT, email, địa chỉ khách và ghi chú đơn'),
      export: t('Xuất danh sách ra file'),
    },
  },
  {
    label: t('Cài đặt'),
    permissions: {
      'settings.edit': t('Sửa kênh bán hàng, vận chuyển, địa điểm, thuế, nhóm khách hàng'),
      'payments.edit': t('Sửa cách khách trả tiền và tài khoản nhận tiền'),
    },
  },
] as const

type KeysOf<T> = T extends unknown ? keyof T : never
export type Permission = KeysOf<(typeof permissionGroups)[number]['permissions']>

/** What a permission is useless without. The API adds these by itself. */
const needs: Partial<Record<Permission, ReadonlyArray<Permission>>> = {
  'orders.edit': ['orders.view', 'customers.view', 'products.view', 'contacts.view'],
  'orders.pay': ['orders.view'],
  'orders.ship': ['orders.view'],
  'orders.return': ['orders.view'],
  'orders.cancel': ['orders.view'],
  'orders.refund': ['orders.view'],
  'customers.edit': ['customers.view', 'contacts.view'],
  'customers.delete': ['customers.view'],
  'costs.view': ['products.view'],
  'products.edit': ['products.view'],
  'products.delete': ['products.view'],
  'inventory.view': ['products.view'],
  'inventory.adjust': ['inventory.view', 'products.view'],
  'inventory.transfer': ['inventory.view', 'products.view'],
  'purchases.view': ['costs.view', 'inventory.view', 'products.view'],
  'purchases.edit': ['purchases.view', 'costs.view', 'inventory.view', 'products.view'],
  'discounts.view': ['products.view'],
  'discounts.edit': ['discounts.view', 'products.view'],
}

/** Ticking one ticks what it needs; clearing one clears what is useless without it. */
export function togglePermission(
  chosen: ReadonlyArray<string>,
  permission: Permission,
  on: boolean,
): Array<string> {
  if (on) return [...new Set([...chosen, permission, ...(needs[permission] ?? [])])]
  return chosen.filter(
    (other) => other !== permission && !needs[other as Permission]?.includes(permission),
  )
}
