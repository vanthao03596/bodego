import { m } from '../text'

/*
 * What a role can let people do. The API has the same list, in
 * api/internal/auth/permission.go, and is what enforces it. A permission that only
 * one of the two knows does nothing here, or is refused there.
 */

export const permissionGroups = [
  {
    label: m.orders(),
    permissions: {
      'orders.view': m.see_orders(),
      'orders.edit': m.create_and_edit_orders(),
      'orders.discount': m.take_money_off_new_orders(),
      'orders.pay': m.record_payments(),
      'orders.ship': m.ship_orders(),
      'orders.return': m.handle_returns_and_exchanges(),
      'orders.cancel': m.cancel_orders_remove_items(),
      'orders.refund': m.refund(),
    },
  },
  {
    label: m.customers(),
    permissions: {
      'customers.view': m.see_customers(),
      'customers.edit': m.add_and_edit_customers(),
      'customers.delete': m.delete_customers(),
    },
  },
  {
    label: m.products(),
    permissions: {
      'products.view': m.see_products_and_collections(),
      'products.edit': m.add_and_edit_products_collections(),
      'products.delete': m.delete_products_variants_still(),
      'reviews.edit': m.approve_and_reply_to_reviews(),
    },
  },
  {
    label: m.inventory_group(),
    permissions: {
      'inventory.view': m.see_stock(),
      'inventory.adjust': m.count_and_adjust_stock(),
      'inventory.transfer': m.transfer_and_receive_stock(),
      'purchases.view': m.see_purchase_orders_purchase_prices(),
      'purchases.edit': m.create_and_edit_purchase_orders(),
    },
  },
  {
    label: m.discounts_and_price_lists(),
    permissions: {
      'discounts.view': m.see_discounts_and_price_lists(),
      'discounts.edit': m.add_edit_and_delete_discounts(),
    },
  },
  {
    label: m.reports(),
    permissions: { 'reports.view': m.see_reports_and_sales_figures() },
  },
  {
    label: m.sensitive_data(),
    permissions: {
      'costs.view': m.see_cost_and_profit(),
      'contacts.view': m.see_customers_full_phone_numbers(),
      export: m.export_lists_to_files(),
    },
  },
  {
    label: m.settings(),
    permissions: {
      'settings.edit': m.edit_sales_channels_shipping_locations(),
      'payments.edit': m.change_how_customers_pay(),
    },
  },
] as const

type KeysOf<T> = T extends unknown ? keyof T : never
export type Permission = KeysOf<(typeof permissionGroups)[number]['permissions']>

/** What a permission is useless without. The API adds these by itself. */
const needs: Partial<Record<Permission, ReadonlyArray<Permission>>> = {
  'orders.edit': ['orders.view', 'customers.view', 'products.view', 'contacts.view'],
  'orders.discount': [
    'orders.edit',
    'orders.view',
    'customers.view',
    'products.view',
    'contacts.view',
  ],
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
  'reviews.edit': ['products.view'],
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
