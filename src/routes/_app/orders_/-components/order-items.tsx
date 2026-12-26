import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'

import { Card, CardHeader } from '../../../../components/ui'
import { formatCount, formatDate } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { variantName } from '../../../../features/products/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { DeliveryBadge } from '../../../../features/orders/badges'
import { propertyLabel } from '../../../../features/orders/draft'
import type { Order } from '../../../../features/orders/model'
import { ParcelActions } from './parcel-actions'

type Part = { lineId: number; quantity: number }

export const unshipped = (order: Order) =>
  order.fulfillmentOrders.filter(({ lines }) => lines.some(({ remaining }) => remaining > 0))

function shipmentTitle({ deliveryMethod, location }: Order['fulfillmentOrders'][number]) {
  if (deliveryMethod === 'shipping') return `Chờ giao từ ${location}`
  if (deliveryMethod === 'pickup') return `Chờ khách nhận tại ${location}`
  return 'Chờ giao cho khách'
}

/** Every product once for each place it's in: waiting, in a parcel, or taken off the order. */
export function OrderItems({
  order,
  onEditParcel,
}: {
  order: Order
  /** Left out for people who can't. */
  onEditParcel?: (id: number) => void
}) {
  const waiting = unshipped(order).map((shipment) => ({
    ...shipment,
    parts: shipment.lines
      .filter(({ remaining }) => remaining > 0)
      .map(({ lineId, remaining }) => ({ lineId, quantity: remaining })),
  }))
  const removed = order.lines
    .filter((line) => line.removed > 0)
    .map((line) => ({ lineId: line.id, quantity: line.removed }))

  const placed = new Map<number, number>()
  for (const { lineId, quantity } of [
    ...waiting.flatMap(({ parts }) => parts),
    ...order.fulfillments.flatMap(({ lines }) => lines),
    ...removed,
  ]) {
    placed.set(lineId, (placed.get(lineId) ?? 0) + quantity)
  }
  const rest = order.lines
    .map((line) => ({ lineId: line.id, quantity: line.quantity - (placed.get(line.id) ?? 0) }))
    .filter(({ quantity }) => quantity > 0)

  return (
    <Card>
      <CardHeader title="Sản phẩm" />
      <div className="space-y-4 px-5 pt-3 pb-3 text-sm">
        {waiting.map((shipment) => (
          <Group key={shipment.id} title={shipmentTitle(shipment)}>
            <Parts order={order} parts={shipment.parts} />
          </Group>
        ))}
        {order.fulfillments.map((parcel) => (
          <Group
            key={parcel.id}
            title={`Kiện hàng ${parcel.name}`}
            detail={[
              formatDate(parcel.createdAt),
              [parcel.carrier, parcel.trackingNumber].filter(Boolean).join(' '),
            ]
              .filter(Boolean)
              .join(', ')}
            badge={<DeliveryBadge status={parcel.deliveryStatus} />}
            action={
              onEditParcel && (
                <ParcelActions
                  order={order}
                  parcel={parcel}
                  onEdit={() => onEditParcel(parcel.id)}
                />
              )
            }
          >
            <Parts order={order} parts={parcel.lines} />
          </Group>
        ))}
        {rest.length > 0 && (
          <Group title={order.cancelledAt ? 'Đã hủy' : 'Không cần giao'}>
            <Parts order={order} parts={rest} />
          </Group>
        )}
        {removed.length > 0 && (
          <Group title="Đã bớt khỏi đơn">
            <Parts order={order} parts={removed} />
          </Group>
        )}
      </div>
    </Card>
  )
}

function Group({
  title,
  badge,
  detail,
  action,
  children,
}: {
  title: string
  badge?: ReactNode
  detail?: string
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section>
      <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 border-b border-gray-200 pb-1.5 dark:border-gray-800">
        <h3 className="font-medium">{title}</h3>
        {badge}
        {detail && <p className="text-gray-600 dark:text-gray-400">{detail}</p>}
        {action && <span className="ml-auto">{action}</span>}
      </div>
      {children}
    </section>
  )
}

function Parts({ order, parts }: { order: Order; parts: ReadonlyArray<Part> }) {
  return (
    <ul className="divide-y divide-gray-100 dark:divide-gray-800">
      {parts.map(({ lineId, quantity }, index) => {
        const line = order.lines.find(({ id }) => id === lineId)
        return line && <Item key={`${lineId}-${index}`} line={line} quantity={quantity} />
      })}
    </ul>
  )
}

function Item({ line, quantity }: { line: Order['lines'][number]; quantity: number }) {
  const name = variantName(line.title, line.variantTitle)
  return (
    <li className="flex items-start gap-3 py-3">
      <Thumbnail imageId={line.imageId} />
      <div className="min-w-0 flex-1">
        {line.productId === null ? (
          <p className="font-medium">{name}</p>
        ) : (
          <Link
            to="/products/$productId"
            params={{ productId: line.productId }}
            className="font-medium hover:underline"
          >
            {name}
          </Link>
        )}
        {line.sku && <p className="text-gray-600 dark:text-gray-400">SKU {line.sku}</p>}
        {Object.entries(line.properties ?? {}).map(([key, value]) => (
          <p key={key} className="text-gray-600 dark:text-gray-400">
            {propertyLabel(key)}: {String(value)}
          </p>
        ))}
        {line.returned > 0 && (
          <p className="text-amber-800 dark:text-amber-300">
            Khách đã trả {formatCount(line.returned)}
          </p>
        )}
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <p>{formatMoney(line.unitPrice * quantity)}</p>
        <p className="text-gray-600 dark:text-gray-400">
          {formatMoney(line.unitPrice)} × {formatCount(quantity)}
        </p>
      </div>
    </li>
  )
}
