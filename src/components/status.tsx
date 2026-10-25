import type { CustomerStatus, CustomerTier, OrderStatus } from '../api/types'
import { customerStatusLabels, customerTierLabels, orderStatusLabels } from '../lib/labels'
import { Badge } from './ui'
import type { BadgeTone } from './ui'

const orderStatusTones: Record<OrderStatus, BadgeTone> = {
  pending: 'amber',
  paid: 'blue',
  shipped: 'violet',
  delivered: 'green',
  cancelled: 'gray',
  refunded: 'red',
}

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <Badge tone={orderStatusTones[status]}>{orderStatusLabels[status]}</Badge>
}

const customerStatusTones: Record<CustomerStatus, BadgeTone> = {
  active: 'green',
  inactive: 'gray',
  blocked: 'red',
}

export function CustomerStatusBadge({ status }: { status: CustomerStatus }) {
  return <Badge tone={customerStatusTones[status]}>{customerStatusLabels[status]}</Badge>
}

const customerTierTones: Record<CustomerTier, BadgeTone> = {
  standard: 'gray',
  plus: 'blue',
  vip: 'amber',
}

export function TierBadge({ tier }: { tier: CustomerTier }) {
  return <Badge tone={customerTierTones[tier]}>{customerTierLabels[tier]}</Badge>
}
