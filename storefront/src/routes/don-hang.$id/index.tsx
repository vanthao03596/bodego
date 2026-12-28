import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'

import { ButtonLink } from '../../components/button'
import { CheckIcon } from '../../components/icons'
import { OrderReturns } from '../../components/order-returns'
import {
  OrderAddress,
  OrderItems,
  OrderTimeline,
  orderState,
  useOrderArrival,
} from '../../components/order-view'
import { beforeStop } from '../../lib/dates'
import { pageHead } from '../../lib/head'
import { isPrepaid } from '../../lib/payment'
import { useDates, useMoney } from '../../lib/use-shop'
import { m } from '../../messages'
import { askReturn, getOrder } from '../../shop/orders.functions'
import { PayOnline } from './-components/pay-online'
import { TransferBox } from './-components/transfer-box'

/** The page after ordering. Its address is the order's key, so only the customer has it. */
export const Route = createFileRoute('/don-hang/$id/')({
  loader: ({ params }) => getOrder({ data: params }),
  staleTime: 0,
  head: ({ matches, loaderData }) =>
    pageHead(matches, {
      title: loaderData ? m.order.title(loaderData.order.number) : m.order.untitled,
      path: '',
      hidden: true,
    }),
  component: OrderPage,
})

/** How often to ask whether the money arrived, and for how long. */
const every = 10_000
const giveUp = 30 * 60_000

function OrderPage() {
  const { id } = Route.useParams()
  const { order, transfer } = Route.useLoaderData()
  const { formatMoment } = useDates()
  const { formatMoney } = useMoney()
  const router = useRouter()
  const toPay = transfer !== undefined || order.payOnline
  const waiting = toPay || order.processing
  useEffect(() => {
    if (!waiting) return
    const start = Date.now()
    const check = () => {
      if (!document.hidden) {
        void router.invalidate({ filter: (match) => match.routeId === '/don-hang/$id/' })
      }
    }
    const timer = setInterval(() => {
      if (Date.now() - start > giveUp) clearInterval(timer)
      else check()
    }, every)
    // Someone who comes back much later must not pay for an order that was cancelled meanwhile.
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
    }
  }, [waiting, router])

  const when = useOrderArrival(order)
  const fresh = !order.cancelledAt && order.parcels.length === 0
  return (
    <main className="shell grid grid-cols-1 gap-7 pt-7 pb-12 md:grid-cols-2 md:items-start md:gap-12 md:pt-12">
      <div className="flex flex-col gap-6">
        {transfer ? (
          <>
            <div>
              <h1 className="text-3xl leading-tight font-extrabold">
                {m.transfer.title(formatMoney(transfer.amount), order.number)}
              </h1>
              <p className="mt-2">{transfer.code ? m.transfer.hint : m.transfer.guideHint}</p>
            </div>
            <TransferBox transfer={transfer} payBy={order.payBy} />
          </>
        ) : order.payOnline ? (
          <PayOnline id={id} order={order} />
        ) : (
          <div className="flex flex-col items-start gap-3">
            {fresh && (
              <span className="flex size-13 items-center justify-center rounded-full bg-primary-subtle text-primary">
                <CheckIcon width={28} height={28} strokeWidth={2.4} />
              </span>
            )}
            <h1 className="text-3xl leading-tight font-extrabold">
              {fresh ? m.order.received(order.number) : m.order.is[orderState(order)](order.number)}
            </h1>
            {fresh && order.processing && (
              <p>
                {m.payment.processing(
                  <strong className="font-semibold">{formatMoney(order.due)}</strong>,
                )}
              </p>
            )}
            {fresh && !order.processing && (
              <p>
                {order.paymentMethod === 'online' && order.paid && m.payment.received}
                {m.order.next(
                  when && <strong className="font-semibold">{beforeStop(when)}</strong>,
                  order.due > 0 && !isPrepaid(order) && (
                    <strong className="font-semibold">{formatMoney(order.due)}</strong>
                  ),
                )}
                {order.due > 0 &&
                  order.paymentMethod === 'bank_transfer' &&
                  m.order.transferLater(
                    formatMoney(order.due),
                    order.payBy ? formatMoment(order.payBy) : undefined,
                  )}
              </p>
            )}
          </div>
        )}
        {!fresh && <OrderTimeline order={order} />}
        <OrderReturns
          order={order}
          ask={async (request) => {
            const result = await askReturn({ data: { id, request } })
            // Also after a refusal: something about the order changed.
            await router.invalidate({
              filter: (match) => match.routeId === '/don-hang/$id/',
              sync: true,
            })
            return result.ok ? undefined : result
          }}
        />
        <p className="text-sm text-muted-foreground">
          {fresh && order.email && m.order.emails(order.email)}
          {m.order.keepNumber(order.number)}
        </p>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          {fresh && (
            <ButtonLink
              look={toPay ? 'outline' : 'solid'}
              to="/tra-cuu-don"
              search={{ ma: order.number.replace('#', '') }}
            >
              {m.order.track}
            </ButtonLink>
          )}
          <ButtonLink look="outline" to="/">
            {m.order.continue}
          </ButtonLink>
        </div>
      </div>
      <div className="flex flex-col gap-6">
        <OrderItems order={order} />
        <OrderAddress address={order.address} />
      </div>
    </main>
  )
}
