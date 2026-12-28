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

export const orderStates = ['valid', 'open', 'archived', 'cancelled'] as const
export type OrderState = (typeof orderStates)[number]
export const orderStateLabels: Record<OrderState, string> = {
  valid: 'Không tính đơn hủy',
  open: 'Đang mở',
  archived: 'Đã lưu trữ',
  cancelled: 'Đã hủy',
}

export const orderNeeds = ['shipping', 'payment', 'refund', 'return', 'answer'] as const
export type OrderNeed = (typeof orderNeeds)[number]
export const orderNeedLabels: Record<OrderNeed, string> = {
  shipping: 'Chờ giao',
  payment: 'Chờ thu tiền',
  refund: 'Chờ hoàn tiền',
  return: 'Đang trả hàng',
  answer: 'Yêu cầu đổi trả chờ duyệt',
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
  /** Null when a cost isn't known, or for people who may not see costs. */
  profit: z.number().int().nullable(),
  itemCount: z.number().int(),
  financialStatus: z.string(),
  fulfillmentStatus: z.string(),
  returnStatus: z.string(),
  /** Null before anything ships. */
  deliveryStatus: z.string().nullable(),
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
  shippingAddress: addressSchema.nullable(),
  /** Null: the same as the delivery address. */
  billingAddress: addressSchema.nullable(),
  subtotal: z.number().int(),
  discountTotal: z.number().int(),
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
      /** What one cost the shop when it was ordered. */
      unitCost: z.number().int().nullable(),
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
      locationId: z.number().int(),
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
      deliveryStatus: z.string(),
      deliveryChangedAt: z.string().nullable(),
      /** The first moment too late for a return. Null without such a promise, or before it arrives. */
      returnUntil: z.string().nullable(),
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
      /** The customer asked for it on the website, where they can follow it. */
      online: z.boolean(),
      declineReason: z.string().nullable(),
      shippingFee: z.number().int(),
      createdAt: z.string(),
      closedAt: z.string().nullable(),
      /** What still has to come back is worth, after the fees. */
      value: z.number().int(),
      /** When what the customer gets instead became part of the order. */
      exchangeSentAt: z.string().nullable(),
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
          unitPrice: z.number().int(),
          discount: z.number().int(),
          /** The part of the discount that staff gave for this exchange. */
          extraDiscount: z.number().int(),
          total: z.number().int(),
          /** The price of the product it replaces, and not today's. */
          keepsPrice: z.boolean(),
          /** Where it's held for them, or ships from. */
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

/** The way the customer chose to pay, while that payment is still expected. */
export const expectedGateway = (order: Order) =>
  order.transactions.find(({ status }) => status === 'pending')?.gateway

type StatusBadge = readonly [label: string, tone: BadgeTone]
const returnStatuses: Record<string, StatusBadge> = {
  requested: ['Khách yêu cầu', 'amber'],
  open: ['Đang mở', 'amber'],
  closed: ['Đã đóng', 'gray'],
  declined: ['Đã từ chối', 'red'],
  cancelled: ['Đã hủy', 'gray'],
}
export const returnStatusBadge = (status: string): StatusBadge =>
  returnStatuses[status] ?? [readable(status), 'gray']

const financial: Record<string, [string, BadgeTone]> = {
  pending: ['Chưa thanh toán', 'amber'],
  partially_paid: ['Thanh toán một phần', 'amber'],
  paid: ['Đã thanh toán', 'green'],
  partially_refunded: ['Hoàn tiền một phần', 'blue'],
  refunded: ['Đã hoàn tiền', 'gray'],
  voided: ['Không cần thanh toán', 'gray'],
}
const fulfillment: Record<string, [string, BadgeTone]> = {
  unfulfilled: ['Chưa giao', 'amber'],
  partially_fulfilled: ['Giao một phần', 'amber'],
  fulfilled: ['Đã gửi hàng', 'green'],
  not_required: ['Không cần giao', 'gray'],
}
const delivery: Record<string, [string, BadgeTone]> = {
  in_transit: ['Đang giao', 'blue'],
  delivered: ['Khách đã nhận', 'green'],
  refused: ['Khách không nhận', 'red'],
}
const returning: Record<string, [string, BadgeTone]> = {
  requested: ['Yêu cầu trả hàng', 'amber'],
  in_progress: ['Đang trả hàng', 'amber'],
  returned: ['Đã trả hàng', 'gray'],
}
const statusLabels = <T extends string>(statuses: ReadonlyArray<T>, badges: typeof financial) =>
  Object.fromEntries(statuses.map((status) => [status, badges[status][0]])) as Record<T, string>

export const financialStatuses = [
  'pending',
  'partially_paid',
  'paid',
  'partially_refunded',
  'refunded',
  'voided',
] as const
export const financialLabels = statusLabels(financialStatuses, financial)
export const fulfillmentStatuses = [
  'unfulfilled',
  'partially_fulfilled',
  'fulfilled',
  'not_required',
] as const
export const fulfillmentLabels = statusLabels(fulfillmentStatuses, fulfillment)
export const deliveryStatuses = ['in_transit', 'delivered', 'refused'] as const
export type DeliveryStatus = (typeof deliveryStatuses)[number]
export const deliveryLabels = statusLabels(deliveryStatuses, delivery)

export const financialBadge = (status: string): StatusBadge =>
  financial[status] ?? [readable(status), 'gray']
export const fulfillmentBadge = (status: string): StatusBadge =>
  fulfillment[status] ?? [readable(status), 'gray']
export const deliveryBadge = (status: string): StatusBadge =>
  delivery[status] ?? [readable(status), 'gray']
/** Nothing for most orders. */
export const returnBadge = (status: string): StatusBadge | undefined =>
  status === 'no_return' ? undefined : (returning[status] ?? [readable(status), 'gray'])

/** What `OrderStatus` shows, in words. */
export function orderStatusNames(order: OrderRow) {
  const { financialStatus, fulfillmentStatus, deliveryStatus, returnStatus } = order
  const shipped = fulfillmentStatus === 'fulfilled' && deliveryStatus !== null
  const [fulfillmentName] = shipped
    ? deliveryBadge(deliveryStatus)
    : fulfillmentBadge(fulfillmentStatus)
  return {
    financial: financialBadge(financialStatus)[0],
    fulfillment: order.cancelledAt ? 'Đã hủy' : fulfillmentName,
    returned: returnBadge(returnStatus)?.[0],
  }
}

export const gateways = ['cash', 'bank_transfer', 'cod', 'card', 'other'] as const
export type Gateway = (typeof gateways)[number]
export const gatewayLabels: Record<Gateway, string> = {
  cash: 'Tiền mặt',
  bank_transfer: 'Chuyển khoản',
  cod: 'Thu hộ (COD)',
  card: 'Thẻ',
  other: 'Khác',
}
const transactionStatuses: Record<string, string> = {
  pending: 'đang chờ',
  success: 'thành công',
  failure: 'thất bại',
}
export const transactionStatusName = (status: string) => transactionStatuses[status] ?? status

export function gatewayName(gateway: string) {
  if (gateway === 'fake') return 'Trực tuyến (thử)'
  const known = gateways.find((name) => name === gateway)
  return known ? gatewayLabels[known] : readable(gateway)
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
/** Also those that only the system gives. */
export function cancelReasonName(reason: string) {
  if (reason === 'unpaid') return 'Quá hạn thanh toán'
  const known = cancelReasons.find((name) => name === reason)
  return known ? cancelReasonLabels[known] : readable(reason)
}
export const cancelReasonLabels: Record<CancelReason, string> = {
  customer: 'Khách đổi ý',
  inventory: 'Hết hàng',
  fraud: 'Nghi ngờ gian lận',
  declined: 'Thanh toán thất bại',
  staff: 'Lỗi của cửa hàng',
  other: 'Khác',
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
  too_small: 'Quá nhỏ',
  too_large: 'Quá lớn',
  changed_mind: 'Khách đổi ý',
  not_as_described: 'Không đúng mô tả',
  wrong_item: 'Giao sai sản phẩm',
  defective: 'Hư hỏng hoặc lỗi',
  other: 'Khác',
}
export function returnReasonName(reason: string) {
  // Only the system gives this one, for a parcel that comes back.
  if (reason === 'refused') return 'Khách không nhận hàng'
  const known = returnReasons.find((name) => name === reason)
  return known ? returnReasonLabels[known] : readable(reason)
}

/** ", từ Shopee, do Lan tạo", to put after the date. */
export const orderOrigin = ({ channel, staff }: Pick<OrderRow, 'channel' | 'staff'>) =>
  (channel ? `, từ ${channel}` : '') + (staff ? `, do ${staff} tạo` : '')

const eventTexts: Record<string, string> = {
  order_placed: 'Khách đặt hàng',
  order_created_in_admin: 'Nhân viên tạo đơn',
  order_confirmed: 'Xác nhận đơn hàng',
  order_sale_pending: 'Chờ thanh toán',
  order_sale_success: 'Đã nhận thanh toán',
  order_sale_failure: 'Thanh toán thất bại',
  order_fulfillment_success: 'Đã gửi hàng',
  order_delivery_in_transit: 'Đang giao trở lại',
  order_delivery_delivered: 'Khách đã nhận hàng',
  order_delivery_refused: 'Khách không nhận hàng',
  order_items_removed: 'Đã bớt sản phẩm',
  order_item_added: 'Đã thêm',
  order_details_changed: 'Đã đổi liên hệ hoặc địa chỉ',
  order_tracking_changed: 'Đã đổi vận đơn',
  order_cancelled: 'Hủy đơn hàng',
  order_return_created: 'Đã tạo phiếu trả hàng',
  order_return_requested: 'Yêu cầu trả hàng',
  order_return_approved: 'Đã duyệt trả hàng',
  order_return_declined: 'Đã từ chối trả hàng',
  order_return_processed: 'Đã nhận hàng trả',
  order_return_closed: 'Đã đóng phiếu trả hàng',
  order_exchange_changed: 'Đã đổi món khách lấy',
  order_exchange_sent: 'Hàng đổi chuyển sang chờ giao',
  order_refund_success: 'Đã hoàn tiền',
  order_refund_failure: 'Khách không nhận được tiền hoàn, cần hoàn lại',
  order_email_sent: 'Đã gửi email',
  order_email_failed: 'Không gửi được email',
}

/** What an email to the customer is about. */
const emailTexts: Record<string, string> = {
  order_placed: 'xác nhận đơn',
  order_sale_success: 'xác nhận đơn',
  order_fulfillment_success: 'báo đã gửi hàng',
  order_return_approved: 'báo duyệt trả hàng',
  order_return_declined: 'báo từ chối trả hàng',
}

/** One line of the timeline, e.g. "Payment received: ₫150,000". */
export function describeEvent({ type, payload }: Order['events'][number]) {
  const text = eventTexts[type] ?? readable(type)
  if (type === 'order_item_added' && payload) {
    return `${text}: ${String(payload.title)} × ${String(payload.quantity)}`
  }
  if (type.startsWith('order_email_') && payload) {
    const about = emailTexts[String(payload.about)]
    return `${text}${about ? ` ${about}` : ''} tới ${String(payload.to)}`
  }
  const detail =
    typeof payload?.amount === 'number'
      ? formatMoney(payload.amount)
      : (payload?.fulfillment ?? payload?.return)
  return typeof detail === 'string' ? `${text}: ${detail}` : text
}

const quoteReasons: Record<string, string> = {
  NOT_FOUND: 'Mã này không tồn tại.',
  NOT_STARTED: 'Khuyến mãi này chưa bắt đầu.',
  EXPIRED: 'Khuyến mãi này đã kết thúc.',
  USAGE_LIMIT: 'Khuyến mãi này đã hết lượt dùng.',
  ALREADY_USED: 'Khách này đã dùng rồi.',
  NOT_FOR_CUSTOMER: 'Khách này không thuộc nhóm được áp dụng.',
  NO_MATCHING_ITEM: 'Không có sản phẩm nào được áp dụng.',
  MINIMUM_NOT_MET: 'Đơn chưa đạt mức tối thiểu.',
  CHOOSE_SHIPPING: 'Chọn phương thức vận chuyển trước.',
  SHIPPING_TOO_BIG: 'Phí của phương thức vận chuyển này vượt mức cho phép.',
  NO_EFFECT: 'Không còn gì để giảm.',
  BETTER_CHOSEN: 'Khuyến mãi khác giảm nhiều hơn và không dùng chung được.',
}
export const quoteReason = (reason: string) => quoteReasons[reason] ?? readable(reason)

/** What a draft order costs right now. */
export const quoteSchema = z.object({
  subtotal: z.number().int(),
  discountTotal: z.number().int(),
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
  inStock: z.boolean(),
})
export type Quote = z.infer<typeof quoteSchema>

export const draftKinds = ['draft', 'abandoned'] as const
export const draftKindLabels: Record<(typeof draftKinds)[number], string> = {
  draft: 'Đơn nháp',
  abandoned: 'Giỏ hàng bỏ dở',
}
export const draftSortKeys = ['updatedAt', 'customer', 'subtotal'] as const
export type DraftSortKey = (typeof draftSortKeys)[number]

export const savedDraftRowSchema = z.object({
  id: z.string(),
  draft: z.boolean(),
  customer: z.string(),
  contact: z.string(),
  channel: z.string().nullable(),
  itemCount: z.number().int(),
  subtotal: z.number().int(),
  updatedAt: z.string(),
})
export type SavedDraftRow = z.infer<typeof savedDraftRowSchema>

export const savedDraftSchema = z.object({
  id: z.string(),
  /** False for a customer's own cart, which staff can copy but not change. */
  draft: z.boolean(),
  customerId: z.number().int().nullable(),
  customerName: z.string(),
  email: z.string(),
  phone: z.string(),
  address: addressSchema.nullable(),
  billingAddress: addressSchema.nullable(),
  channelId: z.number().int().nullable(),
  pickupLocationId: z.number().int().nullable(),
  shippingMethodId: z.number().int().nullable(),
  paymentMethod: z.string(),
  note: z.string(),
  codes: z.array(z.string()),
  lines: z.array(
    z.object({
      variantId: z.number().int(),
      productTitle: z.string(),
      variantTitle: z.string(),
      quantity: z.number().int(),
      imageId: z.string().nullable(),
      properties: z.record(z.string(), z.unknown()).nullable(),
    }),
  ),
})
export type SavedDraft = z.infer<typeof savedDraftSchema>
