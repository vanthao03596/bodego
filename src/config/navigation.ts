import { linkOptions } from '@tanstack/react-router'

import {
  ChannelsIcon,
  CategoriesIcon,
  CollectionsIcon,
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
  ShippingIcon,
  TransfersIcon,
  UsersIcon,
} from '../components/icons'

/** Where the app sends people by default: after sign-in, from `/`, and from 404 pages. */
export const homeLink = linkOptions({ to: '/dashboard' })

/**
 * Sidebar entries. `linkOptions` type-checks each `to` against the route tree,
 * so a typo or a deleted route is a compile error. Add each new list page here:
 * the search box finds pages from the same lists.
 */
export const homeNavigation = linkOptions([
  { to: '/dashboard', label: 'Tổng quan', icon: DashboardIcon },
])

export const shopNavigation = linkOptions([
  { to: '/orders', label: 'Đơn hàng', icon: OrdersIcon },
  { to: '/drafts', label: 'Đơn nháp', icon: DraftsIcon },
  { to: '/customers', label: 'Khách hàng', icon: CustomersIcon },
  { to: '/discounts', label: 'Khuyến mãi', icon: DiscountsIcon },
  { to: '/price-lists', label: 'Bảng giá', icon: PriceListsIcon },
])

export const stockNavigation = linkOptions([
  { to: '/products', label: 'Sản phẩm', icon: ProductsIcon },
  { to: '/collections', label: 'Bộ sưu tập', icon: CollectionsIcon },
  { to: '/categories', label: 'Danh mục', icon: CategoriesIcon },
  { to: '/inventory', label: 'Tồn kho', icon: InventoryIcon },
  { to: '/transfers', label: 'Chuyển kho', icon: TransfersIcon },
])

export const settingsNavigation = linkOptions([
  { to: '/channels', label: 'Kênh bán hàng', icon: ChannelsIcon },
  { to: '/customer-groups', label: 'Nhóm khách hàng', icon: GroupsIcon },
  { to: '/shipping', label: 'Vận chuyển', icon: ShippingIcon },
  { to: '/locations', label: 'Địa điểm', icon: LocationsIcon },
])

/** Only admins see these. */
export const adminNavigation = linkOptions([{ to: '/users', label: 'Nhân viên', icon: UsersIcon }])
