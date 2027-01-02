import type { ReactNode } from 'react'

import { Button } from '../../../../components/button'
import { AreaLink } from '../../../../components/links'
import { Card, CardHeader } from '../../../../components/ui'
import { counted, formatCount, formatDate } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { variantName } from '../../../../features/products/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { DeliveryBadge } from '../../../../features/orders/badges'
import { propertyLabel } from '../../../../features/orders/draft'
import { discountUpTo, expectedGateway, parcelCount } from '../../../../features/orders/model'
import type { Order } from '../../../../features/orders/model'
import { useCompanies } from '../../../../features/carriers/api'
import { codTooHigh, isStuck, waybillStatus } from '../../../../features/carriers/model'
import { ParcelActions } from './parcel-actions'
import { m } from '../../../../lib/text'

type Part = {
  lineId: number
  quantity: number
  discount: number
  /** Of a parcel: what the customer sent back from it. */
  returned?: number
}

export const unshipped = (order: Order) =>
  order.fulfillmentOrders.filter(({ lines }) => lines.some(({ remaining }) => remaining > 0))

type Shipment = Order['fulfillmentOrders'][number]
function shipmentTitle({ deliveryMethod, location }: Shipment) {
  if (deliveryMethod === 'shipping') return m.orders_to_ship_from({ location })
  if (deliveryMethod === 'pickup') return m.orders_to_be_picked_up_at({ location })
  return m.orders_to_hand_over()
}

/** Every product once for each place it's in: waiting, in a parcel, or taken off the order. */
export function OrderItems({
  order,
  onMove,
  onEditParcel,
  onCancelParcel,
}: {
  order: Order
  /** They are left out for people who can't. */
  onMove?: (shipment: Shipment) => void
  onEditParcel?: (id: number) => void
  onCancelParcel?: (parcel: Order['fulfillments'][number]) => void
}) {
  const placed = new Map<number, number>()
  const partOf = ({ lineId, quantity, returned }: Omit<Part, 'discount'>): Part => {
    const line = order.lines.find(({ id }) => id === lineId)
    const before = placed.get(lineId) ?? 0
    const after = before + quantity
    placed.set(lineId, after)
    const discount = line ? discountUpTo(line, after) - discountUpTo(line, before) : 0
    return { lineId, quantity, discount, returned }
  }

  const removed = order.lines
    .filter((line) => line.removed > 0)
    .map((line) => partOf({ lineId: line.id, quantity: line.removed }))
  const waiting = unshipped(order).map((shipment) => ({
    ...shipment,
    parts: shipment.lines
      .filter(({ remaining }) => remaining > 0)
      .map(({ lineId, remaining }) => partOf({ lineId, quantity: remaining })),
  }))
  const parcels = order.fulfillments.map((parcel) => ({ parcel, parts: parcel.lines.map(partOf) }))
  const rest = order.lines
    .map((line) => ({ lineId: line.id, quantity: line.quantity - (placed.get(line.id) ?? 0) }))
    .filter(({ quantity }) => quantity > 0)
    .map(partOf)

  return (
    <Card>
      <CardHeader title={m.products()} />
      <div className="space-y-4 px-card pt-3 pb-3 text-sm">
        {waiting.map((shipment) => (
          <Group
            key={shipment.id}
            title={shipmentTitle(shipment)}
            action={
              onMove &&
              shipment.movable && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="flush-r"
                  onClick={() => onMove(shipment)}
                >
                  {m.orders_change_location()}
                </Button>
              )
            }
          >
            <ParcelMoney order={order} parcel={shipment} />
            <ComingStock shipment={shipment} />
            <Parts order={order} parts={shipment.parts} />
          </Group>
        ))}
        {parcels.map(({ parcel, parts }) => (
          <Group
            key={parcel.id}
            title={m.orders_parcel_name({ name: parcel.name })}
            detail={<ParcelDetail parcel={parcel} />}
            badge={<DeliveryBadge status={parcel.deliveryStatus} />}
            action={
              onEditParcel &&
              onCancelParcel && (
                <ParcelActions
                  order={order}
                  parcel={parcel}
                  onEdit={() => onEditParcel(parcel.id)}
                  onCancel={() => onCancelParcel(parcel)}
                />
              )
            }
          >
            {parcel.waybill && <WaybillLine {...parcel.waybill} />}
            <ParcelMoney order={order} parcel={parcel} status={parcel.deliveryStatus} />
            {parcel.waybill && parcel.deliveryStatus === 'in_transit' && (
              <OutOfDate order={order} waybill={parcel.waybill} />
            )}
            <Parts order={order} parts={parts} />
          </Group>
        ))}
        {rest.length > 0 && (
          <Group title={order.cancelledAt ? m.cancelled() : m.no_shipping_needed()}>
            <Parts order={order} parts={rest} />
          </Group>
        )}
        {removed.length > 0 && (
          <Group title={m.orders_removed_from_order()}>
            <Parts order={order} parts={removed} />
          </Group>
        )}
      </div>
    </Card>
  )
}

/** Which of the order's parcels it is, and what to collect for it. Nothing when it's the only one. */
function ParcelMoney({
  order,
  parcel: { parcel: number, due },
  status = 'waiting',
}: {
  order: Order
  parcel: { parcel: number | null; due: number }
  status?: string
}) {
  const count = parcelCount(order)
  if (number === null || count < 2) return null
  const arrived = ['delivered', 'refused'].includes(status)
  const asks = order.balance < 0 && expectedGateway(order) === 'cod' && !arrived
  const amount = formatMoney(due)
  return (
    <p className="pt-2 text-muted-foreground">
      {status === 'delivered' && due > 0
        ? m.orders_parcel_not_paid({ number, count, amount })
        : asks && due > 0
          ? m.orders_parcel_to_collect({ number, count, amount })
          : asks
            ? m.orders_parcel_free({ number, count })
            : m.orders_slip_parcel({ number, count })}
    </p>
  )
}

/** What is on its way to where the products ship from, and what won't come. They can't leave there without it. */
export function ComingStock({ shipment: { location, coming } }: { shipment: Shipment }) {
  return coming.map(({ transferId, from, quantity, missing }) => (
    <p key={transferId} className="pt-2 text-sm text-warning">
      {quantity > 0 && m.orders_waits_for_stock({ count: counted(quantity), from })}{' '}
      {missing > 0 && m.orders_stock_wont_come({ count: counted(missing), from, location })}{' '}
      <AreaLink
        needs="inventory.view"
        to="/transfers/$transferId"
        params={{ transferId }}
        className="underline underline-offset-2"
      >
        {m.transfers_transfer_id({ id: transferId })}
      </AreaLink>
    </p>
  ))
}

type Parcel = Order['fulfillments'][number]

function ParcelDetail({
  parcel: { createdAt, carrier, trackingNumber, waybill },
}: {
  parcel: Parcel
}) {
  const companyOf = useCompanies()
  const sent = formatDate(createdAt)
  const tracking = waybill && companyOf(waybill.carrier).tracking
  // Parcels of a test account aren't on the carrier's page.
  if (!tracking || waybill.test) {
    return [sent, [carrier, trackingNumber].filter(Boolean).join(' ')].filter(Boolean).join(', ')
  }
  return (
    <>
      {sent}, {carrier}{' '}
      <a
        className="text-foreground underline underline-offset-2"
        href={tracking + encodeURIComponent(waybill.code)}
        target="_blank"
        rel="noreferrer"
      >
        {trackingNumber}
      </a>
    </>
  )
}

type Waybill = NonNullable<Parcel['waybill']>

/** Where its carrier says that a parcel is, and the money that goes with it. */
function WaybillLine({ carrier, status, test, cod, fee, expectedAt }: Waybill) {
  const { name } = useCompanies()(carrier)
  const arrived = ['delivered', 'returned'].includes(status)
  return (
    <p className="pt-2 text-muted-foreground">
      <span className={isStuck(status) ? 'font-medium text-danger' : 'text-foreground'}>
        {name}: {waybillStatus(status)}
      </span>
      {[
        '',
        test && m.carrier_test_waybill(),
        !arrived && expectedAt && m.carrier_arrives_on({ date: formatDate(expectedAt) }),
        cod > 0 && m.carrier_collects({ amount: formatMoney(cod) }),
        m.carrier_costs({ amount: formatMoney(fee) }),
      ]
        .filter((part) => part !== false && part !== null)
        .join(', ')}
    </p>
  )
}

/** What the courier doesn't know: the order has changed since the waybill was made. */
function OutOfDate({ order, waybill }: { order: Order; waybill: Waybill }) {
  const { name: carrier } = useCompanies()(waybill.carrier)
  const money = waybill.cod > 0 && codTooHigh(order)
  return (
    <>
      {money && (
        <p className="pt-1 text-warning">
          {money.owed > 0
            ? m.carrier_collects_more_than_owed({
                carrier,
                cod: formatMoney(money.cod),
                owed: formatMoney(money.owed),
              })
            : m.carrier_collects_though_paid({ carrier, cod: formatMoney(money.cod) })}
        </p>
      )}
      {waybill.addressChanged && (
        <p className="pt-1 text-warning">{m.carrier_has_the_old_address({ carrier })}</p>
      )}
    </>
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
  detail?: ReactNode
  action?: ReactNode
  children: ReactNode
}) {
  return (
    <section>
      <div className="flex min-h-control flex-wrap items-center gap-x-3 gap-y-1 border-b border-border pb-1.5">
        <h3 className="font-medium">{title}</h3>
        {badge}
        {detail && <p className="text-muted-foreground">{detail}</p>}
        {action && <span className="ml-auto">{action}</span>}
      </div>
      {children}
    </section>
  )
}

function Parts({ order, parts }: { order: Order; parts: ReadonlyArray<Part> }) {
  return (
    <ul className="divide-y divide-divider">
      {parts.map((part, index) => {
        const line = order.lines.find(({ id }) => id === part.lineId)
        return (
          line && (
            <Item
              key={`${part.lineId}-${index}`}
              line={line}
              part={part}
              costs={order.profit !== null}
            />
          )
        )
      })}
    </ul>
  )
}

function Item({
  line,
  part: { quantity, discount, returned = 0 },
  costs,
}: {
  line: Order['lines'][number]
  part: Part
  /** Whether this person may see them. */
  costs: boolean
}) {
  const name = variantName(line.title, line.variantTitle)
  return (
    <li className="flex items-start gap-3 py-3">
      <Thumbnail imageId={line.imageId} />
      <div className="min-w-0 flex-1">
        {line.productId === null ? (
          <p className="font-medium">{name}</p>
        ) : (
          <AreaLink
            needs="products.view"
            to="/products/$productId"
            params={{ productId: line.productId }}
            className="font-medium hover:underline"
          >
            {name}
          </AreaLink>
        )}
        {line.sku && <p className="text-muted-foreground">SKU {line.sku}</p>}
        {costs && (
          <p className="text-muted-foreground">
            {line.unitCost === null
              ? m.orders_no_cost_yet()
              : m.cost_amount({ amount: formatMoney(line.unitCost) })}
          </p>
        )}
        {Object.entries(line.properties ?? {}).map(([key, value]) => (
          <p key={key} className="text-muted-foreground">
            {propertyLabel(key)}: {String(value)}
          </p>
        ))}
        {returned > 0 && (
          <p className="text-warning">{m.orders_count_returned({ count: counted(returned) })}</p>
        )}
      </div>
      <div className="shrink-0 text-right tabular-nums">
        <p>{formatMoney(line.unitPrice * quantity)}</p>
        <p className="text-muted-foreground">
          {formatMoney(line.unitPrice)} × {formatCount(quantity)}
        </p>
        {discount > 0 && (
          <p className="text-muted-foreground">
            {m.orders_reduced_by({ amount: formatMoney(discount) })}
          </p>
        )}
      </div>
    </li>
  )
}
