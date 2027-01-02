import { useQuery } from '@tanstack/react-query'
import { Drawer, DrawerClose, DrawerContent, DrawerTitle } from '@ui-sdk/react/drawer'
import { useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

import { Button } from '../../../../components/button'
import { ArrowDownIcon, ArrowUpIcon, CloseIcon } from '../../../../components/icons'
import { ButtonLink } from '../../../../components/links'
import { buttonLook } from '../../../../components/styles'
import { Skeleton } from '../../../../components/ui'
import { addressLines } from '../../../../features/customers/model'
import { ordersResource, useGatewayName } from '../../../../features/orders/api'
import { DeliveryBadge, OrderStatus } from '../../../../features/orders/badges'
import { lineName } from '../../../../features/orders/draft'
import { discountUpTo, expectedGateway, orderOrigin } from '../../../../features/orders/model'
import type { Order, OrderRow } from '../../../../features/orders/model'
import { Thumbnail } from '../../../../features/products/thumbnail'
import { formatCount, formatDateTime } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { formatPhone } from '../../../../lib/phone'
import { errorMessage } from '../../../../lib/utils'
import { m } from '../../../../lib/text'

interface OrderPeekProps {
  /** Null: closed. */
  order: OrderRow | null
  /** The list, to go up and down in. */
  orders: ReadonlyArray<OrderRow>
  onChange: (order: OrderRow | null) => void
}

/** An order beside the list, which stays usable. Space closes it and the arrows go through the list. */
export function OrderPeek({ order, orders, onChange }: OrderPeekProps) {
  // Still there while the panel slides away.
  const [last, setLast] = useState(order)
  if (order && order !== last) setLast(order)
  const shown = order ?? last

  const index = orders.findIndex(({ id }) => id === shown?.id)
  const previous = index > 0 ? orders[index - 1] : undefined
  const next = index >= 0 ? orders[index + 1] : undefined

  const press = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    const target = event.target as Element
    if (event.key === ' ' && !target.closest('button')) onChange(null)
    else if (event.key === 'ArrowUp' && previous) onChange(previous)
    else if (event.key === 'ArrowDown' && next) onChange(next)
    else return
    event.preventDefault()
  }

  return (
    <Drawer
      side="right"
      modal={false}
      open={order !== null}
      onOpenChange={(open) => {
        if (!open) onChange(null)
      }}
    >
      <DrawerContent
        initialFocus="content"
        className="w-[26rem] max-w-[calc(100vw-2rem)] gap-0 border-l border-border p-0"
        onKeyDown={press}
      >
        {shown && (
          <>
            <div className="flex items-center gap-1 border-b border-border py-2 pr-2 pl-card">
              <DrawerTitle className="mr-auto text-base">{shown.number}</DrawerTitle>
              <Button
                variant="ghost"
                size="sm"
                aria-label={m.orders_above()}
                disabled={!previous}
                onClick={() => previous && onChange(previous)}
              >
                <ArrowUpIcon />
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-label={m.orders_below()}
                disabled={!next}
                onClick={() => next && onChange(next)}
              >
                <ArrowDownIcon />
              </Button>
              <ButtonLink to="/orders/$orderId" params={{ orderId: shown.id }}>
                {m.orders_open_order()}
              </ButtonLink>
              <DrawerClose aria-label={m.close()} {...buttonLook({ variant: 'ghost', size: 'sm' })}>
                <CloseIcon />
              </DrawerClose>
            </div>
            <div
              key={shown.id}
              className="min-h-0 flex-1 space-y-5 overflow-y-auto px-card py-4 text-sm break-words"
            >
              <div className="space-y-2">
                <OrderStatus order={shown} />
                <p className="text-muted-foreground">
                  {formatDateTime(shown.createdAt)}
                  {orderOrigin(shown)}
                </p>
              </div>
              <Details id={shown.id} />
            </div>
          </>
        )}
      </DrawerContent>
    </Drawer>
  )
}

function Details({ id }: { id: number }) {
  const { data: order, error } = useQuery(ordersResource.queries.detail(id))
  const gatewayName = useGatewayName()
  if (error && !order) {
    return (
      <p role="alert" className="text-danger">
        {errorMessage(error)}
      </p>
    )
  }
  if (!order) return <Skeleton className="h-48" />
  const paid = order.paid - order.refunded
  const chosen = expectedGateway(order)
  return (
    <>
      <Section title={m.products()}>
        <ul className="grid gap-3">
          {order.lines
            .filter(({ quantity, removed }) => quantity > removed)
            .map((line) => {
              const discount = line.discount - discountUpTo(line, line.removed)
              return (
                <li key={line.id} className="flex items-start gap-3">
                  <Thumbnail imageId={line.imageId} />
                  <span className="min-w-0 flex-1">{lineName(order, line.id)}</span>
                  <span className="shrink-0 text-right tabular-nums">
                    {formatMoney(line.unitPrice)}
                    <span className="block text-muted-foreground">
                      × {formatCount(line.quantity - line.removed)}
                    </span>
                    {discount > 0 && (
                      <span className="block text-muted-foreground">
                        {m.orders_reduced_by({ amount: formatMoney(discount) })}
                      </span>
                    )}
                  </span>
                </li>
              )
            })}
        </ul>
      </Section>
      <Section title={m.orders_payment()}>
        <dl className="grid gap-1.5">
          <Amount label={m.total()} value={order.currentTotal} />
          <Amount label={m.paid()} value={paid} />
          {order.balance < 0 && (
            <Amount
              label={m.orders_still_to_collect()}
              hint={chosen && m.orders_pays_by({ gateway: gatewayName(chosen) })}
              value={-order.balance}
              strong
            />
          )}
          {order.balance > 0 && (
            <Amount label={m.orders_to_refund_to_customer()} value={order.balance} strong />
          )}
        </dl>
      </Section>
      <Section title={m.customer()}>
        <Customer order={order} />
      </Section>
      {order.note && (
        <Section title={m.note()}>
          <p className="whitespace-pre-wrap">{order.note}</p>
        </Section>
      )}
      {order.fulfillments.length > 0 && (
        <Section title={m.orders_parcels()}>
          <ul className="grid gap-2">
            {order.fulfillments.map((parcel) => (
              <li key={parcel.id} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  {parcel.name}
                  <span className="block text-muted-foreground">
                    {[parcel.carrier, parcel.trackingNumber].filter(Boolean).join(' ')}
                  </span>
                </span>
                <DeliveryBadge status={parcel.deliveryStatus} />
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </section>
  )
}

interface AmountProps {
  label: string
  hint?: string
  value: number
  strong?: boolean
}

function Amount({ label, hint, value, strong }: AmountProps) {
  return (
    <div className={strong ? 'flex justify-between font-semibold' : 'flex justify-between'}>
      <dt>
        {label}
        {hint && <span className="block font-normal text-muted-foreground">{hint}</span>}
      </dt>
      <dd className="tabular-nums">{formatMoney(value)}</dd>
    </div>
  )
}

function Customer({ order }: { order: Order }) {
  const phone = order.phone && formatPhone(order.phone)
  // The recipient is mostly the customer again.
  const address = order.shippingAddress ? addressLines(order.shippingAddress) : []
  return (
    <div>
      <p>{order.customerName || m.orders_no_name()}</p>
      {phone && <p className="tabular-nums">{phone}</p>}
      {address
        .filter((line) => line !== order.customerName && line !== phone)
        .map((line, index) => (
          <p key={index} className="text-muted-foreground">
            {line}
          </p>
        ))}
    </div>
  )
}
