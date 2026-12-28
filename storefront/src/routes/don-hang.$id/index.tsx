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
import { formatMoney } from '../../lib/format'
import { pageHead } from '../../lib/head'
import { useDates } from '../../lib/use-shop'
import { askReturn, getOrder } from '../../shop/orders.functions'
import { TransferBox } from './-components/transfer-box'

/** The page after ordering. Its address is the order's key, so only the customer has it. */
export const Route = createFileRoute('/don-hang/$id/')({
  loader: ({ params }) => getOrder({ data: params }),
  staleTime: 0,
  head: ({ matches, loaderData }) =>
    pageHead(matches, {
      title: loaderData ? `Đơn ${loaderData.order.number}` : 'Đơn hàng',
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
  const router = useRouter()
  const waiting = transfer !== undefined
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
                Chuyển {formatMoney(transfer.amount)} để xong đơn {order.number}
              </h1>
              <p className="mt-2">Mở app ngân hàng và quét mã. Số tiền và nội dung đã điền sẵn.</p>
            </div>
            <TransferBox transfer={transfer} payBy={order.payBy} />
          </>
        ) : (
          <div className="flex flex-col items-start gap-3">
            {fresh && (
              <span className="flex size-13 items-center justify-center rounded-full bg-primary-subtle text-primary">
                <CheckIcon width={28} height={28} strokeWidth={2.4} />
              </span>
            )}
            <h1 className="text-3xl leading-tight font-extrabold">
              {fresh ? `Đã nhận đơn ${order.number}` : `Đơn ${order.number} ${orderState(order)}`}
            </h1>
            {fresh && (
              <p>
                {when ? (
                  <>
                    Bạn sẽ nhận hàng khoảng <strong className="font-semibold">{when}</strong>
                  </>
                ) : (
                  'Shop đang chuẩn bị hàng'
                )}
                {order.due > 0 && order.paymentMethod !== 'bank_transfer' && (
                  <>
                    {' '}
                    và trả <strong className="font-semibold">{formatMoney(order.due)}</strong> cho
                    người giao
                  </>
                )}
                .
                {order.due > 0 && order.paymentMethod === 'bank_transfer' && (
                  <>
                    {' '}
                    Shop sẽ liên hệ để bạn chuyển khoản {formatMoney(order.due)}
                    {order.payBy && ` trước ${formatMoment(order.payBy)}, sau đó đơn sẽ tự huỷ`}.
                  </>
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
          {fresh && order.email && `Shop gửi email xác nhận và tin giao hàng tới ${order.email}. `}
          Lưu mã đơn {order.number} để tra cứu bằng số điện thoại đặt hàng.
        </p>
        <div className="flex flex-col gap-2.5 sm:flex-row">
          {fresh && (
            <ButtonLink
              look={transfer ? 'outline' : 'solid'}
              to="/tra-cuu-don"
              search={{ ma: order.number.replace('#', '') }}
            >
              Theo dõi đơn hàng
            </ButtonLink>
          )}
          <ButtonLink look="outline" to="/">
            Mua tiếp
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
