import { z } from 'zod'

import type { Order } from '../orders/model'
import { readable } from '../../lib/format'
import { m } from '../../lib/text'

/** What the customer may do before they pay the courier. The words are GHN's, for every carrier. */
export const inspections = ['CHOXEMHANGKHONGTHU', 'CHOTHUHANG', 'KHONGCHOXEMHANG'] as const
export type Inspection = (typeof inspections)[number]

/** By land or by plane. */
export const transports = ['road', 'fly'] as const
export type Transport = (typeof transports)[number]
export const transportLabels: Record<Transport, string> = {
  road: m.carrier_by_road(),
  fly: m.carrier_by_air(),
}

export const inspectionLabels: Record<Inspection, string> = {
  CHOXEMHANGKHONGTHU: m.carrier_look_only(),
  CHOTHUHANG: m.carrier_try_on(),
  KHONGCHOXEMHANG: m.carrier_no_looking(),
}

/** What a carrier says about itself. Another one is added in the API, in `cmd/api/main.go`. */
export const companySchema = z.object({
  id: z.string(),
  /** What people say, and what parcels say. */
  name: z.string(),
  fullName: z.string(),
  /** Where people get a token, and how. */
  accountPage: z.string(),
  whatItNeeds: z.string(),
  whereToFindToken: z.string(),
  /** It wants to know whose token it is. */
  needsShopCode: z.boolean(),
  /** It wants to know how big a parcel is. */
  asksForSize: z.boolean(),
  /** The shop chooses how a parcel travels. */
  asksForTransport: z.boolean(),
  /** One or more. The first is what the shop starts with. */
  inspections: z.array(z.enum(inspections)).nonempty(),
  /** What it pays at most for a lost parcel, and the least that the shop has to declare. */
  insurance: z.object({ min: z.number().int(), max: z.number().int() }),
  /** The paper that it has labels for, such as "a5" or "80x80", in millimeters. */
  labelSizes: z.array(z.string()),
  /** Where anyone can follow a parcel, before its code. Empty without such a page. */
  tracking: z.string(),
})
export type Company = z.infer<typeof companySchema>

/** A label's size as people buy the paper: "A5", "80 × 80 mm". */
export const sizeName = (size: string) =>
  /^\d+x\d+$/.test(size) ? `${size.replace('x', ' × ')} mm` : size.toUpperCase()

/** The most that carriers take. */
export const MAX_WEIGHT = 50_000
export const MAX_SIZE = 200
export const MAX_COD = 50_000_000

const statuses: Record<string, string> = {
  ready_to_pick: m.carrier_status_waiting_for_pickup(),
  picking: m.carrier_status_picking_up(),
  money_collect_picking: m.carrier_status_picking_up(),
  picked: m.carrier_status_moving(),
  storing: m.carrier_status_moving(),
  sorting: m.carrier_status_moving(),
  transporting: m.carrier_status_moving(),
  delivering: m.carrier_status_delivering(),
  money_collect_delivering: m.carrier_status_delivering(),
  delivered: m.carrier_status_delivered(),
  delivery_fail: m.carrier_status_tries_again(),
  waiting_to_return: m.carrier_status_about_to_return(),
  return: m.carrier_status_returning(),
  return_transporting: m.carrier_status_returning(),
  return_sorting: m.carrier_status_returning(),
  returning: m.carrier_status_returning(),
  return_fail: m.carrier_status_return_failed(),
  returned: m.carrier_status_returned(),
  exception: m.carrier_status_exception(),
  damage: m.carrier_status_damaged(),
  lost: m.carrier_status_lost(),
  scrap: m.carrier_status_destroyed(),
  compensated: m.carrier_status_compensated(),
}
/** Where a parcel is, also in a word that this app doesn't know yet. */
export const waybillStatus = (status: string) => statuses[status] ?? readable(status)

/** Whether someone has to call the carrier about it. */
export const isStuck = (status: string) =>
  ['exception', 'damage', 'lost', 'scrap', 'return_fail', 'compensated'].includes(status)

/** What couriers collect for the parcels with one of these statuses. */
const codOf = (order: Order, ...statuses: Array<string>) =>
  order.fulfillments
    .filter(({ deliveryStatus }) => statuses.includes(deliveryStatus))
    .reduce((sum, { waybill }) => sum + (waybill?.cod ?? 0), 0)

const recordedCod = (order: Order) =>
  order.transactions
    .filter(({ kind, status, gateway }) => {
      return kind === 'sale' && status === 'success' && gateway === 'cod'
    })
    .reduce((sum, { amount }) => sum + amount, 0)

/**
 * What the courier of the next parcel still has to collect: what the customer owes, without what
 * the couriers of other parcels bring, whether staff have recorded that money yet or not.
 */
export function codLeft(order: Order) {
  if (!order.transactions.some(({ gateway }) => gateway === 'cod')) return 0
  const owed = Math.max(0, -order.balance)
  const elsewhere = codOf(order, 'in_transit', 'delivered')
  return Math.min(owed, MAX_COD, Math.max(0, owed - Math.max(0, elsewhere - recordedCod(order))))
}

/**
 * What couriers are about to collect and what the customer still owes them, if that's less:
 * they paid another way in the meantime, or the order got cheaper. Nobody tells the carrier.
 */
export function codTooHigh(order: Order) {
  const cod = codOf(order, 'in_transit')
  const waiting = Math.max(0, codOf(order, 'delivered') - recordedCod(order))
  const owed = Math.max(0, -order.balance - waiting)
  return cod > owed ? { cod, owed } : null
}
