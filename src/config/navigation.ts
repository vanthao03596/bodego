import { taxName } from '../lib/format'
import { linkOptions } from '@tanstack/react-router'

import {
  ActivityIcon,
  BankTransfersIcon,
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
  ImagesIcon,
  InventoryIcon,
  LocationsIcon,
  OrdersIcon,
  PagesIcon,
  PaymentsIcon,
  PriceListsIcon,
  ProductsIcon,
  PurchaseOrdersIcon,
  ReportsIcon,
  ReturnsIcon,
  ReviewsIcon,
  RolesIcon,
  ShippingIcon,
  SpecsIcon,
  SuppliersIcon,
  TaxesIcon,
  TransfersIcon,
  TranslationsIcon,
  UsersIcon,
  WebsiteIcon,
} from '../components/icons'
import { allows } from '../lib/auth/session'
import type { SessionUser } from '../lib/auth/session'
import { m } from '../lib/text'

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
    label: m.overview(),
    icon: DashboardIcon,
    // Without reports, it's only what's waiting for them.
    needs: ['reports.view', 'orders.view', 'inventory.view'],
  },
])

const ordersNavigation = linkOptions([
  { to: '/orders', label: m.orders(), icon: OrdersIcon, needs: 'orders.view' },
  { to: '/drafts', label: m.drafts(), icon: DraftsIcon, needs: 'orders.view' },
  {
    to: '/bank-transfers',
    label: m.bank_transfers(),
    icon: BankTransfersIcon,
    needs: 'orders.view',
  },
])

const productsNavigation = linkOptions([
  { to: '/products', label: m.products(), icon: ProductsIcon, needs: 'products.view' },
  { to: '/reviews', label: m.reviews(), icon: ReviewsIcon, needs: 'products.view' },
  {
    to: '/media',
    label: m.media_library(),
    icon: ImagesIcon,
    // Products and the website have the same images.
    needs: ['products.view', 'settings.edit'],
  },
  { to: '/collections', label: m.collections(), icon: CollectionsIcon, needs: 'products.view' },
  { to: '/categories', label: m.categories(), icon: CategoriesIcon, needs: 'products.view' },
  { to: '/specs', label: m.specs(), icon: SpecsIcon, needs: 'products.view' },
  { to: '/colors', label: m.colors(), icon: ColorsIcon, needs: 'products.view' },
  { to: '/translations', label: m.translations(), icon: TranslationsIcon, needs: 'products.view' },
])

const inventoryNavigation = linkOptions([
  { to: '/inventory', label: m.inventory(), icon: InventoryIcon, needs: 'inventory.view' },
  {
    to: '/purchase-orders',
    label: m.purchase_orders(),
    icon: PurchaseOrdersIcon,
    needs: 'purchases.view',
  },
  { to: '/transfers', label: m.transfers(), icon: TransfersIcon, needs: 'inventory.view' },
  { to: '/suppliers', label: m.suppliers(), icon: SuppliersIcon, needs: 'purchases.view' },
])

const customersNavigation = linkOptions([
  { to: '/customers', label: m.customers(), icon: CustomersIcon, needs: 'customers.view' },
])

const customerGroups = linkOptions([
  { to: '/customer-groups', label: m.customer_groups(), icon: GroupsIcon },
])

const discountsNavigation = linkOptions([
  { to: '/discounts', label: m.discounts(), icon: DiscountsIcon, needs: 'discounts.view' },
  { to: '/price-lists', label: m.price_lists(), icon: PriceListsIcon, needs: 'discounts.view' },
])

/** All of them need `reports.view` as well. */
const reportsNavigation = linkOptions([
  { to: '/reports', label: m.reports(), icon: ReportsIcon },
  { to: '/reports/sales', label: m.sales_and_gross_profit(), icon: ReportsIcon },
  { to: '/reports/returns', label: m.returns_and_cancellations(), icon: ReportsIcon },
  { to: '/reports/discounts', label: m.discount_results(), icon: ReportsIcon },
  { to: '/reports/customers', label: m.new_and_returning_customers(), icon: ReportsIcon },
  { to: '/reports/payments', label: m.payments_received(), icon: ReportsIcon },
  { to: '/reports/unpaid', label: m.unpaid_orders(), icon: ReportsIcon },
  {
    to: '/reports/tax',
    // The shop can call it something else.
    get label() {
      return m.and_sales_ledger({ tax: taxName() })
    },
    icon: ReportsIcon,
  },
  { to: '/reports/stock', label: m.stock_movements(), icon: ReportsIcon, needs: 'inventory.view' },
  {
    to: '/reports/stock-health',
    label: m.low_and_slow_stock(),
    icon: ReportsIcon,
    needs: 'inventory.view',
  },
])

const settingsNavigation = linkOptions([
  { to: '/channels', label: m.sales_channels(), icon: ChannelsIcon },
  { to: '/website', label: m.website(), icon: WebsiteIcon },
  { to: '/website/pages', label: m.website_pages(), icon: PagesIcon },
  { to: '/shipping', label: m.shipping(), icon: ShippingIcon },
  { to: '/locations', label: m.locations(), icon: LocationsIcon },
  { to: '/payments', label: m.payments(), icon: PaymentsIcon },
  { to: '/taxes', label: m.tax(), icon: TaxesIcon },
  { to: '/return-policy', label: m.returns(), icon: ReturnsIcon },
  { to: '/regional', label: m.country_and_dates(), icon: GlobeIcon },
])

/** Only admins see these. */
const adminNavigation = linkOptions([
  { to: '/users', label: m.staff(), icon: UsersIcon },
  { to: '/roles', label: m.roles(), icon: RolesIcon },
  { to: '/activity', label: m.activity_log(), icon: ActivityIcon },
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
    .map((pages) => pages.filter((page) => !('needs' in page) || allows(user, page.needs)))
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
