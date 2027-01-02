import type { ReactNode } from 'react'

import { formatCountry } from '../lib/format'
import { awaitedPayment, orderState, restOf } from '../lib/order-state'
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

/** What the shop waits for. */
const awaits = {
  transfer: m.order_awaits_transfer,
  online: m.order_awaits_online,
  processing: m.order_awaits_processing,
}

/** What has happened to the order so far and what comes next. */
export function OrderTimeline({ order }: { order: Order }) {
  const { formatMoney } = useMoney()
  const { formatMoment } = useDates()
  const { parcels } = order
  const prepaid = isPrepaid(order)
  const awaited = awaitedPayment(order)
  const delivered = orderState(order) === 'delivered'
  const rest = restOf(order)
  const several = parcels.length + (rest ? 1 : 0) > 1
  // Nothing more will arrive, and not all of it did.
  const missed =
    parcels.length > 0 &&
    !rest &&
    !delivered &&
    parcels.every(({ status }) => status !== 'in_transit')
  const lastArrival = parcels
    .map(({ changedAt }) => changedAt ?? '')
    .toSorted()
    .at(-1)
  const payOnDelivery = (due: number) =>
    !prepaid && due > 0 && m.order_pay_on_delivery({ amount: formatMoney(due) })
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
              last={missed && index === parcels.length - 1}
              title={parcelTitle(parcel, several)}
            >
              {formatMoment((parcel.status === 'delivered' && parcel.changedAt) || parcel.sentAt)}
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
              {several && <Contents lines={order.lines} items={parcel.items} />}
              {several && parcel.status === 'in_transit' && payOnDelivery(parcel.due)}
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
          {rest && (
            <Event title={m.order_preparing_rest()}>
              <Contents lines={order.lines} items={rest.items} />
              {payOnDelivery(rest.due)}
            </Event>
          )}
          {!missed && (
            <Event title={m.order_delivered()} done={delivered} last>
              {delivered
                ? lastArrival && formatMoment(lastArrival)
                : !several && payOnDelivery(order.due)}
            </Event>
          )}
        </>
      )}
    </ol>
  )
}

/** With its number when there are others. */
function parcelTitle({ status, number }: Order['parcels'][number], several: boolean) {
  if (several && number > 0) {
    if (status === 'refused') return m.order_refused_parcel({ number })
    return status === 'delivered'
      ? m.order_delivered_parcel({ number })
      : m.order_sent_parcel({ number })
  }
  return status === 'refused' ? m.order_refused() : m.order_sent()
}

/** What is in one of several parcels. */
function Contents({
  lines,
  items,
}: {
  lines: Order['lines']
  items: Order['parcels'][number]['items']
}) {
  return items.map(({ line, quantity }) => (
    <span key={line} className="block text-foreground">
      {[lines[line]?.title, lines[line]?.variantTitle].filter(Boolean).join(', ')} × {quantity}
    </span>
  ))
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
