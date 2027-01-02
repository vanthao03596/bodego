import { ParaglideMessage } from '@inlang/paraglide-js-react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'

import { ButtonLink } from '../../components/button'
import { CheckIcon } from '../../components/icons'
import { OrderReturns } from '../../components/order-returns'
import { OrderReviews } from '../../components/order-reviews'
import {
  OrderAddress,
  OrderItems,
  OrderTimeline,
  useOrderArrival,
} from '../../components/order-view'
import { orderStateText } from '../../lib/order-state'
import { strong } from '../../components/strong'
import { beforeStop } from '../../lib/dates'
import { pageHead } from '../../lib/head'
import { isPrepaid } from '../../lib/payment'
import type { Order } from '../../lib/shop'
import { useDates, useMoney } from '../../lib/use-shop'
import { m } from '../../paraglide/messages'
import { askReturn, getOrder } from '../../shop/orders.functions'
import { PayOnline } from './-components/pay-online'
import { TransferBox } from './-components/transfer-box'

/** The page after ordering. Its address is the order's key, so only the customer has it. */
export const Route = createFileRoute('/don-hang/$id/')({
  loader: ({ params }) => getOrder({ data: params }),
  staleTime: 0,
  head: ({ matches, loaderData }) =>
    pageHead(matches, {
      title: loaderData ? m.order_title({ number: loaderData.order.number }) : m.order_untitled(),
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
  const shown = JSON.stringify(order)
  useEffect(() => {
    if (!waiting) return
    const start = Date.now()
    // Loading the page again without a connection would replace it, and the code to pay with it, by an error. So this
    // asks first, and tries again later when there's no answer.
    const check = () => {
      if (document.hidden) return
      getOrder({ data: { id } }).then(
        (now) => {
          if (JSON.stringify(now.order) === shown) return
          void router.invalidate({ filter: (match) => match.routeId === '/don-hang/$id/' })
        },
        () => {},
      )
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
  }, [waiting, shown, id, router])

  const when = useOrderArrival(order)
  const fresh = !order.cancelledAt && order.parcels.length === 0
  return (
    <main className="shell grid grid-cols-1 gap-7 pt-7 pb-12 md:grid-cols-2 md:items-start md:gap-12 md:pt-12">
      <div className="flex flex-col gap-6">
        {transfer ? (
          <>
            <div>
              <h1 className="text-3xl leading-tight">
                {m.transfer_title({ amount: formatMoney(transfer.amount), number: order.number })}
              </h1>
              <p className="mt-2">{transfer.code ? m.transfer_hint() : m.transfer_guide_hint()}</p>
            </div>
            <TransferBox transfer={transfer} payBy={order.payBy} />
          </>
        ) : order.payOnline ? (
          <PayOnline id={id} order={order} />
        ) : (
          <div className="flex flex-col items-start gap-3">
            {fresh && (
              <span className="flex size-13 items-center justify-center rounded-full bg-primary-subtle text-primary transition-[opacity,scale] duration-300 ease-out starting:opacity-0 motion-safe:starting:scale-75">
                <CheckIcon width={28} height={28} strokeWidth={2.4} />
              </span>
            )}
            <h1 className="text-3xl leading-tight">
              {fresh ? m.order_received({ number: order.number }) : orderStateText(order)}
            </h1>
            {fresh && order.processing && (
              <p>
                <ParaglideMessage
                  message={m.payment_processing}
                  inputs={{ amount: formatMoney(order.due) }}
                  markup={{ strong }}
                />
              </p>
            )}
            {fresh && !order.processing && (
              <p>
                {order.paymentMethod === 'online' && order.paid && `${m.payment_received()} `}
                <Next order={order} when={when && beforeStop(when)} />
                {order.due > 0 && order.paymentMethod === 'bank_transfer' && (
                  <>
                    {' '}
                    {order.payBy
                      ? m.order_transfer_later_by({
                          amount: formatMoney(order.due),
                          by: formatMoment(order.payBy),
                        })
                      : m.order_transfer_later({ amount: formatMoney(order.due) })}
                  </>
                )}
              </p>
            )}
          </div>
        )}
        {!fresh && <OrderTimeline order={order} />}
        <OrderReviews
          order={order}
          by={{ id }}
          onSent={() =>
            router.invalidate({
              filter: (match) => match.routeId === '/don-hang/$id/',
              sync: true,
            })
          }
        />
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
          {fresh && order.email && `${m.order_emails({ email: order.email })} `}
          {m.order_keep_number({ number: order.number })}
        </p>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          {fresh && (
            <ButtonLink
              look={toPay ? 'outline' : 'solid'}
              to="/tra-cuu-don"
              search={{ ma: order.number.replace('#', '') }}
            >
              {m.order_track()}
            </ButtonLink>
          )}
          <ButtonLink look="outline" to="/">
            {m.order_continue()}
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

/** What happens now: when it arrives, if the shop says so, and what to pay the courier. */
function Next({ order, when }: { order: Order; when: string | undefined }) {
  const { formatMoney } = useMoney()
  const cash = order.due > 0 && !isPrepaid(order) ? formatMoney(order.due) : undefined
  if (when && cash)
    return (
      <ParaglideMessage
        message={m.order_next_arrives_cash}
        inputs={{ when, cash }}
        markup={{ strong }}
      />
    )
  if (when)
    return <ParaglideMessage message={m.order_next_arrives} inputs={{ when }} markup={{ strong }} />
  if (cash)
    return <ParaglideMessage message={m.order_next_cash} inputs={{ cash }} markup={{ strong }} />
  return m.order_next()
}
