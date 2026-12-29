import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { ChevronLeftIcon, ChevronRightIcon } from '../../../components/icons'
import { AreaLink, ButtonLink } from '../../../components/links'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../../components/menu'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { Badge, Card, CardHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { addressLines } from '../../../features/customers/model'
import type { Address } from '../../../features/customers/model'
import { orderActionPermissions, orderActions, ordersResource } from '../../../features/orders/api'
import { FinancialBadge, FulfillmentBadge, ReturnBadge } from '../../../features/orders/badges'
import { DetailsDialog } from './-components/details-dialog'
import {
  AddDialog,
  ApproveDialog,
  CancelDialog,
  DeclineDialog,
  PayDialog,
  RefundDialog,
  RemoveDialog,
  ShipDialog,
  TrackingDialog,
} from './-components/dialogs'
import { ReturnCard } from './-components/return-card'
import { ExchangeDialog, ReceiveDialog, ReturnDialog } from './-components/return-dialogs'
import { Row, Rows } from './-components/rows'
import {
  cancelReasonName,
  describeEvent,
  expectedGateway,
  gatewayName,
  orderOrigin,
  transactionStatusName,
} from '../../../features/orders/model'
import type { Order } from '../../../features/orders/model'
import { OrderItems, unshipped } from './-components/order-items'
import { PackingSlips } from '../../../features/orders/packing-slips'
import { PaymentLinkButton } from './-components/payment-link'
import { neighbours } from '../../../features/orders/queue'
import { usePermissions } from '../../../lib/auth/auth'
import type { Permission } from '../../../lib/auth/permissions'
import { formatDate, formatDateTime, taxName } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { formatPhone } from '../../../lib/phone'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { errorMessage } from '../../../lib/utils'
import { languageLabels } from '../../../features/regional/api'
import { shopRegion } from '../../../lib/region'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/orders_/$orderId')({
  params: {
    parse: ({ orderId }) => ({ orderId: parseIdParam(orderId) }),
    stringify: ({ orderId }) => ({ orderId: String(orderId) }),
  },
  context: ({ params }) => ({ orderQuery: ordersResource.queries.detail(params.orderId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.orderQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.number ?? t('Đơn hàng // one'), t('Đơn hàng')) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy đơn hàng')}
      description={t('Không có đơn hàng nào với mã này.')}
      action={<ButtonLink to="/orders">{t('Tất cả đơn hàng')}</ButtonLink>}
    />
  ),
  component: OrderPage,
})

/** Which dialog is open. */
type Open =
  | { name: 'pay' | 'refund' | 'add' | 'remove' | 'cancel' | 'return' | 'details' }
  | { name: 'ship' | 'tracking' | 'receive' | 'exchange' | 'approve' | 'decline'; id: number }

type Step = { label: string; open: Open; needs: Permission }

/** What an order needs next, and what else can be done to it. */
function orderSteps(order: Order) {
  const cancelled = order.cancelledAt !== null
  const pay: Array<Step> =
    order.balance < 0
      ? [{ label: t('Ghi nhận thanh toán'), open: { name: 'pay' }, needs: 'orders.pay' }]
      : []
  const refund: Array<Step> =
    order.paid > order.refunded
      ? [{ label: t('Hoàn tiền'), open: { name: 'refund' }, needs: 'orders.refund' }]
      : []
  const waiting = cancelled ? [] : unshipped(order)
  const ship = waiting.map(({ id, deliveryMethod, location }): Step => {
    const label = deliveryMethod === 'shipping' ? t('Giao hàng // a button') : t('Giao cho khách')
    return {
      label: waiting.length > 1 ? t('{name} từ {location}', { name: label, location }) : label,
      open: { name: 'ship', id },
      needs: 'orders.ship',
    }
  })
  const receive = order.returns
    .filter(({ status }) => status === 'open')
    .map(({ id, name }): Step => ({
      label: t('Nhận hàng trả {name}', { name }),
      open: { name: 'receive', id },
      needs: 'orders.return',
    }))

  // Whoever chose to pay first waits for nothing but their money.
  const payFirst = !['cod', 'cash', undefined].includes(expectedGateway(order))
  const refused = order.deliveryStatus === 'refused'
  const [next, ...others] = [
    ...(refused ? receive : []),
    ...(payFirst ? pay : []),
    ...ship,
    ...(payFirst ? [] : pay),
    ...(refused ? [] : receive),
    ...(order.balance > 0 ? refund : []),
  ]
  const canReturn = order.fulfillments.some(({ lines }) =>
    lines.some(({ returnable }) => returnable > 0),
  )
  const more: Array<Step> = [
    ...others,
    ...(order.balance > 0 ? [] : refund),
    ...(canReturn
      ? [
          {
            label: t('Trả hoặc đổi hàng'),
            open: { name: 'return' },
            needs: 'orders.return',
          } satisfies Step,
        ]
      : []),
    ...(cancelled
      ? []
      : [
          { label: t('Thêm sản phẩm'), open: { name: 'add' }, needs: 'orders.edit' } satisfies Step,
        ]),
    ...(ship.length > 0
      ? [
          {
            label: t('Bớt sản phẩm'),
            open: { name: 'remove' },
            needs: 'orders.cancel',
          } satisfies Step,
        ]
      : []),
  ]
  return { next: next as Step | undefined, more }
}

function OrderActions({ order, onOpen }: { order: Order; onOpen: (open: Open) => void }) {
  const [printing, setPrinting] = useState(false)
  const archive = useMutation(orderActions.archive(order.id))
  const cancelled = order.cancelledAt !== null
  const archived = order.closedAt !== null
  const can = usePermissions()
  const steps = orderSteps(order)
  // What's next may be someone else's work.
  const next = steps.next && can(steps.next.needs) ? steps.next : undefined
  const more = steps.more.filter(({ needs }) => can(needs))
  // Archived, it would leave the list of orders to ship, and never go out.
  const unshipped = ['unfulfilled', 'partially_fulfilled'].includes(order.fulfillmentStatus)
  const finished =
    can('orders.edit') &&
    !steps.next &&
    !cancelled &&
    !archived &&
    order.deliveryStatus !== 'in_transit' &&
    !order.returns.some(({ status }) => status === 'requested')
  const toggleArchived = () =>
    archive.mutate(
      { archived: !archived },
      {
        onSuccess: () => toast.success(archived ? t('Đã đưa về đơn đang mở.') : t('Đã lưu trữ.')),
        onError: (error) => toast.error(errorMessage(error)),
      },
    )

  return (
    <>
      <Menu>
        <MenuTrigger>{t('Thao tác khác')}</MenuTrigger>
        <MenuContent>
          {more.map(({ label, open }) => (
            <MenuItem key={label} value={label} onSelect={() => onOpen(open)}>
              {label}
            </MenuItem>
          ))}
          <MenuItem value="print" onSelect={() => setPrinting(true)}>
            {t('In phiếu giao hàng')}
          </MenuItem>
          {can('orders.edit') && !cancelled && !finished && (archived || !unshipped) && (
            <MenuItem value="archive" onSelect={toggleArchived}>
              {archived ? t('Bỏ lưu trữ') : t('Lưu trữ')}
            </MenuItem>
          )}
          {can('orders.cancel') && !cancelled && order.fulfillments.length === 0 && (
            <>
              <MenuSeparator />
              <MenuItem value="cancel" destructive onSelect={() => onOpen({ name: 'cancel' })}>
                {t('Hủy đơn')}
              </MenuItem>
            </>
          )}
        </MenuContent>
      </Menu>
      {next && (
        <Button variant="primary" onClick={() => onOpen(next.open)}>
          {next.label}
        </Button>
      )}
      {finished && (
        <Button variant="primary" disabled={archive.isPending} onClick={toggleArchived}>
          {t('Lưu trữ')}
        </Button>
      )}
      {printing && <PackingSlips orders={[order]} onDone={() => setPrinting(false)} />}
    </>
  )
}

/** On to the next order of the list. They replace this page, so "back" still goes to the list. */
function Siblings({ id }: { id: number }) {
  const { previous, next } = neighbours(id)
  if (previous === undefined && next === undefined) return null
  return (
    <>
      {previous !== undefined && (
        <ButtonLink
          to="/orders/$orderId"
          params={{ orderId: previous }}
          replace
          variant="ghost"
          size="sm"
        >
          <ChevronLeftIcon />
          {t('Đơn trước')}
        </ButtonLink>
      )}
      {next !== undefined && (
        <ButtonLink
          to="/orders/$orderId"
          params={{ orderId: next }}
          replace
          variant="ghost"
          size="sm"
        >
          {t('Đơn tiếp theo')}
          <ChevronRightIcon />
        </ButtonLink>
      )}
    </>
  )
}

function OrderPage() {
  const { orderQuery } = Route.useRouteContext()
  const { data: order } = useSuspenseQuery(orderQuery)
  const can = usePermissions()
  const [open, setOpen] = useState<Open | null>(null)
  const close = () => setOpen(null)
  const cancelled = order.cancelledAt !== null
  // Also once nothing is left to ship: the dialog closes itself when it's done.
  const shipping = open?.name === 'ship' && order.fulfillmentOrders.find(({ id }) => id === open.id)
  const receiving = open?.name === 'receive' && order.returns.find(({ id }) => id === open.id)
  const exchanging = open?.name === 'exchange' && order.returns.find(({ id }) => id === open.id)
  const approving = open?.name === 'approve' && order.returns.find(({ id }) => id === open.id)
  const declining = open?.name === 'decline' && order.returns.find(({ id }) => id === open.id)
  const tracking = open?.name === 'tracking' && order.fulfillments.find(({ id }) => id === open.id)

  return (
    <div key={order.id} className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/orders" variant="ghost" size="sm" className="flush-l">
            {t('Tất cả đơn hàng')}
          </ButtonLink>
        }
        title={order.number}
        badges={
          <span className="flex flex-wrap gap-1.5">
            {cancelled && <Badge tone="red">{t('Đã hủy')}</Badge>}
            {!cancelled && order.closedAt && <Badge>{t('Đã lưu trữ')}</Badge>}
            <FinancialBadge status={order.financialStatus} />
            <FulfillmentBadge order={order} />
            <ReturnBadge status={order.returnStatus} />
          </span>
        }
        description={`${formatDateTime(order.createdAt)}${orderOrigin(order)}`}
        siblings={<Siblings id={order.id} />}
        actions={
          orderActionPermissions.some(can) && <OrderActions order={order} onOpen={setOpen} />
        }
      />

      <div className="grid items-start gap-page lg:grid-cols-aside">
        <div className="min-w-0 space-y-page">
          <OrderItems
            order={order}
            onEditParcel={
              can('orders.ship') ? (id) => setOpen({ name: 'tracking', id }) : undefined
            }
          />

          {order.returns.map((record) => (
            <ReturnCard
              key={record.id}
              order={order}
              record={record}
              onReceive={() => setOpen({ name: 'receive', id: record.id })}
              onExchange={() => setOpen({ name: 'exchange', id: record.id })}
              onApprove={() => setOpen({ name: 'approve', id: record.id })}
              onDecline={() => setOpen({ name: 'decline', id: record.id })}
            />
          ))}

          <PaymentCard order={order} />
        </div>

        <div className="min-w-0 space-y-page">
          <CustomerCard
            order={order}
            onEdit={
              can('orders.edit') && !cancelled ? () => setOpen({ name: 'details' }) : undefined
            }
          />
          {order.profit && (
            <ProfitCard {...order.profit} taxIncluded={order.taxIncluded && order.taxTotal > 0} />
          )}
          <Timeline order={order} />
        </div>
      </div>

      {open?.name === 'pay' && <PayDialog order={order} onClose={close} />}
      {open?.name === 'refund' && <RefundDialog order={order} onClose={close} />}
      {open?.name === 'add' && <AddDialog order={order} onClose={close} />}
      {open?.name === 'details' && <DetailsDialog order={order} onClose={close} />}
      {open?.name === 'remove' && <RemoveDialog order={order} onClose={close} />}
      {open?.name === 'cancel' && <CancelDialog order={order} onClose={close} />}
      {open?.name === 'return' && <ReturnDialog order={order} onClose={close} />}
      {shipping && <ShipDialog order={order} shipment={shipping} onClose={close} />}
      {receiving && <ReceiveDialog order={order} record={receiving} onClose={close} />}
      {exchanging && <ExchangeDialog order={order} record={exchanging} onClose={close} />}
      {approving && <ApproveDialog order={order} record={approving} onClose={close} />}
      {declining && <DeclineDialog order={order} record={declining} onClose={close} />}
      {tracking && <TrackingDialog order={order} parcel={tracking} onClose={close} />}
    </div>
  )
}

function PaymentCard({ order }: { order: Order }) {
  const can = usePermissions()
  const shipping = order.shippingLines.map(({ title }) => title).join(', ')
  // Payments that were only expected are clutter once they're settled.
  const transactions = order.transactions.filter(({ status }) => status !== 'pending')
  return (
    <Card>
      <CardHeader title={t('Thanh toán')} />
      <Rows>
        <Row label={t('Tạm tính')} value={formatMoney(order.subtotal)} />
        {order.discounts.map((discount, index) => (
          <Row
            key={index}
            label={
              discount.code && discount.code !== discount.title
                ? `${discount.title} (${discount.code})`
                : discount.title
            }
            value={formatMoney(-discount.amount)}
          />
        ))}
        <Row
          label={shipping ? t('Vận chuyển: {name}', { name: shipping }) : t('Vận chuyển')}
          value={formatMoney(order.shippingTotal)}
        />
        {order.taxTotal > 0 && !order.taxIncluded && (
          <Row label={t('Thuế')} value={formatMoney(order.taxTotal)} />
        )}
        <Row label={t('Tổng cộng')} value={formatMoney(order.total)} strong />
        {order.taxTotal > 0 && order.taxIncluded && (
          <Row
            label={t('Trong đó thuế {tax}', { tax: taxName() })}
            value={formatMoney(order.taxTotal)}
          />
        )}
        {order.currentTotal !== order.total && (
          <Row label={t('Sau thay đổi')} value={formatMoney(order.currentTotal)} strong />
        )}
        <div className="my-1 border-t border-divider" />
        {transactions.map((transaction) => (
          <Row
            key={transaction.id}
            label={
              <>
                {transaction.kind === 'refund' ? t('Đã hoàn') : t('Đã trả')}
                {transaction.status !== 'success' &&
                  ` (${transactionStatusName(transaction.status)})`}
                <span className="block text-muted-foreground">
                  {gatewayName(transaction.gateway)}, {formatDate(transaction.createdAt)}
                </span>
              </>
            }
            value={formatMoney(
              transaction.kind === 'refund' ? -transaction.amount : transaction.amount,
            )}
          />
        ))}
        {order.expected > 0 && (
          <Row
            label={
              <>
                {t('Chờ hàng cũ về')}
                <span className="block text-muted-foreground">
                  {t('Hàng đổi được gửi trước. Chỉ thu phần này nếu khách không gửi hàng cũ về.')}
                </span>
              </>
            }
            value={formatMoney(order.expected)}
          />
        )}
        {order.balance < 0 && (
          <Row label={t('Còn phải thu')} value={formatMoney(-order.balance)} strong />
        )}
        {order.balance > 0 && (
          <Row label={t('Cần hoàn cho khách')} value={formatMoney(order.balance)} strong />
        )}
        {can('orders.pay') && order.balance < 0 && <PaymentLinkButton order={order} />}
      </Rows>
    </Card>
  )
}

function ProfitCard({
  goods,
  cost,
  taxIncluded,
}: NonNullable<Order['profit']> & { taxIncluded: boolean }) {
  if (goods === 0 && cost === 0) return null // Cancelled, or everything came back.
  const share = cost !== null && goods > 0 && Math.round(((goods - cost) / goods) * 100)
  return (
    <Card>
      <CardHeader title={t('Lãi của đơn')} />
      <Rows>
        <Row label={t('Tiền hàng')} value={formatMoney(goods)} />
        <Row label={t('Giá vốn')} value={cost === null ? t('Chưa đủ') : formatMoney(-cost)} />
        {cost !== null && (
          <Row
            label={share === false ? t('Lãi gộp') : t('Lãi gộp ({share}%)', { share })}
            value={formatMoney(goods - cost)}
            strong
          />
        )}
        <p className="text-muted-foreground">
          {cost === null
            ? t(
                'Có sản phẩm chưa có giá vốn. Nhập giá vốn ở trang sản phẩm thì đơn này sẽ tính được lãi.',
              )
            : taxIncluded
              ? t('Tiền hàng đã trừ giảm giá, hàng trả và {tax}. Chưa tính phí giao.', {
                  tax: taxName(),
                })
              : t('Tiền hàng đã trừ giảm giá và hàng trả. Chưa tính phí giao và thuế.')}
        </p>
      </Rows>
    </Card>
  )
}

function AddressBlock({ title, address }: { title: string; address: Address }) {
  return (
    <div>
      <h3 className="text-muted-foreground">{title}</h3>
      {addressLines(address).map((line, index) => (
        <p key={index}>{line}</p>
      ))}
    </div>
  )
}

function CustomerCard({ order, onEdit }: { order: Order; onEdit?: () => void }) {
  const lines = (address: Address | null) => (address ? addressLines(address).join() : '')
  const billing =
    lines(order.billingAddress) === lines(order.shippingAddress) ? null : order.billingAddress
  return (
    <Card>
      <CardHeader
        title={t('Khách hàng // one')}
        actions={
          onEdit && (
            <Button
              size="sm"
              variant="ghost"
              className="flush-r"
              aria-label={t('Sửa liên hệ, địa chỉ và ghi chú')}
              onClick={onEdit}
            >
              {t('Sửa')}
            </Button>
          )
        }
      />
      <div className="space-y-4 px-card pt-3 pb-card text-sm break-words">
        <div>
          {order.customerId === null ? (
            <p className="font-medium">{order.customerName || t('Không có tên')}</p>
          ) : (
            <AreaLink
              needs="customers.view"
              to="/customers/$customerId"
              params={{ customerId: order.customerId }}
              className="font-medium hover:underline"
            >
              {order.customerName}
            </AreaLink>
          )}
          {order.email && <p>{order.email}</p>}
          {order.phone && <p>{formatPhone(order.phone)}</p>}
        </div>
        {order.language !== shopRegion().region.language && (
          <div>
            <h3 className="text-muted-foreground">{t('Ngôn ngữ của khách')}</h3>
            <p>{languageLabels[order.language]}</p>
          </div>
        )}
        {order.shippingAddress && (
          <AddressBlock title={t('Giao đến')} address={order.shippingAddress} />
        )}
        {billing && <AddressBlock title={t('Địa chỉ thanh toán')} address={billing} />}
        {order.note && (
          <div>
            <h3 className="text-muted-foreground">{t('Ghi chú')}</h3>
            <p className="whitespace-pre-wrap">{order.note}</p>
          </div>
        )}
        {order.cancelledAt && (
          <div>
            <h3 className="text-muted-foreground">{t('Đã hủy')}</h3>
            <p>
              {formatDateTime(order.cancelledAt)}
              {order.cancelReason && `: ${cancelReasonName(order.cancelReason)}`}
            </p>
          </div>
        )}
      </div>
    </Card>
  )
}

function Timeline({ order }: { order: Order }) {
  return (
    <Card>
      <CardHeader title={t('Nhật ký')} />
      <ol className="grid gap-3 px-card pt-3 pb-card text-sm">
        {order.events.map((event) => (
          <li key={event.id}>
            <p>{describeEvent(event)}</p>
            <p className="text-muted-foreground">
              {formatDateTime(event.createdAt)}
              {event.actor && `, ${event.actor}`}
            </p>
          </li>
        ))}
      </ol>
    </Card>
  )
}
