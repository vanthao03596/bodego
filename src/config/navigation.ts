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
 * so a typo or a deleted route is a compile error. Add each new list page here.
 */
export const shopNavigation = linkOptions([
  { to: '/dashboard', label: 'Dashboard', icon: DashboardIcon },
  { to: '/orders', label: 'Orders', icon: OrdersIcon },
  { to: '/drafts', label: 'Drafts and carts', icon: DraftsIcon },
  { to: '/products', label: 'Products', icon: ProductsIcon },
  { to: '/collections', label: 'Collections', icon: CollectionsIcon },
  { to: '/categories', label: 'Categories', icon: CategoriesIcon },
  { to: '/inventory', label: 'Inventory', icon: InventoryIcon },
  { to: '/transfers', label: 'Transfers', icon: TransfersIcon },
  { to: '/customers', label: 'Customers', icon: CustomersIcon },
  { to: '/discounts', label: 'Discounts', icon: DiscountsIcon },
  { to: '/price-lists', label: 'Price lists', icon: PriceListsIcon },
])

export const settingsNavigation = linkOptions([
  { to: '/channels', label: 'Sales channels', icon: ChannelsIcon },
  { to: '/customer-groups', label: 'Customer groups', icon: GroupsIcon },
  { to: '/shipping', label: 'Shipping', icon: ShippingIcon },
  { to: '/locations', label: 'Locations', icon: LocationsIcon },
])

/** Only admins see these. */
export const adminNavigation = linkOptions([{ to: '/users', label: 'Staff', icon: UsersIcon }])
