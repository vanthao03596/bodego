import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { counted, lowerFirst, readable } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { addressSchema } from '../customers/model'
import { waybillStatus } from '../carriers/model'
import { languages, m } from '../../lib/text'

/*
 * Statuses, reasons and event types are plain text here, not enums: the database
 * works them out, and an order must open even with one this app doesn't know yet.
 */

export const orderStates = ['valid', 'open', 'archived', 'cancelled'] as const
export type OrderState = (typeof orderStates)[number]
export const orderStateLabels: Record<OrderState, string> = {
  valid: m.orders_not_cancelled(),
  open: m.orders_open(),
  archived: m.archived(),
  cancelled: m.cancelled(),
}

export const orderNeeds = ['shipping', 'payment', 'refund', 'return', 'answer'] as const
export type OrderNeed = (typeof orderNeeds)[number]
export const orderNeedLabels: Record<OrderNeed, string> = {
  shipping: m.to_ship(),
  payment: m.orders_to_collect(),
  refund: m.orders_to_refund(),
  return: m.orders_being_returned(),
  answer: m.orders_return_requests_to_approve(),
}

/** How many orders wait for something: the totals of the lists behind the tabs. */
export const orderCountsSchema = z.object({
  shipping: z.number().int(),
  payment: z.number().int(),
  inTransit: z.number().int(),
  refund: z.number().int(),
  return: z.number().int(),
})

export const orderSortKeys = ['createdAt', 'total', 'customer'] as const
export type OrderSortKey = (typeof orderSortKeys)[number]

export const orderRowSchema = z.object({
  id: z.number().int(),
  number: z.string(),
  createdAt: z.string(),
  customer: z.string(),
  phone: z.string().nullable(),
  total: z.number().int(),
  /** Above zero the shop owes the customer; below zero the customer still has to pay. */
  balance: z.number().int(),
  /** How much of what they have to pay is for parcels that arrived. Zero before one does. */
  arrivedDue: z.number().int(),
  /** Null when a cost isn't known, or for people who may not see costs. */
  profit: z.number().int().nullable(),
  itemCount: z.number().int(),
  financialStatus: z.string(),
  fulfillmentStatus: z.string(),
  returnStatus: z.string(),
  /** Null before anything ships. */
  deliveryStatus: z.string().nullable(),
  /** How the customer chose to pay, whatever they paid with in the end. */
  gateway: z.string().nullable(),
  cancelledAt: z.string().nullable(),
  closedAt: z.string().nullable(),
  channel: z.string().nullable(),
  /** Who made it in the panel. Null when the customer ordered. */
  staff: z.string().nullable(),
  /** The province or city it's delivered to. */
  city: z.string().nullable(),
  note: z.string().nullable(),
})
export type OrderRow = z.infer<typeof orderRowSchema>

/** Staff who have made orders, also those who left. */
export const orderStaffSchema = z.object({
  items: z.array(z.object({ id: z.number().int(), name: z.string() })),
})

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
  deliveryStatus: z.string().nullable(),
  channelId: z.number().int().nullable(),
  channel: z.string().nullable(),
  /** Who made it in the panel. Null when the customer ordered. */
  staff: z.string().nullable(),
  note: z.string().nullable(),
  customerId: z.number().int().nullable(),
  customerName: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  /** What the customer reads: of the emails and the page to pay. */
  language: z.enum(languages),
  shippingAddress: addressSchema.nullable(),
  /** Null: the same as the delivery address. */
  billingAddress: addressSchema.nullable(),
  subtotal: z.number().int(),
  shippingTotal: z.number().int(),
  taxTotal: z.number().int(),
  /** The tax is part of the prices, and not added to them. */
  taxIncluded: z.boolean(),
  total: z.number().int(),
  currentTotal: z.number().int(),
  paid: z.number().int(),
  refunded: z.number().int(),
  /** What products on their way back will settle, for which the customer got others already. */
  expected: z.number().int(),
  /** With `expected` taken off already. */
  balance: z.number().int(),
  /** How much of what the customer has to pay is for parcels that arrived. Zero before one does. */
  arrivedDue: z.number().int(),
  /** What the products bring in and cost, after returns. Null for people who may not see costs. */
  profit: z
    .object({
      goods: z.number().int(),
      /** Null when the cost of a product isn't known. */
      cost: z.number().int().nullable(),
    })
    .nullable(),
  lines: z.array(
    z.object({
      id: z.number().int(),
      productId: z.number().int().nullable(),
      imageId: z.string().nullable(),
      title: z.string(),
      variantTitle: z.string().nullable(),
      sku: z.string().nullable(),
      unitPrice: z.number().int(),
      /** What was off all of them together, with their share of what was off the whole order. */
      discount: z.number().int(),
      /** What one cost the shop when it was ordered. */
      unitCost: z.number().int().nullable(),
      quantity: z.number().int(),
      removed: z.number().int(),
      properties: z.record(z.string(), z.unknown()).nullable(),
    }),
  ),
  shippingLines: z.array(z.object({ title: z.string() })),
  discounts: z.array(
    z.object({
      /** Of one that staff gave, the reason, which can be empty. */
      title: z.string(),
      code: z.string().nullable(),
      amount: z.number().int(),
      /** Who took it off while entering the order. Null for the shop's own discounts. */
      staff: z.string().nullable(),
      /** The only line that they took it off. Null for the whole order. */
      lineId: z.number().int().nullable(),
    }),
  ),
  fulfillmentOrders: z.array(
    z.object({
      id: z.number().int(),
      locationId: z.number().int(),
      location: z.string(),
      deliveryMethod: z.string(),
      /** It could ship from another location. */
      movable: z.boolean(),
      /**
       * Which parcel of the order it becomes, counted from 1. Null when nothing is left to ship, or
       * it needs no shipping and goes with the others.
       */
      parcel: z.number().int().nullable(),
      /** What the customer pays when it arrives, if all of it ships at once. */
      due: z.number().int(),
      lines: z.array(
        z.object({
          id: z.number().int(),
          lineId: z.number().int(),
          remaining: z.number().int(),
          /** What the customer pays for what remains. */
          worth: z.number().int(),
        }),
      ),
      /** Stock transfers for this order that it waits for, or that didn't bring everything. */
      coming: z.array(
        z.object({
          transferId: z.number().int(),
          from: z.string(),
          /** Units still to come. */
          quantity: z.number().int(),
          /** Units that won't come, and that the location lacks. */
          missing: z.number().int(),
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
      deliveryStatus: z.string(),
      /** Which parcel of the order it is. Null when it needed no shipping and went with the others. */
      parcel: z.number().int().nullable(),
      /** What the customer still pays for it. */
      due: z.number().int(),
      /** What its carrier says about it, if the shop is connected there. The code is the tracking number. */
      waybill: z
        .object({
          carrier: z.string(),
          code: z.string(),
          /** A word of GHN, such as "delivering", whoever the carrier is. */
          status: z.string(),
          /** Nobody picks it up. */
          test: z.boolean(),
          /** What the courier collects from the customer, and what the carrier charges the shop. */
          cod: z.number().int(),
          fee: z.number().int(),
          expectedAt: z.string().nullable(),
          /** The order's address is another one than when the waybill was made. */
          addressChanged: z.boolean(),
        })
        .nullable(),
      /** The first moment too late for a return. Null without such a promise, or before it arrives. */
      returnUntil: z.string().nullable(),
      /** It can go back to what has to ship, if it is still in the shop. */
      cancellable: z.boolean(),
      lines: z.array(
        z.object({
          fulfillmentOrderLineId: z.number().int(),
          lineId: z.number().int(),
          quantity: z.number().int(),
          returnable: z.number().int(),
          /** Of this parcel. */
          returned: z.number().int(),
        }),
      ),
    }),
  ),
  returns: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      status: z.string(),
      /** The customer asked for it on the website, where they can follow it. */
      online: z.boolean(),
      declineReason: z.string().nullable(),
      shippingFee: z.number().int(),
      createdAt: z.string(),
      /** What still has to come back is worth, after the fees. */
      value: z.number().int(),
      /** When what the customer gets instead became part of the order. */
      exchangeSentAt: z.string().nullable(),
      lines: z.array(
        z.object({
          id: z.number().int(),
          lineId: z.number().int(),
          fulfillmentOrderLineId: z.number().int(),
          quantity: z.number().int(),
          received: z.number().int(),
          reason: z.string(),
          note: z.string().nullable(),
          restockingFee: z.number().int(),
        }),
      ),
      /** What the customer gets instead. Empty when they only want their money. */
      exchange: z.array(
        z.object({
          id: z.number().int(),
          /** Null once the variant is deleted. */
          variantId: z.number().int().nullable(),
          imageId: z.string().nullable(),
          title: z.string(),
          variantTitle: z.string().nullable(),
          sku: z.string().nullable(),
          quantity: z.number().int(),
          /** What staff took off for this exchange. */
          extraDiscount: z.number().int(),
          total: z.number().int(),
          /** The price of the product it replaces, and not today's. */
          keepsPrice: z.boolean(),
          /** Where it's held for them until it's part of the order. */
          location: z.string().nullable(),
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

/**
 * What was off the first `units` of a line. Rounding runs on from unit to unit, as in the API's
 * line_share(), so that the parts of a line add up to all of it.
 */
export const discountUpTo = ({ discount, quantity }: Order['lines'][number], units: number) =>
  Math.round((discount * units) / quantity)

/** What a return does to the money. */
export const settlementSchema = z.object({
  /** What comes back is worth. */
  returned: z.number().int(),
  fees: z.number().int(),
  /** What the customer gets instead is worth. */
  exchanged: z.number().int(),
  /** What still has to come back will settle. */
  expected: z.number().int(),
  /** In the end. Above zero the shop owes the customer; below zero they still have to pay. */
  balance: z.number().int(),
})
export type Settlement = z.infer<typeof settlementSchema>

/** What happened to each order of a batch. `error` is null when it worked. */
export const batchSchema = z.object({
  results: z.array(z.object({ orderId: z.number().int(), error: z.string().nullable() })),
})

/** The way the customer chose to pay. Once they have, it's still there. */
export const expectedGateway = (order: Order) =>
  order.transactions.find(({ status }) => status === 'pending')?.gateway

/** Whether the money comes before the parcel. Cash is paid on delivery or at the counter. */
export const paysFirst = (gateway: string | null | undefined) =>
  !['cod', 'cash', null, undefined].includes(gateway)

/** What the customer pays next: for the parcels that arrived if others haven't yet, or else everything. */
export const nextPayment = ({
  balance,
  arrivedDue,
}: Pick<OrderRow, 'balance' | 'arrivedDue'>): number =>
  arrivedDue > 0 ? arrivedDue : Math.max(0, -balance)

/** In how many parcels an order is sent, as far as anyone knows now. */
export const parcelCount = ({ fulfillmentOrders, fulfillments }: Order) =>
  [...fulfillmentOrders, ...fulfillments].filter(({ parcel }) => parcel !== null).length

/** What the customer pays for a parcel with only some of what waits at a location. */
export function dueFor(
  { due, lines }: Order['fulfillmentOrders'][number],
  quantityOf: (lineId: number) => number,
) {
  const stays = lines.reduce(
    (sum, { id, remaining, worth }) =>
      remaining > 0 ? sum + Math.round((worth * (remaining - quantityOf(id))) / remaining) : sum,
    0,
  )
  return Math.max(0, due - stays)
}

type StatusBadge = readonly [label: string, tone: BadgeTone]
const returnStatuses: Record<string, StatusBadge> = {
  requested: [m.orders_requested_by_customer(), 'amber'],
  open: [m.orders_open(), 'amber'],
  closed: [m.orders_closed(), 'gray'],
  declined: [m.orders_declined(), 'red'],
  cancelled: [m.cancelled(), 'gray'],
}
/** The badge of a status, also of one this app doesn't know. */
const badgeIn =
  (badges: Record<string, StatusBadge>) =>
  (status: string): StatusBadge =>
    badges[status] ?? [readable(status), 'gray']
export const returnStatusBadge = badgeIn(returnStatuses)

const financial = {
  pending: [m.orders_unpaid(), 'amber'],
  partially_paid: [m.orders_partly_paid(), 'amber'],
  paid: [m.orders_paid(), 'green'],
  partially_refunded: [m.orders_partly_refunded(), 'blue'],
  refunded: [m.orders_refunded(), 'gray'],
  voided: [m.orders_nothing_to_pay(), 'gray'],
} satisfies Record<string, StatusBadge>
const fulfillment = {
  unfulfilled: [m.orders_not_shipped(), 'amber'],
  partially_fulfilled: [m.orders_partly_shipped(), 'amber'],
  fulfilled: [m.orders_shipped(), 'green'],
  not_required: [m.no_shipping_needed(), 'gray'],
} satisfies Record<string, StatusBadge>
const delivery = {
  in_transit: [m.orders_on_its_way(), 'blue'],
  delivered: [m.orders_delivered(), 'green'],
  refused: [m.orders_refused(), 'red'],
} satisfies Record<string, StatusBadge>
const returning: Record<string, StatusBadge> = {
  requested: [m.orders_return_requested(), 'amber'],
  in_progress: [m.orders_being_returned(), 'amber'],
  returned: [m.orders_returned(), 'gray'],
}
const statusesIn = <T extends string>(badges: Record<T, StatusBadge>) =>
  Object.keys(badges) as Array<T>
const labelsIn = <T extends string>(badges: Record<T, StatusBadge>) =>
  Object.fromEntries(statusesIn(badges).map((key) => [key, badges[key][0]])) as Record<T, string>

export const financialStatuses = statusesIn(financial)
export const financialLabels = labelsIn(financial)
export const financialBadge = badgeIn(financial)
export const fulfillmentStatuses = statusesIn(fulfillment)
export const fulfillmentLabels = labelsIn(fulfillment)
export const deliveryStatuses = statusesIn(delivery)
export type DeliveryStatus = keyof typeof delivery
export const deliveryLabels = labelsIn(delivery)
export const deliveryBadge = badgeIn(delivery)
/** Whether it has shipped, and once all of it has, whether it arrived. */
export const fulfillmentBadge = ({
  fulfillmentStatus: status,
  deliveryStatus,
}: Pick<OrderRow, 'fulfillmentStatus' | 'deliveryStatus'>): StatusBadge =>
  status === 'fulfilled' && deliveryStatus !== null
    ? deliveryBadge(deliveryStatus)
    : badgeIn(fulfillment)(status)
/** Nothing for most orders. */
export const returnBadge = (status: string): StatusBadge | undefined =>
  status === 'no_return' ? undefined : badgeIn(returning)(status)

/** What `OrderStatus` shows, in words. */
export function orderStatusNames(order: OrderRow) {
  return {
    financial: financialBadge(order.financialStatus)[0],
    fulfillment: order.cancelledAt ? m.cancelled() : fulfillmentBadge(order)[0],
    returned: returnBadge(order.returnStatus)?.[0],
  }
}

export const gateways = ['cash', 'bank_transfer', 'cod', 'card', 'other'] as const
export type Gateway = (typeof gateways)[number]
export const gatewayLabels: Record<Gateway, string> = {
  cash: m.orders_cash(),
  bank_transfer: m.orders_bank_transfer(),
  cod: m.orders_cash_on_delivery_cod(),
  card: m.orders_card(),
  other: m.other(),
}

/** What the customer paid through a gateway and didn't get back yet. The gateway can return it. */
export const paidThrough = ({ transactions }: Pick<Order, 'transactions'>, gateway: string) =>
  transactions
    .filter((one) => one.gateway === gateway && one.status === 'success' && one.kind !== 'void')
    .reduce((sum, { kind, amount }) => sum + (kind === 'refund' ? -amount : amount), 0)

export const cancelReasons = [
  'customer',
  'inventory',
  'fraud',
  'declined',
  'staff',
  'other',
] as const
export type CancelReason = (typeof cancelReasons)[number]
/** The ones that the customer reads in the email about it: `writeCancelled` in the API. */
export const toldReasons: readonly CancelReason[] = ['customer', 'inventory', 'declined']
export const cancelReasonLabels: Record<CancelReason, string> = {
  customer: m.orders_changed_their_mind(),
  inventory: m.orders_out_of_stock(),
  fraud: m.orders_suspected_fraud(),
  declined: m.orders_payment_failed(),
  staff: m.orders_our_mistake(),
  other: m.other(),
}
/** Also those that only the system gives. */
const cancelReasonNames: Record<string, string> = {
  ...cancelReasonLabels,
  unpaid: m.orders_payment_overdue(),
}
export const cancelReasonName = (reason: string) => cancelReasonNames[reason] ?? readable(reason)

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
  too_small: m.orders_too_small(),
  too_large: m.orders_too_big(),
  changed_mind: m.orders_changed_their_mind(),
  not_as_described: m.orders_not_as_described(),
  wrong_item: m.orders_wrong_product_sent(),
  defective: m.orders_damaged_or_faulty(),
  other: m.other(),
}
const returnReasonNames: Record<string, string> = {
  ...returnReasonLabels,
  // Only the system gives this one, for a parcel that comes back.
  refused: m.refused_by_customer(),
}
export const returnReasonName = (reason: string) => returnReasonNames[reason] ?? readable(reason)

/** ", từ Shopee, do Lan tạo", to put after the date. */
export const orderOrigin = ({ channel, staff }: Pick<OrderRow, 'channel' | 'staff'>) =>
  (channel ? m.orders_from_channel({ channel }) : '') +
  (staff ? m.orders_created_by_staff({ staff }) : '')

const eventTexts: Record<string, string> = {
  order_placed: m.orders_customer_placed_order(),
  order_created_in_admin: m.orders_staff_created_order(),
  order_sale_success: m.orders_payment_received(),
  order_sale_failure: m.orders_payment_failed(),
  order_fulfillment_success: m.orders_shipped(),
  order_fulfillment_cancelled: m.shipment_cancelled(),
  order_delivery_in_transit: m.orders_on_its_way_again(),
  order_delivery_delivered: m.orders_delivered_to_customer(),
  order_delivery_refused: m.refused_by_customer(),
  order_items_removed: m.orders_products_removed(),
  order_item_added: m.orders_added(),
  order_details_changed: m.orders_contact_or_address_changed(),
  order_tracking_changed: m.orders_tracking_changed(),
  order_waybill_created: m.orders_made_waybill(),
  order_waybill_cancelled: m.orders_cancelled_waybill(),
  order_waybill_problem: m.orders_carrier_has_problem(),
  order_cancelled: m.order_cancelled(),
  order_return_created: m.orders_return_created(),
  order_return_requested: m.orders_return_requested(),
  order_return_approved: m.orders_return_approved(),
  order_return_declined: m.orders_return_declined(),
  order_return_processed: m.orders_returned_items_received(),
  order_return_closed: m.orders_return_closed(),
  order_exchange_changed: m.orders_exchange_items_changed(),
  order_exchange_sent: m.orders_exchange_items_are_ready(),
  order_refund_success: m.orders_refunded(),
  order_refund_failure: m.orders_refund_didnt_reach_customer(),
  order_email_sent: m.orders_email_sent(),
  order_email_failed: m.orders_email_not_sent(),
}

/** What an email to the customer is about. */
const emailTexts: Record<string, string> = {
  order_placed: m.orders_about_order(),
  order_sale_success: m.orders_about_order(),
  order_fulfillment_success: m.orders_about_parcel(),
  order_cancelled: m.orders_about_cancelled_order(),
  order_refund_success: m.orders_about_refund(),
  order_return_approved: m.orders_about_approved_return(),
  order_return_declined: m.orders_about_declined_return(),
}

/** One line of the timeline, e.g. "Payment received: ₫150,000". */
export function describeEvent({ type, payload }: Order['events'][number]) {
  const text = eventTexts[type] ?? readable(type)
  if (type === 'order_item_added' && payload) {
    return `${text}: ${String(payload.title)} × ${String(payload.quantity)}`
  }
  if (type.startsWith('order_email_') && payload) {
    const about = emailTexts[String(payload.about)]
    const to = String(payload.to)
    if (!about) return `${text}: ${to}`
    return type === 'order_email_failed'
      ? m.orders_couldnt_send_email_to({ about, to })
      : m.orders_sent_email_to({ about, to })
  }
  if (type === 'order_items_moved' && payload) {
    return m.orders_moved_items({
      count: counted(Number(payload.quantity)),
      from: String(payload.from),
      to: String(payload.to),
    })
  }
  if (type === 'order_waybill_problem' && payload) {
    return `${text}: ${String(payload.fulfillment)}, ${lowerFirst(waybillStatus(String(payload.status)))}`
  }
  const detail =
    typeof payload?.amount === 'number'
      ? formatMoney(payload.amount)
      : (payload?.fulfillment ?? payload?.return)
  return typeof detail === 'string' ? `${text}: ${detail}` : text
}

const quoteReasons: Record<string, string> = {
  NOT_FOUND: m.orders_this_code_doesnt_exist(),
  NOT_STARTED: m.orders_this_discount_hasnt_started_yet(),
  EXPIRED: m.orders_this_discount_has_ended(),
  USAGE_LIMIT: m.orders_this_discount_has_been_used(),
  ALREADY_USED: m.orders_this_customer_has_already_used(),
  NOT_FOR_CUSTOMER: m.orders_this_customer_isnt_in_group(),
  NO_MATCHING_ITEM: m.orders_it_doesnt_apply_to_any(),
  MINIMUM_NOT_MET: m.orders_doesnt_reach_minimum_yet(),
  CHOOSE_SHIPPING: m.orders_choose_shipping_method_first(),
  SHIPPING_TOO_BIG: m.orders_this_shipping_method_costs_more(),
  NO_EFFECT: m.orders_theres_nothing_left_to_discount(),
  BETTER_CHOSEN: m.orders_another_discount_takes_off_more(),
}
export const quoteReason = (reason: string) => quoteReasons[reason] ?? readable(reason)

/** What a draft order costs right now. */
export const quoteSchema = z.object({
  subtotal: z.number().int(),
  discountTotal: z.number().int(),
  /** The part of it that staff took off. */
  manualTotal: z.number().int(),
  shippingTotal: z.number().int(),
  taxTotal: z.number().int(),
  /** The tax is part of the prices, and not added to them. */
  taxIncluded: z.boolean(),
  total: z.number().int(),
  lines: z.array(
    z.object({
      variantId: z.number().int(),
      unitPrice: z.number().int(),
      discount: z.number().int(),
      /** The most that one location can send. Null when it can always be sold. */
      available: z.number().int().nullable(),
    }),
  ),
  codes: z.array(z.object({ code: z.string(), applied: z.boolean(), reason: z.string() })),
  shippingOptions: z.array(
    z.object({ methodId: z.number().int(), name: z.string(), price: z.number().int() }),
  ),
  needsShipping: z.boolean(),
  /** Whether one location has everything, which it takes to place the order. */
  oneLocation: z.boolean(),
})
export type Quote = z.infer<typeof quoteSchema>

export const draftKinds = ['draft', 'abandoned'] as const
export const draftKindLabels: Record<(typeof draftKinds)[number], string> = {
  draft: m.orders_draft(),
  abandoned: m.abandoned_carts(),
}
export const draftSortKeys = ['updatedAt', 'customer', 'subtotal'] as const
export type DraftSortKey = (typeof draftSortKeys)[number]

export const savedDraftRowSchema = z.object({
  id: z.string(),
  customer: z.string(),
  contact: z.string(),
  channel: z.string().nullable(),
  itemCount: z.number().int(),
  subtotal: z.number().int(),
  updatedAt: z.string(),
})
export type SavedDraftRow = z.infer<typeof savedDraftRowSchema>

const manualDiscountSchema = z.object({
  type: z.enum(['percentage', 'fixed']),
  /** An amount, or hundredths of a percent. */
  value: z.number().int(),
  /** For staff only. */
  reason: z.string(),
})
/** What staff take off an order that they enter, without a code. */
export type ManualDiscount = z.infer<typeof manualDiscountSchema>

export const savedDraftSchema = z.object({
  id: z.string(),
  /** False for a customer's own cart, which staff can copy but not change. */
  draft: z.boolean(),
  customerId: z.number().int().nullable(),
  customerName: z.string(),
  email: z.string(),
  phone: z.string(),
  language: z.enum(languages),
  address: addressSchema.nullable(),
  billingAddress: addressSchema.nullable(),
  channelId: z.number().int().nullable(),
  pickupLocationId: z.number().int().nullable(),
  shippingMethodId: z.number().int().nullable(),
  paymentMethod: z.string(),
  note: z.string(),
  codes: z.array(z.string()),
  /** Off the whole order. */
  discount: manualDiscountSchema.nullable(),
  lines: z.array(
    z.object({
      variantId: z.number().int(),
      productTitle: z.string(),
      variantTitle: z.string(),
      quantity: z.number().int(),
      imageId: z.string().nullable(),
      properties: z.record(z.string(), z.unknown()).nullable(),
      /** An amount is for each of them. */
      discount: manualDiscountSchema.nullable(),
    }),
  ),
})
export type SavedDraft = z.infer<typeof savedDraftSchema>
