import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { formatMoney } from '../../lib/money'
import { addressSchema } from '../customers/model'

/*
 * Statuses, reasons and event types are plain text here, not enums: the database
 * works them out, and an order must open even with one this app doesn't know yet.
 */

const readable = (value: string) => {
  const text = value.replaceAll('_', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export const orderStates = ['open', 'archived', 'cancelled'] as const
export type OrderState = (typeof orderStates)[number]
export const orderStateLabels: Record<OrderState, string> = {
  open: 'Open',
  archived: 'Archived',
  cancelled: 'Cancelled',
}

export const orderNeeds = ['shipping', 'payment', 'refund', 'return'] as const
export type OrderNeed = (typeof orderNeeds)[number]
export const orderNeedLabels: Record<OrderNeed, string> = {
  shipping: 'To ship',
  payment: 'To collect',
  refund: 'To refund',
  return: 'Open return',
}

export const orderSortKeys = ['createdAt', 'total', 'customer'] as const
export type OrderSortKey = (typeof orderSortKeys)[number]

export const orderRowSchema = z.object({
  id: z.number().int(),
  number: z.string(),
  createdAt: z.string(),
  customer: z.string(),
  total: z.number().int(),
  /** Above zero the shop owes the customer; below zero the customer still has to pay. */
  balance: z.number().int(),
  itemCount: z.number().int(),
  financialStatus: z.string(),
  fulfillmentStatus: z.string(),
  returnStatus: z.string(),
  cancelledAt: z.string().nullable(),
  closedAt: z.string().nullable(),
})
export type OrderRow = z.infer<typeof orderRowSchema>

export const orderSchema = z.object({
  id: z.number().int(),
  number: z.string(),
  createdAt: z.string(),
  cancelledAt: z.string().nullable(),
  cancelReason: z.string().nullable(),
  closedAt: z.string().nullable(),
  financialStatus: z.string(),
  fulfillmentStatus: z.string(),
  returnStatus: z.string(),
  channel: z.string().nullable(),
  note: z.string().nullable(),
  customerId: z.number().int().nullable(),
  customerName: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  shippingAddress: addressSchema.nullable(),
  subtotal: z.number().int(),
  discountTotal: z.number().int(),
  shippingTotal: z.number().int(),
  taxTotal: z.number().int(),
  total: z.number().int(),
  currentTotal: z.number().int(),
  paid: z.number().int(),
  refunded: z.number().int(),
  balance: z.number().int(),
  lines: z.array(
    z.object({
      id: z.number().int(),
      productId: z.number().int().nullable(),
      title: z.string(),
      variantTitle: z.string().nullable(),
      sku: z.string().nullable(),
      unitPrice: z.number().int(),
      quantity: z.number().int(),
      removed: z.number().int(),
      returned: z.number().int(),
      discount: z.number().int(),
      tax: z.number().int(),
      properties: z.record(z.string(), z.unknown()).nullable(),
    }),
  ),
  shippingLines: z.array(
    z.object({ title: z.string(), price: z.number().int(), discount: z.number().int() }),
  ),
  discounts: z.array(
    z.object({ title: z.string(), code: z.string().nullable(), amount: z.number().int() }),
  ),
  fulfillmentOrders: z.array(
    z.object({
      id: z.number().int(),
      location: z.string(),
      deliveryMethod: z.string(),
      status: z.string(),
      lines: z.array(
        z.object({
          id: z.number().int(),
          lineId: z.number().int(),
          quantity: z.number().int(),
          remaining: z.number().int(),
        }),
      ),
    }),
  ),
  fulfillments: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      carrier: z.string().nullable(),
      trackingNumber: z.string().nullable(),
      createdAt: z.string(),
      lines: z.array(
        z.object({
          fulfillmentOrderLineId: z.number().int(),
          lineId: z.number().int(),
          quantity: z.number().int(),
          returnable: z.number().int(),
        }),
      ),
    }),
  ),
  returns: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      status: z.string(),
      shippingFee: z.number().int(),
      createdAt: z.string(),
      closedAt: z.string().nullable(),
      lines: z.array(
        z.object({
          id: z.number().int(),
          lineId: z.number().int(),
          quantity: z.number().int(),
          received: z.number().int(),
          reason: z.string(),
          note: z.string().nullable(),
          restockingFee: z.number().int(),
        }),
      ),
    }),
  ),
  transactions: z.array(
    z.object({
      id: z.number().int(),
      kind: z.string(),
      status: z.string(),
      gateway: z.string(),
      amount: z.number().int(),
      createdAt: z.string(),
    }),
  ),
  events: z.array(
    z.object({
      id: z.number().int(),
      type: z.string(),
      actor: z.string().nullable(),
      payload: z.record(z.string(), z.unknown()).nullable(),
      createdAt: z.string(),
    }),
  ),
})
export type Order = z.infer<typeof orderSchema>

const financial: Record<string, [string, BadgeTone]> = {
  pending: ['Unpaid', 'amber'],
  partially_paid: ['Partly paid', 'amber'],
  paid: ['Paid', 'green'],
  partially_refunded: ['Partly refunded', 'blue'],
  refunded: ['Refunded', 'gray'],
  voided: ['Nothing to pay', 'gray'],
}
const fulfillment: Record<string, [string, BadgeTone]> = {
  unfulfilled: ['Not shipped', 'amber'],
  partially_fulfilled: ['Partly shipped', 'amber'],
  fulfilled: ['Shipped', 'green'],
  not_required: ['Nothing to ship', 'gray'],
}
const returning: Record<string, [string, BadgeTone]> = {
  requested: ['Return requested', 'amber'],
  in_progress: ['Return open', 'amber'],
  returned: ['Returned', 'gray'],
}
type StatusBadge = readonly [label: string, tone: BadgeTone]
export const financialBadge = (status: string): StatusBadge =>
  financial[status] ?? [readable(status), 'gray']
export const fulfillmentBadge = (status: string): StatusBadge =>
  fulfillment[status] ?? [readable(status), 'gray']
/** Nothing for most orders. */
export const returnBadge = (status: string): StatusBadge | undefined =>
  status === 'no_return' ? undefined : (returning[status] ?? [readable(status), 'gray'])

export const gateways = ['cash', 'bank_transfer', 'cod', 'card', 'other'] as const
export type Gateway = (typeof gateways)[number]
export const gatewayLabels: Record<Gateway, string> = {
  cash: 'Cash',
  bank_transfer: 'Bank transfer',
  cod: 'Cash on delivery',
  card: 'Card',
  other: 'Other',
}
export function gatewayName(gateway: string) {
  if (gateway === 'fake') return 'Online (test)'
  const known = gateways.find((name) => name === gateway)
  return known ? gatewayLabels[known] : readable(gateway)
}

export const cancelReasons = [
  'customer',
  'inventory',
  'fraud',
  'declined',
  'staff',
  'other',
] as const
export type CancelReason = (typeof cancelReasons)[number]
export const cancelReasonLabels: Record<CancelReason, string> = {
  customer: 'The customer changed their mind',
  inventory: 'Out of stock',
  fraud: 'Looks like fraud',
  declined: 'Payment failed',
  staff: 'Our mistake',
  other: 'Other',
}

export const returnReasons = [
  'too_small',
  'too_large',
  'changed_mind',
  'not_as_described',
  'wrong_item',
  'defective',
  'other',
] as const
export type ReturnReason = (typeof returnReasons)[number]
export const returnReasonLabels: Record<ReturnReason, string> = {
  too_small: 'Too small',
  too_large: 'Too large',
  changed_mind: 'Changed their mind',
  not_as_described: 'Not as described',
  wrong_item: 'Wrong item',
  defective: 'Damaged or defective',
  other: 'Other',
}
export const returnReasonName = (reason: string) =>
  returnReasons.find((known) => known === reason)
    ? returnReasonLabels[reason as ReturnReason]
    : readable(reason)

const eventTexts: Record<string, string> = {
  order_placed: 'Order placed',
  order_created_in_admin: 'Entered by staff',
  order_confirmed: 'Order confirmed',
  order_sale_pending: 'Payment expected',
  order_sale_success: 'Payment received',
  order_sale_failure: 'Payment failed',
  order_fulfillment_success: 'Shipped',
  order_items_removed: 'Items removed',
  order_cancelled: 'Order cancelled',
  order_return_created: 'Return started',
  order_return_processed: 'Returned items received',
  order_return_closed: 'Return closed',
  order_refund_success: 'Refunded',
}

/** One line of the timeline, e.g. "Payment received: ₫150,000". */
export function describeEvent({ type, payload }: Order['events'][number]) {
  const text = eventTexts[type] ?? readable(type)
  const detail =
    typeof payload?.amount === 'number'
      ? formatMoney(payload.amount)
      : (payload?.fulfillment ?? payload?.return)
  return typeof detail === 'string' ? `${text}: ${detail}` : text
}

const quoteReasons: Record<string, string> = {
  NOT_FOUND: "This code doesn't exist.",
  NOT_STARTED: "This discount hasn't started yet.",
  EXPIRED: 'This discount has ended.',
  USAGE_LIMIT: 'This discount has been used up.',
  ALREADY_USED: 'This customer already used it.',
  NOT_FOR_CUSTOMER: "This customer isn't in the right group.",
  NO_MATCHING_ITEM: 'None of the products qualify.',
  MINIMUM_NOT_MET: "The order doesn't reach the minimum.",
  CHOOSE_SHIPPING: 'Choose a shipping method first.',
  SHIPPING_TOO_BIG: 'This shipping method costs too much for it.',
  NO_EFFECT: 'There is nothing left to discount.',
  BETTER_CHOSEN: "Another discount saves more, and they don't work together.",
}
export const quoteReason = (reason: string) => quoteReasons[reason] ?? readable(reason)

/** What a draft order costs right now. */
export const quoteSchema = z.object({
  subtotal: z.number().int(),
  discountTotal: z.number().int(),
  shippingTotal: z.number().int(),
  taxTotal: z.number().int(),
  total: z.number().int(),
  lines: z.array(
    z.object({
      variantId: z.number().int(),
      unitPrice: z.number().int(),
      discount: z.number().int(),
    }),
  ),
  codes: z.array(z.object({ code: z.string(), applied: z.boolean(), reason: z.string() })),
  shippingOptions: z.array(
    z.object({ methodId: z.number().int(), name: z.string(), price: z.number().int() }),
  ),
  needsShipping: z.boolean(),
})
export type Quote = z.infer<typeof quoteSchema>
