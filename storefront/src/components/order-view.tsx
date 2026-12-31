import type { ReactNode } from 'react'

import { formatCountry } from '../lib/format'
import { isPrepaid } from '../lib/payment'
import type { Order } from '../lib/shop'
import { useDates, useMoney, useShop } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { Row, TaxIncluded } from './cart-drawer'
import { CheckIcon } from './icons'
import { Photo } from './photo'

/** What was ordered and what it costs. */
export function OrderItems({ order }: { order: Order }) {
  const { formatMoney, formatFee } = useMoney()
  const { taxName } = useShop().shop
  return (
    <section
      aria-label={m.order_items()}
      className="flex flex-col gap-4 rounded-md bg-tile p-4 md:p-6"
    >
      <ul className="flex flex-col gap-3.5">
        {order.lines.map((line, index) => (
          <li
            // The same product can be there twice.
            key={index}
            className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-3"
          >
            <div className="aspect-4/5 overflow-hidden rounded-sm bg-background">
              <Photo id={line.imageId} alt="" size="thumb" />
            </div>
            <div className="min-w-0 text-sm">
              <p className="line-clamp-3 font-medium">{line.title}</p>
              <p className="text-muted-foreground">
                {[
                  line.variantTitle,
                  m.quantity({ count: line.quantity }),
                  line.returned > 0 && m.order_returned({ count: line.returned }),
                  line.removed > 0 && m.order_removed({ count: line.removed }),
                ]
                  .filter(Boolean)
                  .join('. ')}
              </p>
            </div>
            <p className="text-sm font-medium whitespace-nowrap">
              {formatMoney(line.unitPrice * line.quantity)}
            </p>
          </li>
        ))}
      </ul>
      <dl className="flex flex-col gap-1.5 border-t border-input/40 pt-3">
        <Row name={m.subtotal()} value={formatMoney(order.subtotal)} />
        {order.discountTotal > 0 && (
          <Row name={m.discount()} value={`-${formatMoney(order.discountTotal)}`} />
        )}
        {order.shippingName && <Row name={m.delivery()} value={formatFee(order.shippingTotal)} />}
        {order.taxTotal > 0 && !order.taxIncluded && (
          <Row name={m.tax({ name: taxName })} value={formatMoney(order.taxTotal)} />
        )}
        <Row
          name={m.total()}
          value={formatMoney(order.total)}
          strong={order.currentTotal === order.total}
        />
        <TaxIncluded of={order} />
        {order.currentTotal !== order.total && (
          <>
            <Row name={m.order_total_now()} value={formatMoney(order.currentTotal)} strong />
            {order.due > 0 && <Row name={m.order_due()} value={formatMoney(order.due)} />}
          </>
        )}
      </dl>
    </section>
  )
}

/** Where it goes. Someone who looked the order up doesn't see the name, the phone and the street. */
export function OrderAddress({ address }: { address: Order['address'] }) {
  const { name, phone, lines, country } = address
  if (lines.length === 0) return null
  return (
    <section>
      <h2 className="font-medium">{m.order_deliver_to()}</h2>
      {(name || phone) && <p>{[name, phone].filter(Boolean).join(', ')}</p>}
      <p>{[...lines, country && formatCountry(country)].filter(Boolean).join(', ')}</p>
    </section>
  )
}

const delivered = (order: Order) =>
  order.shipped && order.parcels.every((parcel) => parcel.status === 'delivered')

/** What the shop waits for. */
const awaits = {
  transfer: m.order_awaits_transfer,
  online: m.order_awaits_online,
  processing: m.order_awaits_processing,
}

/** Which of `awaits` it is, if any. */
function awaitedPayment(order: Order): keyof typeof awaits | undefined {
  if (!isPrepaid(order) || order.due === 0) return undefined
  if (order.paymentMethod === 'bank_transfer') return 'transfer'
  return order.processing ? 'processing' : 'online'
}

/** The state of the whole order. */
const states = {
  cancelled: m.order_is_cancelled,
  refused: m.order_is_refused,
  delivered: m.order_is_delivered,
  inTransit: m.order_is_in_transit,
  transfer: m.order_is_transfer,
  online: m.order_is_online,
  processing: m.order_is_processing,
  preparing: m.order_is_preparing,
}

/** "Đơn #1142 đang giao" */
export const orderStateText = (order: Order) => states[orderState(order)]({ number: order.number })

export function orderState(order: Order): keyof typeof states {
  if (order.cancelledAt) return 'cancelled'
  if (order.parcels.length > 0 && order.parcels.every((parcel) => parcel.status === 'refused')) {
    return 'refused'
  }
  if (delivered(order)) return 'delivered'
  if (order.parcels.some((parcel) => parcel.status === 'in_transit')) return 'inTransit'
  return awaitedPayment(order) ?? 'preparing'
}

/** What has happened to the order so far and what comes next. */
export function OrderTimeline({ order }: { order: Order }) {
  const { formatMoney } = useMoney()
  const { formatMoment } = useDates()
  const { parcels } = order
  const prepaid = isPrepaid(order)
  const awaited = awaitedPayment(order)
  const lastParcel = parcels.at(-1)
  return (
    <ol>
      <Event title={m.order_placed()} done last={Boolean(order.cancelledAt)}>
        {formatMoment(order.placedAt)}
      </Event>
      {order.cancelledAt ? (
        <Event title={m.order_cancelled()} done last>
          {formatMoment(order.cancelledAt)}
        </Event>
      ) : (
        <>
          {prepaid && (
            <Event title={awaited ? awaits[awaited]() : m.order_paid()} done={!awaited}>
              {order.due > 0 &&
                (order.payBy
                  ? m.order_pay_by({
                      amount: formatMoney(order.due),
                      by: formatMoment(order.payBy),
                    })
                  : formatMoney(order.due))}
            </Event>
          )}
          {parcels.length === 0 && <Event title={m.order_on_its_way()} />}
          {parcels.map((parcel, index) => (
            <Event
              // Parcels are never taken out of an order.
              key={index}
              done
              title={
                parcel.status === 'refused'
                  ? m.order_refused()
                  : parcels.length > 1
                    ? m.order_sent_parcel({ number: index + 1 })
                    : m.order_sent()
              }
            >
              {formatMoment(parcel.sentAt)}
              {(parcel.carrier || parcel.trackingNumber) && (
                <span className="block break-words">
                  {[
                    parcel.carrier,
                    parcel.trackingNumber && m.order_tracking({ number: parcel.trackingNumber }),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              )}
              {parcel.trackingUrl && (
                <a
                  className="flex min-h-11 w-fit items-center font-medium text-foreground underline underline-offset-2"
                  href={parcel.trackingUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  {m.order_follow_parcel()}
                </a>
              )}
            </Event>
          ))}
          <Event title={m.order_delivered()} done={delivered(order)} last>
            {delivered(order)
              ? lastParcel?.changedAt && formatMoment(lastParcel.changedAt)
              : !prepaid &&
                order.due > 0 &&
                m.order_pay_on_delivery({ amount: formatMoney(order.due) })}
          </Event>
        </>
      )}
    </ol>
  )
}

function Event({
  title,
  done = false,
  last = false,
  children,
}: {
  title: string
  done?: boolean
  last?: boolean
  children?: ReactNode
}) {
  return (
    <li className="flex gap-3.5">
      <div aria-hidden="true" className="flex flex-col items-center">
        <span
          className={`flex size-6 items-center justify-center rounded-full ${done ? 'bg-primary text-primary-foreground' : 'border-2 border-input'}`}
        >
          {done && <CheckIcon width={14} height={14} strokeWidth={3} />}
        </span>
        {!last && <span className={`w-0.5 flex-1 ${done ? 'bg-primary' : 'bg-input/40'}`} />}
      </div>
      <div className={last ? '' : 'pb-5'}>
        <p className={done ? 'font-medium' : 'text-muted-foreground'}>
          {title}
          <span className="sr-only">{done ? m.order_done() : m.order_to_come()}</span>
        </p>
        {children && <p className="text-sm text-muted-foreground">{children}</p>}
      </div>
    </li>
  )
}

/** When it should arrive, counted from the day it was ordered. */
export const useOrderArrival = (order: Order) => useDates().arrival(order, new Date(order.placedAt))
