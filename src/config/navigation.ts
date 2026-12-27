import { linkOptions } from '@tanstack/react-router'

import {
  ActivityIcon,
  ChannelsIcon,
  CategoriesIcon,
  CollectionsIcon,
  ColorsIcon,
  CustomersIcon,
  DashboardIcon,
  DiscountsIcon,
  DraftsIcon,
  GroupsIcon,
  InventoryIcon,
  LocationsIcon,
  OrdersIcon,
  PriceListsIcon,
  ProductsIcon,
  RolesIcon,
  ShippingIcon,
  TransfersIcon,
  UsersIcon,
} from '../components/icons'
import { allows } from '../lib/auth/session'
import type { SessionUser } from '../lib/auth/session'

/** Goes to the first page that the person may see: see `routes/index.tsx`. */
export const homeLink = linkOptions({ to: '/' })

/**
 * Sidebar entries. `linkOptions` type-checks each `to` against the route tree,
 * so a typo or a deleted route is a compile error. Add each new list page here:
 * the search box finds pages from the same lists.
 * Without `needs`, everyone on staff sees the page; with several, any one of them is enough.
 */
export const homeNavigation = linkOptions([
  {
    to: '/dashboard',
    label: 'Tổng quan',
    icon: DashboardIcon,
    // Without reports, it's only what's waiting for them.
    needs: ['reports.view', 'orders.view', 'inventory.view'],
  },
])

export const shopNavigation = linkOptions([
  { to: '/orders', label: 'Đơn hàng', icon: OrdersIcon, needs: 'orders.view' },
  { to: '/drafts', label: 'Đơn nháp', icon: DraftsIcon, needs: 'orders.view' },
  { to: '/customers', label: 'Khách hàng', icon: CustomersIcon, needs: 'customers.view' },
  { to: '/discounts', label: 'Khuyến mãi', icon: DiscountsIcon, needs: 'discounts.view' },
  { to: '/price-lists', label: 'Bảng giá', icon: PriceListsIcon, needs: 'discounts.view' },
])

export const stockNavigation = linkOptions([
  { to: '/products', label: 'Sản phẩm', icon: ProductsIcon, needs: 'products.view' },
  { to: '/collections', label: 'Bộ sưu tập', icon: CollectionsIcon, needs: 'products.view' },
  { to: '/categories', label: 'Danh mục', icon: CategoriesIcon, needs: 'products.view' },
  { to: '/colors', label: 'Bảng màu', icon: ColorsIcon, needs: 'products.view' },
  { to: '/inventory', label: 'Tồn kho', icon: InventoryIcon, needs: 'inventory.view' },
  { to: '/transfers', label: 'Chuyển kho', icon: TransfersIcon, needs: 'inventory.view' },
])

export const settingsNavigation = linkOptions([
  { to: '/channels', label: 'Kênh bán hàng', icon: ChannelsIcon },
  { to: '/customer-groups', label: 'Nhóm khách hàng', icon: GroupsIcon },
  { to: '/shipping', label: 'Vận chuyển', icon: ShippingIcon },
  { to: '/locations', label: 'Địa điểm', icon: LocationsIcon },
])

/** Only admins see these. */
export const adminNavigation = linkOptions([
  { to: '/users', label: 'Nhân viên', icon: UsersIcon },
  { to: '/roles', label: 'Vai trò', icon: RolesIcon },
  { to: '/activity', label: 'Nhật ký', icon: ActivityIcon },
])

/** The groups of the sidebar, with the pages that this person may see. */
export function navigationFor(user: SessionUser) {
  const groups = [
    { items: homeNavigation },
    { label: 'Bán hàng', items: shopNavigation },
    { label: 'Hàng hóa', items: stockNavigation },
    { label: 'Cài đặt', items: [...settingsNavigation, ...(user.admin ? adminNavigation : [])] },
  ]
  return groups
    .map(({ label, items }) => ({
      label,
      items: items.filter(
        (item) => !('needs' in item) || [item.needs].flat().some((needs) => allows(user, needs)),
      ),
    }))
    .filter(({ items }) => items.length > 0)
}
