import { useEffect, useEffectEvent } from 'react'
import { createPortal } from 'react-dom'

import { formatCount, formatDate } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { formatPhone } from '../../lib/phone'
import { shopRegion } from '../../lib/region'
import { variantName } from '../products/model'
import { addressLines } from '../customers/model'
import { propertyLabel } from './draft'
import { expectedGateway } from './model'
import type { Order } from './model'

/** It goes into the parcel, so it's in the language of the shop's customers. */
const texts = {
  vi: {
    title: 'Phiếu giao hàng',
    order: 'Đơn hàng',
    recipient: 'Người nhận',
    phone: 'Điện thoại',
    product: 'Sản phẩm',
    quantity: 'Số lượng',
    note: 'Ghi chú',
    collect: 'Thu hộ',
    due: 'Khách còn phải trả',
    paid: 'Đã thanh toán',
    property: propertyLabel,
  },
  en: {
    title: 'Packing slip',
    order: 'Order',
    recipient: 'Deliver to',
    phone: 'Phone',
    product: 'Product',
    quantity: 'Quantity',
    note: 'Note',
    collect: 'Cash to collect',
    due: 'Still to pay',
    paid: 'Paid',
    property: (name: string) => name,
  },
}

/** Prints a page for each order when mounted. On screen there's nothing to see. */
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
      {orders.map((order) => (
        <Slip key={order.id} order={order} />
      ))}
    </div>,
    document.body,
  )
}

/** What's still to ship, or everything once it all went out. */
function contents(order: Order) {
  const waiting = new Map<number, number>()
  for (const { lines } of order.fulfillmentOrders) {
    for (const { lineId, remaining } of lines) {
      if (remaining > 0) waiting.set(lineId, (waiting.get(lineId) ?? 0) + remaining)
    }
  }
  return order.lines
    .map((line) => ({
      ...line,
      toPack: waiting.size > 0 ? (waiting.get(line.id) ?? 0) : line.quantity - line.removed,
    }))
    .filter(({ toPack }) => toPack > 0)
}

function Slip({ order }: { order: Order }) {
  const address = order.shippingAddress
  const phone = address?.phone || order.phone
  const { language } = shopRegion().region
  const text = texts[language]
  return (
    <section className="print-sheet text-sm">
      <header className="flex items-start justify-between gap-6 border-b border-current pb-3">
        <div>
          <h1 className="text-xl font-semibold">{text.title}</h1>
          <p>
            {text.order} {order.number}
          </p>
        </div>
        <p>{formatDate(order.createdAt)}</p>
      </header>
      <div className="py-4">
        <h2 className="font-semibold">{text.recipient}</h2>
        {address ? (
          addressLines({ ...address, phone: '' }, language).map((line, index) => (
            <p key={index}>{line}</p>
          ))
        ) : (
          <p>{order.customerName}</p>
        )}
        {phone && (
          <p>
            {text.phone}: {formatPhone(phone)}
          </p>
        )}
      </div>
      <table className="w-full text-left">
        <thead>
          <tr className="border-y border-current">
            <th className="py-1.5 pr-4 font-semibold">{text.product}</th>
            <th className="py-1.5 pr-4 font-semibold">SKU</th>
            <th className="py-1.5 text-right font-semibold">{text.quantity}</th>
          </tr>
        </thead>
        <tbody>
          {contents(order).map((line) => (
            <tr key={line.id} className="border-b border-current/20 align-top">
              <td className="py-1.5 pr-4">
                {variantName(line.title, line.variantTitle)}
                {Object.entries(line.properties ?? {}).map(([key, value]) => (
                  <p key={key}>
                    {text.property(key)}: {String(value)}
                  </p>
                ))}
              </td>
              <td className="py-1.5 pr-4">{line.sku}</td>
              <td className="py-1.5 text-right">{formatCount(line.toPack)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {order.note && (
        <p className="pt-4 whitespace-pre-wrap">
          {text.note}: {order.note}
        </p>
      )}
      <p className="pt-4 text-base font-semibold">
        {order.balance < 0
          ? `${expectedGateway(order) === 'cod' ? text.collect : text.due}: ${formatMoney(-order.balance)}`
          : text.paid}
      </p>
    </section>
  )
}
