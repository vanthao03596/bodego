import type { Order } from '../orders/model'
import { readable } from '../../lib/format'
import { m } from '../../lib/text'

/** What the customer may do before they pay the courier. The words are GHN's. */
export const inspections = ['CHOXEMHANGKHONGTHU', 'CHOTHUHANG', 'KHONGCHOXEMHANG'] as const
export type Inspection = (typeof inspections)[number]
export const inspectionLabels: Record<Inspection, string> = {
  CHOXEMHANGKHONGTHU: m.ghn_look_only(),
  CHOTHUHANG: m.ghn_try_on(),
  KHONGCHOXEMHANG: m.ghn_no_looking(),
}

/** The most that GHN takes. */
export const MAX_WEIGHT = 50_000
export const MAX_SIZE = 200
export const MAX_COD = 50_000_000
export const MAX_INSURANCE = 5_000_000

const statuses: Record<string, string> = {
  ready_to_pick: m.ghn_status_waiting_for_pickup(),
  picking: m.ghn_status_picking_up(),
  money_collect_picking: m.ghn_status_picking_up(),
  picked: m.ghn_status_moving(),
  storing: m.ghn_status_moving(),
  sorting: m.ghn_status_moving(),
  transporting: m.ghn_status_moving(),
  delivering: m.ghn_status_delivering(),
  money_collect_delivering: m.ghn_status_delivering(),
  delivered: m.ghn_status_delivered(),
  delivery_fail: m.ghn_status_tries_again(),
  waiting_to_return: m.ghn_status_about_to_return(),
  return: m.ghn_status_returning(),
  return_transporting: m.ghn_status_returning(),
  return_sorting: m.ghn_status_returning(),
  returning: m.ghn_status_returning(),
  return_fail: m.ghn_status_return_failed(),
  returned: m.ghn_status_returned(),
  exception: m.ghn_status_exception(),
  damage: m.ghn_status_damaged(),
  lost: m.ghn_status_lost(),
  scrap: m.ghn_status_destroyed(),
}
/** Where a parcel is, also in a word that this app doesn't know yet. */
export const ghnStatus = (status: string) => statuses[status] ?? readable(status)

/** Whether someone has to call GHN about it. */
export const isStuck = (status: string) =>
  ['exception', 'damage', 'lost', 'scrap', 'return_fail'].includes(status)

/** Where anyone can follow a parcel. Those of a test account aren't there. */
export const trackingUrl = (code: string) =>
  `https://donhang.ghn.vn/?order_code=${encodeURIComponent(code)}`

/**
 * What the courier of the next parcel still has to collect: what the customer owes, without what
 * the couriers of other parcels bring, whether staff have recorded that money yet or not.
 */
export function codLeft(order: Order) {
  if (!order.transactions.some(({ gateway }) => gateway === 'cod')) return 0
  const owed = Math.max(0, -order.balance)
  const recorded = order.transactions
    .filter(({ kind, status, gateway }) => {
      return kind === 'sale' && status === 'success' && gateway === 'cod'
    })
    .reduce((sum, { amount }) => sum + amount, 0)
  const elsewhere = order.fulfillments
    .filter(({ deliveryStatus }) => deliveryStatus !== 'refused')
    .reduce((sum, { waybill }) => sum + (waybill?.cod ?? 0), 0)
  return Math.min(owed, MAX_COD, Math.max(0, owed - Math.max(0, elsewhere - recorded)))
}
