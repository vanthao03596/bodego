import { useEffect, useEffectEvent } from 'react'
import { createPortal } from 'react-dom'

import { formatCount, formatDate } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { formatPhone } from '../../lib/phone'
import { shopRegion } from '../../lib/region'
import { m } from '../../lib/text'
import type { PlainMessage } from '../../lib/text'
import { variantName } from '../products/model'
import { addressLines } from '../customers/model'
import { propertyLabel } from './draft'
import { expectedGateway, parcelCount } from './model'
import type { Order } from './model'

/** Prints a page for each parcel when mounted. On screen there's nothing to see. */
export function PackingSlips({
  orders,
  onDone,
}: {
  orders: ReadonlyArray<Order>
  onDone: () => void
}) {
  const done = useEffectEvent(onDone)
  useEffect(() => {
    const listener = () => done()
    window.addEventListener('afterprint', listener)
    const timer = setTimeout(() => window.print())
    return () => {
      clearTimeout(timer)
      window.removeEventListener('afterprint', listener)
    }
  }, [])

  return createPortal(
    <div className="print-sheets">
      {orders.flatMap((order) =>
        sheetsOf(order).map((sheet, index) => (
          <Slip key={`${order.id}-${index}`} order={order} sheet={sheet} />
        )),
      )}
    </div>,
    document.body,
  )
}

interface Sheet {
  /** Which parcel of the order it's for. Null for what needs no shipping. */
  number: number | null
  /** Where it leaves from. */
  location: string
  /** What the customer still has to pay for it. */
  due: number
  /** How much of each line of the order is in it. */
  contents: ReadonlyArray<{ lineId: number; quantity: number }>
}

/** One for each parcel that still waits to be sent, or for all of them once none does. */
function sheetsOf(order: Order): Array<Sheet> {
  const waiting = order.fulfillmentOrders
    .map(({ parcel, location, due, lines }): Sheet => ({
      number: parcel,
      location,
      due,
      contents: lines
        .filter(({ remaining }) => remaining > 0)
        .map(({ lineId, remaining }) => ({ lineId, quantity: remaining })),
    }))
    .filter(({ contents }) => contents.length > 0)
  const sent = order.fulfillments.map(({ parcel, due, lines }): Sheet => {
    const from = order.fulfillmentOrders.find((one) =>
      one.lines.some(({ id }) => id === lines[0].fulfillmentOrderLineId),
    )
    return { number: parcel, location: from?.location ?? '', due, contents: lines }
  })
  const ships = ({ number }: Sheet) => number !== null
  const all = waiting.some(ships) ? waiting : [...sent, ...waiting]
  const parcels = all.filter(ships)
  if (parcels.length === 0) {
    const contents = order.lines.map(({ id, quantity, removed }) => ({
      lineId: id,
      quantity: quantity - removed,
    }))
    return [{ number: null, location: '', due: Math.max(0, -order.balance), contents }]
  }
  // What needs no shipping goes along with the first one.
  const along = all.filter((sheet) => !ships(sheet)).flatMap(({ contents }) => contents)
  return parcels.map((sheet, index) =>
    index === 0 ? { ...sheet, contents: [...sheet.contents, ...along] } : sheet,
  )
}

/** What to collect, when the order is sent in `count` parcels. */
function moneyLabel(order: Order, { due }: Sheet, count: number) {
  const cod = expectedGateway(order) === 'cod'
  if (due === 0) return order.balance < 0 ? m.orders_slip_parcel_free : m.orders_paid
  if (count > 1) return cod ? m.orders_slip_parcel_cash : m.orders_slip_parcel_to_pay
  return cod ? m.orders_cash_to_collect : m.orders_still_to_pay
}

/** It goes into the parcel, so it's in the language of the shop's customers, whoever prints it. */
function Slip({ order, sheet }: { order: Order; sheet: Sheet }) {
  const address = order.shippingAddress
  const phone = address?.phone || order.phone
  const { language } = shopRegion().region
  const say = (message: PlainMessage) => message({}, { locale: language })
  const { number, location, due } = sheet
  const count = parcelCount(order)
  const several = number !== null && count > 1
  const lines = order.lines
    .map((line) => ({
      ...line,
      toPack: sheet.contents
        .filter(({ lineId }) => lineId === line.id)
        .reduce((sum, { quantity }) => sum + quantity, 0),
    }))
    .filter(({ toPack }) => toPack > 0)
  return (
    <section className="print-sheet text-sm">
      <header className="flex items-start justify-between gap-6 border-b border-current pb-3">
        <div>
          <h1 className="text-xl font-semibold">{say(m.orders_packing_slip)}</h1>
          <p>
            {say(m.order)} {order.number}
          </p>
        </div>
        <div className="text-right">
          <p>{formatDate(order.createdAt)}</p>
          {several && (
            <>
              <p className="text-base font-semibold">
                {m.orders_slip_parcel({ number, count }, { locale: language })}
              </p>
              <p>{m.orders_slip_from({ location }, { locale: language })}</p>
            </>
          )}
        </div>
      </header>
      <div className="py-4">
        <h2 className="font-semibold">{say(m.orders_slip_recipient)}</h2>
        {address ? (
          addressLines({ ...address, phone: '' }, language).map((line, index) => (
            <p key={index}>{line}</p>
          ))
        ) : (
          <p>{order.customerName}</p>
        )}
        {phone && (
          <p>
            {say(m.orders_slip_phone)}: {formatPhone(phone)}
          </p>
        )}
      </div>
      <table className="w-full text-left">
        <thead>
          <tr className="border-y border-current">
            <th className="py-1.5 pr-4 font-semibold">{say(m.product)}</th>
            <th className="py-1.5 pr-4 font-semibold">SKU</th>
            <th className="py-1.5 text-right font-semibold">{say(m.quantity)}</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id} className="border-b border-current/20 align-top">
              <td className="py-1.5 pr-4">
                {variantName(line.title, line.variantTitle)}
                {Object.entries(line.properties ?? {}).map(([key, value]) => (
                  <p key={key}>
                    {propertyLabel(key, language)}: {String(value)}
                  </p>
                ))}
              </td>
              <td className="py-1.5 pr-4">{line.sku}</td>
              <td className="py-1.5 text-right">{formatCount(line.toPack)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {several && <p className="pt-2">{say(m.orders_slip_rest_elsewhere)}</p>}
      {order.note && (
        <p className="pt-4 whitespace-pre-wrap">
          {say(m.note)}: {order.note}
        </p>
      )}
      <p className="pt-4 text-base font-semibold">
        {say(moneyLabel(order, sheet, count))}
        {due > 0 && `: ${formatMoney(due)}`}
      </p>
    </section>
  )
}
