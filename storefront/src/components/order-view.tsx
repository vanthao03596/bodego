import type { ReactNode } from 'react'

import { formatPhone } from '../lib/format'
import type { Order } from '../lib/shop'
import { useDates, useMoney } from '../lib/use-shop'
import { Row, TaxIncluded } from './cart-drawer'
import { CheckIcon } from './icons'
import { Photo } from './photo'

/** What was ordered and what it costs. */
export function OrderItems({ order }: { order: Order }) {
  const { formatMoney, formatFee } = useMoney()
  return (
    <section aria-label="Đơn hàng" className="flex flex-col gap-4 rounded-md bg-tile p-4 md:p-6">
      <ul className="flex flex-col gap-3.5">
        {order.lines.map((line, index) => (
          <li
            // The same product can be there twice.
            key={index}
            className="grid grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-3"
          >
            <div className="aspect-[5/6] overflow-hidden rounded-sm bg-white">
              <Photo id={line.imageId} alt="" />
            </div>
            <div className="min-w-0 text-sm">
              <p className="font-semibold break-words">{line.title}</p>
              <p className="text-muted-foreground">
                {[
                  line.variantTitle,
                  `Số lượng ${line.quantity}`,
                  line.returned > 0 && `Đã trả lại ${line.returned}`,
                  line.removed > 0 && `Đã bỏ ${line.removed}`,
                ]
                  .filter(Boolean)
                  .join('. ')}
              </p>
            </div>
            <p className="text-sm font-semibold whitespace-nowrap">
              {formatMoney(line.unitPrice * line.quantity)}
            </p>
          </li>
        ))}
      </ul>
      <dl className="flex flex-col gap-1.5 border-t border-gray-300 pt-3">
        <Row name="Tiền hàng" value={formatMoney(order.subtotal)} />
        {order.discountTotal > 0 && (
          <Row name="Giảm giá" value={`-${formatMoney(order.discountTotal)}`} />
        )}
        {order.shippingName && <Row name="Phí ship" value={formatFee(order.shippingTotal)} />}
        {order.taxTotal > 0 && !order.taxIncluded && (
          <Row name="Thuế VAT" value={formatMoney(order.taxTotal)} />
        )}
        <Row
          name="Tổng cộng"
          value={formatMoney(order.total)}
          strong={order.currentTotal === order.total}
        />
        <TaxIncluded of={order} />
        {order.currentTotal !== order.total && (
          <>
            <Row name="Sau khi thay đổi" value={formatMoney(order.currentTotal)} strong />
            {order.due > 0 && <Row name="Còn phải trả" value={formatMoney(order.due)} />}
          </>
        )}
      </dl>
    </section>
  )
}

/** Where it goes. Someone who looked the order up only sees the ward and the city. */
export function OrderAddress({ address }: { address: Order['address'] }) {
  const who = [`${address.last_name} ${address.first_name}`.trim(), formatPhone(address.phone)]
  const where = [address.address1, address.ward, address.city].filter(Boolean)
  if (where.length === 0) return null
  return (
    <section>
      <h2 className="font-semibold">Giao đến</h2>
      {who.some(Boolean) && <p>{who.filter(Boolean).join(', ')}</p>}
      <p>{where.join(', ')}</p>
    </section>
  )
}

const inTransit = (order: Order) => order.parcels.some((parcel) => parcel.status === 'in_transit')
const delivered = (order: Order) =>
  order.shipped && order.parcels.every((parcel) => parcel.status === 'delivered')

export function orderState(order: Order) {
  if (order.cancelledAt) return 'đã huỷ'
  if (order.parcels.length > 0 && order.parcels.every((parcel) => parcel.status === 'refused')) {
    return 'giao không thành công'
  }
  if (delivered(order)) return 'đã giao'
  if (inTransit(order)) return 'đang giao'
  if (order.paymentMethod === 'bank_transfer' && order.due > 0) return 'đang chờ chuyển khoản'
  return 'đang được chuẩn bị'
}

/** What has happened to the order so far and what comes next. */
export function OrderTimeline({ order }: { order: Order }) {
  const { formatMoney } = useMoney()
  const { formatMoment } = useDates()
  const { parcels } = order
  const prepaid = order.paymentMethod === 'bank_transfer'
  const lastParcel = parcels.at(-1)
  return (
    <ol>
      <Event title="Đã đặt hàng" done last={Boolean(order.cancelledAt)}>
        {formatMoment(order.placedAt)}
      </Event>
      {order.cancelledAt ? (
        <Event title="Đã huỷ" done last>
          {formatMoment(order.cancelledAt)}
        </Event>
      ) : (
        <>
          {prepaid && (
            <Event
              title={order.due > 0 ? 'Chờ chuyển khoản' : 'Shop đã nhận tiền'}
              done={order.due === 0}
            >
              {order.due > 0 &&
                `${formatMoney(order.due)}${order.payBy ? `, trước ${formatMoment(order.payBy)}` : ''}`}
            </Event>
          )}
          {parcels.length === 0 && <Event title="Đang giao" />}
          {parcels.map((parcel, index) => (
            <Event
              // Parcels are never taken out of an order.
              key={index}
              done
              title={
                parcel.status === 'refused'
                  ? 'Giao không thành công'
                  : parcels.length > 1
                    ? `Đã gửi kiện ${index + 1}`
                    : 'Đã gửi hàng'
              }
            >
              {formatMoment(parcel.sentAt)}
              {(parcel.carrier || parcel.trackingNumber) && (
                <span className="block break-words">
                  {[parcel.carrier, parcel.trackingNumber && `mã vận đơn ${parcel.trackingNumber}`]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              )}
            </Event>
          ))}
          <Event title="Đã giao" done={delivered(order)} last>
            {delivered(order)
              ? lastParcel?.changedAt && formatMoment(lastParcel.changedAt)
              : !prepaid && order.due > 0 && `Trả ${formatMoney(order.due)} khi nhận`}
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
          className={`flex size-6 items-center justify-center rounded-full ${done ? 'bg-primary text-primary-foreground' : 'border-2 border-gray-400'}`}
        >
          {done && <CheckIcon width={14} height={14} strokeWidth={3} />}
        </span>
        {!last && <span className={`w-0.5 flex-1 ${done ? 'bg-primary' : 'bg-gray-300'}`} />}
      </div>
      <div className={last ? '' : 'pb-5'}>
        <p className={done ? 'font-semibold' : 'text-muted-foreground'}>
          {title}
          <span className="sr-only">{done ? ', xong' : ', chưa tới'}</span>
        </p>
        {children && <p className="text-sm text-muted-foreground">{children}</p>}
      </div>
    </li>
  )
}

/** When it should arrive, counted from the day it was ordered. */
export const useOrderArrival = (order: Order) => useDates().arrival(order, new Date(order.placedAt))
