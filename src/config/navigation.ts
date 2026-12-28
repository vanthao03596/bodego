import { taxName } from '../lib/format'
import { linkOptions } from '@tanstack/react-router'

import {
  ActivityIcon,
  ChannelsIcon,
  GlobeIcon,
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
  PaymentsIcon,
  PriceListsIcon,
  ProductsIcon,
  PurchaseOrdersIcon,
  ReportsIcon,
  ReturnsIcon,
  RolesIcon,
  ShippingIcon,
  SpecsIcon,
  SuppliersIcon,
  TaxesIcon,
  TransfersIcon,
  UsersIcon,
} from '../components/icons'
import { allows } from '../lib/auth/session'
import type { SessionUser } from '../lib/auth/session'

/** Goes to the first page that the person may see: see `routes/index.tsx`. */
export const homeLink = linkOptions({ to: '/' })

/**
 * Sidebar entries, one list for each group. The first page of a group stands for it in the
 * sidebar, and the others show under it while one of them is open. The home page and the search
 * box use the same lists, so add each new list page here. `linkOptions` type-checks each `to`
 * against the route tree, so a typo or a deleted route is a compile error.
 * Without `needs`, everyone on staff sees the page; with several, any one of them is enough.
 */
const homeNavigation = linkOptions([
  {
    to: '/dashboard',
    label: 'Tổng quan',
    icon: DashboardIcon,
    // Without reports, it's only what's waiting for them.
    needs: ['reports.view', 'orders.view', 'inventory.view'],
  },
])

const ordersNavigation = linkOptions([
  { to: '/orders', label: 'Đơn hàng', icon: OrdersIcon, needs: 'orders.view' },
  { to: '/drafts', label: 'Đơn nháp', icon: DraftsIcon, needs: 'orders.view' },
])

const productsNavigation = linkOptions([
  { to: '/products', label: 'Sản phẩm', icon: ProductsIcon, needs: 'products.view' },
  { to: '/collections', label: 'Bộ sưu tập', icon: CollectionsIcon, needs: 'products.view' },
  { to: '/categories', label: 'Danh mục', icon: CategoriesIcon, needs: 'products.view' },
  { to: '/specs', label: 'Thông số', icon: SpecsIcon, needs: 'products.view' },
  { to: '/colors', label: 'Bảng màu', icon: ColorsIcon, needs: 'products.view' },
])

const inventoryNavigation = linkOptions([
  { to: '/inventory', label: 'Tồn kho', icon: InventoryIcon, needs: 'inventory.view' },
  {
    to: '/purchase-orders',
    label: 'Đơn nhập hàng',
    icon: PurchaseOrdersIcon,
    needs: 'purchases.view',
  },
  { to: '/transfers', label: 'Chuyển kho', icon: TransfersIcon, needs: 'inventory.view' },
  { to: '/suppliers', label: 'Nhà cung cấp', icon: SuppliersIcon, needs: 'purchases.view' },
])

const customersNavigation = linkOptions([
  { to: '/customers', label: 'Khách hàng', icon: CustomersIcon, needs: 'customers.view' },
])

const customerGroups = linkOptions([
  { to: '/customer-groups', label: 'Nhóm khách hàng', icon: GroupsIcon },
])

const discountsNavigation = linkOptions([
  { to: '/discounts', label: 'Khuyến mãi', icon: DiscountsIcon, needs: 'discounts.view' },
  { to: '/price-lists', label: 'Bảng giá', icon: PriceListsIcon, needs: 'discounts.view' },
])

/** All of them need `reports.view` as well. */
const reportsNavigation = linkOptions([
  { to: '/reports', label: 'Báo cáo', icon: ReportsIcon },
  { to: '/reports/sales', label: 'Bán hàng và lãi gộp', icon: ReportsIcon },
  { to: '/reports/returns', label: 'Hoàn và hủy', icon: ReportsIcon },
  { to: '/reports/discounts', label: 'Hiệu quả khuyến mãi', icon: ReportsIcon },
  { to: '/reports/customers', label: 'Khách mới và quay lại', icon: ReportsIcon },
  { to: '/reports/payments', label: 'Tiền đã thu', icon: ReportsIcon },
  { to: '/reports/unpaid', label: 'Đơn chưa thu tiền', icon: ReportsIcon },
  {
    to: '/reports/tax',
    // The shop can call it something else.
    get label() {
      return `${taxName()} và sổ doanh thu`
    },
    icon: ReportsIcon,
  },
  { to: '/reports/stock', label: 'Xuất nhập tồn', icon: ReportsIcon, needs: 'inventory.view' },
  {
    to: '/reports/stock-health',
    label: 'Sắp hết và tồn lâu',
    icon: ReportsIcon,
    needs: 'inventory.view',
  },
])

const settingsNavigation = linkOptions([
  { to: '/channels', label: 'Kênh bán hàng', icon: ChannelsIcon },
  { to: '/shipping', label: 'Vận chuyển', icon: ShippingIcon },
  { to: '/locations', label: 'Địa điểm', icon: LocationsIcon },
  { to: '/payments', label: 'Thanh toán', icon: PaymentsIcon },
  { to: '/taxes', label: 'Thuế', icon: TaxesIcon },
  { to: '/return-policy', label: 'Đổi trả', icon: ReturnsIcon },
  { to: '/regional', label: 'Quốc gia và ngày giờ', icon: GlobeIcon },
])

/** Only admins see these. */
const adminNavigation = linkOptions([
  { to: '/users', label: 'Nhân viên', icon: UsersIcon },
  { to: '/roles', label: 'Vai trò', icon: RolesIcon },
  { to: '/activity', label: 'Nhật ký', icon: ActivityIcon },
])

/** The sidebar of this person: the groups with a page that they may see, and the settings. */
export function navigationFor(user: SessionUser) {
  // Everyone may see the customer groups. Without the customers, they're a setting.
  const customers = allows(user, 'customers.view')
  const groups = [
    homeNavigation,
    ordersNavigation,
    productsNavigation,
    inventoryNavigation,
    customers ? [...customersNavigation, ...customerGroups] : [],
    discountsNavigation,
    allows(user, 'reports.view') ? reportsNavigation : [],
  ]
    .map((pages) =>
      pages.filter(
        (page) => !('needs' in page) || [page.needs].flat().some((needs) => allows(user, needs)),
      ),
    )
    .filter((pages) => pages.length > 0)
  const settings = [
    ...settingsNavigation,
    ...(customers ? [] : customerGroups),
    ...(user.admin ? adminNavigation : []),
  ]
  return { groups, settings }
}

/** Every page that this person may see, in the order of the sidebar. */
export function pagesFor(user: SessionUser) {
  const { groups, settings } = navigationFor(user)
  return [...groups.flat(), ...settings]
}
