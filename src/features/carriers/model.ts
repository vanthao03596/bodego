import type { Order } from '../orders/model'
import { readable } from '../../lib/format'
import { m } from '../../lib/text'

/** What the customer may do before they pay the courier. The words are GHN's. */
export const inspections = ['CHOXEMHANGKHONGTHU', 'CHOTHUHANG', 'KHONGCHOXEMHANG'] as const
export type Inspection = (typeof inspections)[number]

/** By land or by plane. */
export const transports = ['road', 'fly'] as const
export type Transport = (typeof transports)[number]
export const transportLabels: Record<Transport, string> = {
  road: m.carrier_by_road(),
  fly: m.carrier_by_air(),
}

/** The companies that can pick parcels up for the shop. */
export const carriers = ['ghn', 'ghtk'] as const
export type Carrier = (typeof carriers)[number]

interface Company {
  /** What people say, and what parcels say. */
  name: string
  fullName: string
  /** Where people get a token, and how. */
  developers: string
  whatConnectingNeeds: string
  whereToFindToken: string
  /** It wants to know whose token it is. */
  hasShopCode: boolean
  /** It wants to know how big a parcel is. */
  asksForSize: boolean
  /** The shop chooses how a parcel travels. */
  asksForTransport: boolean
  inspections: ReadonlyArray<Inspection>
  /** What it pays at most for a lost parcel, and the least that the shop has to declare. */
  insurance: { min: number; max: number }
  labelSizes: ReadonlyArray<LabelSize>
  /** Where anyone can follow a parcel, before its code. Those of a test account aren't there. */
  tracking: string
}

export type LabelSize = 'a5' | 'a6' | '80x80' | '52x70'

export const companies: Record<Carrier, Company> = {
  ghn: {
    name: 'GHN',
    fullName: m.ghn_name(),
    developers: 'https://developer.ghn.vn',
    whatConnectingNeeds: m.ghn_what_connecting_needs(),
    whereToFindToken: m.ghn_where_to_find_token(),
    hasShopCode: false,
    asksForSize: true,
    asksForTransport: false,
    inspections,
    insurance: { min: 0, max: 5_000_000 },
    labelSizes: ['a5', '80x80', '52x70'],
    tracking: 'https://donhang.ghn.vn/?order_code=',
  },
  ghtk: {
    name: 'GHTK',
    fullName: m.ghtk_name(),
    developers: 'https://khachhang.giaohangtietkiem.vn/web/thong-tin-shop/cau-hinh-api',
    whatConnectingNeeds: m.ghtk_what_connecting_needs(),
    whereToFindToken: m.ghtk_where_to_find_token(),
    hasShopCode: true,
    asksForSize: false,
    asksForTransport: true,
    // It has no word for trying products on.
    inspections: ['CHOXEMHANGKHONGTHU', 'KHONGCHOXEMHANG'],
    insurance: { min: 1, max: 100_000_000 },
    labelSizes: ['a6', 'a5'],
    tracking: 'https://i.ghtk.vn/',
  },
}
export const inspectionLabels: Record<Inspection, string> = {
  CHOXEMHANGKHONGTHU: m.carrier_look_only(),
  CHOTHUHANG: m.carrier_try_on(),
  KHONGCHOXEMHANG: m.carrier_no_looking(),
}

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

export const trackingUrl = (carrier: Carrier, code: string) =>
  companies[carrier].tracking + encodeURIComponent(code)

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
