import type { CustomerStatus, CustomerTier, OrderStatus } from '../api/types'

export const orderStatusLabels: Record<OrderStatus, string> = {
  pending: 'Pending',
  paid: 'Paid',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
}

export const customerStatusLabels: Record<CustomerStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
  blocked: 'Blocked',
}

export const customerTierLabels: Record<CustomerTier, string> = {
  standard: 'Standard',
  plus: 'Plus',
  vip: 'VIP',
}
