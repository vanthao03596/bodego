import { useEffect, useEffectEvent } from 'react'
import { createPortal } from 'react-dom'

import { formatCount, formatDate } from '../../lib/format'
import { formatMoney } from '../../lib/money'
import { formatPhone } from '../../lib/phone'
import { variantName } from '../products/model'
import { addressLines } from '../customers/model'
import { propertyLabel } from './draft'
import { expectedGateway } from './model'
import type { Order } from './model'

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
  return (
    <section className="print-sheet text-sm">
      <header className="flex items-start justify-between gap-6 border-b border-current pb-3">
        <div>
          <h1 className="text-xl font-semibold">Phiếu giao hàng</h1>
          <p>Đơn hàng {order.number}</p>
        </div>
        <p>{formatDate(order.createdAt)}</p>
      </header>
      <div className="py-4">
        <h2 className="font-semibold">Người nhận</h2>
        {address ? (
          addressLines({ ...address, phone: '' }).map((line, index) => <p key={index}>{line}</p>)
        ) : (
          <p>{order.customerName}</p>
        )}
        {phone && <p>Điện thoại: {formatPhone(phone)}</p>}
      </div>
      <table className="w-full text-left">
        <thead>
          <tr className="border-y border-current">
            <th className="py-1.5 pr-4 font-semibold">Sản phẩm</th>
            <th className="py-1.5 pr-4 font-semibold">SKU</th>
            <th className="py-1.5 text-right font-semibold">Số lượng</th>
          </tr>
        </thead>
        <tbody>
          {contents(order).map((line) => (
            <tr key={line.id} className="border-b border-current/20 align-top">
              <td className="py-1.5 pr-4">
                {variantName(line.title, line.variantTitle)}
                {Object.entries(line.properties ?? {}).map(([key, value]) => (
                  <p key={key}>
                    {propertyLabel(key)}: {String(value)}
                  </p>
                ))}
              </td>
              <td className="py-1.5 pr-4">{line.sku}</td>
              <td className="py-1.5 text-right">{formatCount(line.toPack)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {order.note && <p className="pt-4 whitespace-pre-wrap">Ghi chú: {order.note}</p>}
      <p className="pt-4 text-base font-semibold">
        {order.balance < 0
          ? `${expectedGateway(order) === 'cod' ? 'Thu hộ' : 'Khách còn phải trả'}: ${formatMoney(-order.balance)}`
          : 'Đã thanh toán'}
      </p>
    </section>
  )
}
