import { m } from '../paraglide/messages'
import { isPrepaid } from './payment'
import type { Order } from './shop'

/** The state of the whole order. */
const states = {
  cancelled: m.order_is_cancelled,
  refused: m.order_is_refused,
  delivered: m.order_is_delivered,
  partlyDelivered: m.order_is_partly_delivered,
  inTransit: m.order_is_in_transit,
  transfer: m.order_is_transfer,
  online: m.order_is_online,
  processing: m.order_is_processing,
  preparing: m.order_is_preparing,
}

/** The money that the shop waits for, if any. */
export function awaitedPayment(order: Order) {
  if (!isPrepaid(order) || order.due === 0) return undefined
  if (order.paymentMethod === 'bank_transfer') return 'transfer'
  return order.processing ? 'processing' : 'online'
}

export function orderState(order: Order): keyof typeof states {
  const has = (status: string) => order.parcels.some((parcel) => parcel.status === status)
  if (order.cancelledAt) return 'cancelled'
  if (has('in_transit')) return 'inTransit'
  if (has('delivered')) {
    return order.shipped && !has('refused') ? 'delivered' : 'partlyDelivered'
  }
  if (has('refused') && order.shipped) return 'refused'
  return awaitedPayment(order) ?? 'preparing'
}

/** "Đơn #1142 đang giao" */
export const orderStateText = (order: Order) => states[orderState(order)]({ number: order.number })

/** What is still to be sent, unless that is only what they get in exchange. */
export const restOf = ({ shipped, toSend }: Order) => (shipped ? null : toSend)
