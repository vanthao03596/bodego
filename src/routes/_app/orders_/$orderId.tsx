import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import type { ReactNode } from 'react'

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
  CancelDialog,
  DeclineDialog,
  PayDialog,
  ReceiveDialog,
  RefundDialog,
  RemoveDialog,
  ReturnDialog,
  ShipDialog,
  TrackingDialog,
} from './-components/dialogs'
import { lineName } from '../../../features/orders/draft'
import {
  cancelReasonName,
  describeEvent,
  expectedGateway,
  gatewayName,
  returnReasonName,
  returnStatusBadge,
  transactionStatusName,
} from '../../../features/orders/model'
import type { Order } from '../../../features/orders/model'
import { OrderItems, unshipped } from './-components/order-items'
import { PackingSlips } from '../../../features/orders/packing-slips'
import { PaymentLinkButton } from './-components/payment-link'
import { neighbours } from '../../../features/orders/queue'
import { useCan, usePermissions } from '../../../lib/auth/auth'
import type { Permission } from '../../../lib/auth/permissions'
import { formatCount, formatDate, formatDateTime, formatPhone } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { cn, errorMessage } from '../../../lib/utils'

export const Route = createFileRoute('/_app/orders_/$orderId')({
  params: {
    parse: ({ orderId }) => ({ orderId: parseIdParam(orderId) }),
    stringify: ({ orderId }) => ({ orderId: String(orderId) }),
  },
  context: ({ params }) => ({ orderQuery: ordersResource.queries.detail(params.orderId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.orderQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.number ?? 'Đơn hàng', 'Đơn hàng') }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Không tìm thấy đơn hàng"
      description="Không có đơn hàng nào với mã này."
      action={<ButtonLink to="/orders">Tất cả đơn hàng</ButtonLink>}
    />
  ),
  component: OrderPage,
})

/** Which dialog is open. */
type Open =
  | { name: 'pay' | 'refund' | 'add' | 'remove' | 'cancel' | 'return' | 'details' }
  | { name: 'ship' | 'tracking' | 'receive' | 'decline'; id: number }

type Step = { label: string; open: Open; needs: Permission }

/** What an order needs next, and what else can be done to it. */
function orderSteps(order: Order) {
  const cancelled = order.cancelledAt !== null
  const pay: Array<Step> =
    order.balance < 0
      ? [{ label: 'Ghi nhận thanh toán', open: { name: 'pay' }, needs: 'orders.pay' }]
      : []
  const refund: Array<Step> =
    order.paid > order.refunded
      ? [{ label: 'Hoàn tiền', open: { name: 'refund' }, needs: 'orders.refund' }]
      : []
  const waiting = cancelled ? [] : unshipped(order)
  const ship = waiting.map(({ id, deliveryMethod, location }): Step => {
    const label = deliveryMethod === 'shipping' ? 'Giao hàng' : 'Giao cho khách'
    return {
      label: waiting.length > 1 ? `${label} từ ${location}` : label,
      open: { name: 'ship', id },
      needs: 'orders.ship',
    }
  })
  const receive = order.returns
    .filter(({ status }) => status === 'open')
    .map(({ id, name }): Step => ({
      label: `Nhận hàng trả ${name}`,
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
      ? [{ label: 'Trả hàng', open: { name: 'return' }, needs: 'orders.return' } satisfies Step]
      : []),
    ...(cancelled
      ? []
      : [{ label: 'Thêm sản phẩm', open: { name: 'add' }, needs: 'orders.edit' } satisfies Step]),
    ...(ship.length > 0
      ? [{ label: 'Bớt sản phẩm', open: { name: 'remove' }, needs: 'orders.cancel' } satisfies Step]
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
        onSuccess: () => toast.success(archived ? 'Đã đưa về đơn đang mở.' : 'Đã lưu trữ.'),
        onError: (error) => toast.error(errorMessage(error)),
      },
    )

  return (
    <>
      <Menu>
        <MenuTrigger>Thao tác khác</MenuTrigger>
        <MenuContent>
          {more.map(({ label, open }) => (
            <MenuItem key={label} value={label} onSelect={() => onOpen(open)}>
              {label}
            </MenuItem>
          ))}
          <MenuItem value="print" onSelect={() => setPrinting(true)}>
            In phiếu giao hàng
          </MenuItem>
          {can('orders.edit') && !cancelled && !finished && (archived || !unshipped) && (
            <MenuItem value="archive" onSelect={toggleArchived}>
              {archived ? 'Bỏ lưu trữ' : 'Lưu trữ'}
            </MenuItem>
          )}
          {can('orders.cancel') && !cancelled && order.fulfillments.length === 0 && (
            <>
              <MenuSeparator />
              <MenuItem value="cancel" destructive onSelect={() => onOpen({ name: 'cancel' })}>
                Hủy đơn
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
          Lưu trữ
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
          Đơn trước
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
          Đơn tiếp theo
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
  const declining = open?.name === 'decline' && order.returns.find(({ id }) => id === open.id)
  const tracking = open?.name === 'tracking' && order.fulfillments.find(({ id }) => id === open.id)

  return (
    <div key={order.id} className="max-w-record space-y-page">
      <RecordHeader
        back={
          <ButtonLink to="/orders" variant="ghost" size="sm" className="flush-l">
            Tất cả đơn hàng
          </ButtonLink>
        }
        title={order.number}
        badges={
          <span className="flex flex-wrap gap-1.5">
            {cancelled && <Badge tone="red">Đã hủy</Badge>}
            {!cancelled && order.closedAt && <Badge>Đã lưu trữ</Badge>}
            <FinancialBadge status={order.financialStatus} />
            <FulfillmentBadge order={order} />
            <ReturnBadge status={order.returnStatus} />
          </span>
        }
        description={`${formatDateTime(order.createdAt)}, ${order.channel ? `từ ${order.channel}` : 'do nhân viên tạo'}`}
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
      {declining && <DeclineDialog order={order} record={declining} onClose={close} />}
      {tracking && <TrackingDialog order={order} parcel={tracking} onClose={close} />}
    </div>
  )
}

function Rows({ children }: { children: ReactNode }) {
  return <dl className="grid gap-2 px-card pt-3 pb-card text-sm">{children}</dl>
}

function Row({
  label,
  value,
  strong = false,
}: {
  label: ReactNode
  value: ReactNode
  strong?: boolean
}) {
  return (
    <div className={cn('flex items-baseline justify-between gap-4', strong && 'font-semibold')}>
      <dt className="min-w-0">{label}</dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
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
      <CardHeader title="Thanh toán" />
      <Rows>
        <Row label="Tạm tính" value={formatMoney(order.subtotal)} />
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
          label={shipping ? `Vận chuyển: ${shipping}` : 'Vận chuyển'}
          value={formatMoney(order.shippingTotal)}
        />
        {order.taxTotal > 0 && !order.taxIncluded && (
          <Row label="Thuế" value={formatMoney(order.taxTotal)} />
        )}
        <Row label="Tổng cộng" value={formatMoney(order.total)} strong />
        {order.taxTotal > 0 && order.taxIncluded && (
          <Row label="Trong đó thuế VAT" value={formatMoney(order.taxTotal)} />
        )}
        {order.currentTotal !== order.total && (
          <Row label="Sau thay đổi" value={formatMoney(order.currentTotal)} strong />
        )}
        <div className="my-1 border-t border-divider" />
        {transactions.map((transaction) => (
          <Row
            key={transaction.id}
            label={
              <>
                {transaction.kind === 'refund' ? 'Đã hoàn' : 'Đã trả'}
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
        {order.balance < 0 && (
          <Row label="Còn phải thu" value={formatMoney(-order.balance)} strong />
        )}
        {order.balance > 0 && (
          <Row label="Cần hoàn cho khách" value={formatMoney(order.balance)} strong />
        )}
        {can('orders.pay') && order.balance < 0 && <PaymentLinkButton order={order} />}
      </Rows>
    </Card>
  )
}

function ReturnCard({
  order,
  record,
  onReceive,
  onDecline,
}: {
  order: Order
  record: Order['returns'][number]
  onReceive: () => void
  onDecline: () => void
}) {
  const canReturn = useCan('orders.return')
  const closeReturn = useMutation(orderActions.closeReturn(order.id, record.id))
  const approve = useMutation(orderActions.approveReturn(order.id, record.id))
  const isOpen = record.status === 'open'
  const [statusLabel, statusTone] = returnStatusBadge(record.status)
  return (
    <Card>
      <CardHeader
        title={`Phiếu trả ${record.name}`}
        actions={
          canReturn && isOpen ? (
            <span className="flex gap-2">
              <Button
                disabled={closeReturn.isPending}
                onClick={() =>
                  closeReturn.mutate(undefined, {
                    onSuccess: () => toast.success(`Đã đóng ${record.name}.`),
                    onError: (error) => toast.error(errorMessage(error)),
                  })
                }
              >
                Không nhận thêm nữa
              </Button>
              <Button onClick={onReceive}>Nhận hàng</Button>
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <Badge tone={statusTone}>{statusLabel}</Badge>
              {canReturn && record.status === 'requested' && (
                <>
                  <Button disabled={approve.isPending} onClick={onDecline}>
                    Từ chối
                  </Button>
                  <Button
                    variant="primary"
                    disabled={approve.isPending}
                    onClick={() =>
                      approve.mutate(
                        {},
                        {
                          onSuccess: () => toast.success(`Đã duyệt ${record.name}.`),
                          onError: (error) => toast.error(errorMessage(error)),
                        },
                      )
                    }
                  >
                    Duyệt
                  </Button>
                </>
              )}
            </span>
          )
        }
      />
      <Rows>
        {record.lines.map((line) => (
          <Row
            key={line.id}
            label={
              <>
                {lineName(order, line.lineId)}
                <span className="block text-muted-foreground">
                  {returnReasonName(line.reason)}
                  {line.note && `: ${line.note}`}
                </span>
                {line.restockingFee > 0 && (
                  <span className="block text-muted-foreground">
                    Phí nhập lại kho {formatMoney(line.restockingFee)}
                  </span>
                )}
              </>
            }
            value={`Đã nhận ${formatCount(line.received)}/${formatCount(line.quantity)}`}
          />
        ))}
        {record.shippingFee > 0 && (
          <Row label="Phí gửi trả khách chịu" value={formatMoney(record.shippingFee)} />
        )}
        {record.declineReason && <p>Từ chối: {record.declineReason}</p>}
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
      <CardHeader title="Lãi của đơn" />
      <Rows>
        <Row label="Tiền hàng" value={formatMoney(goods)} />
        <Row label="Giá vốn" value={cost === null ? 'Chưa đủ' : formatMoney(-cost)} />
        {cost !== null && (
          <Row
            label={share === false ? 'Lãi gộp' : `Lãi gộp (${share}%)`}
            value={formatMoney(goods - cost)}
            strong
          />
        )}
        <p className="text-muted-foreground">
          {cost === null
            ? 'Có sản phẩm chưa có giá vốn. Nhập giá vốn ở trang sản phẩm thì đơn này sẽ tính được lãi.'
            : taxIncluded
              ? 'Tiền hàng đã trừ giảm giá, hàng trả và VAT. Chưa tính phí giao.'
              : 'Tiền hàng đã trừ giảm giá và hàng trả. Chưa tính phí giao và thuế.'}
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
        title="Khách hàng"
        actions={
          onEdit && (
            <Button
              size="sm"
              variant="ghost"
              className="flush-r"
              aria-label="Sửa liên hệ, địa chỉ và ghi chú"
              onClick={onEdit}
            >
              Sửa
            </Button>
          )
        }
      />
      <div className="space-y-4 px-card pt-3 pb-card text-sm break-words">
        <div>
          {order.customerId === null ? (
            <p className="font-medium">{order.customerName || 'Không có tên'}</p>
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
        {order.shippingAddress && <AddressBlock title="Giao đến" address={order.shippingAddress} />}
        {billing && <AddressBlock title="Địa chỉ thanh toán" address={billing} />}
        {order.note && (
          <div>
            <h3 className="text-muted-foreground">Ghi chú</h3>
            <p className="whitespace-pre-wrap">{order.note}</p>
          </div>
        )}
        {order.cancelledAt && (
          <div>
            <h3 className="text-muted-foreground">Đã hủy</h3>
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
      <CardHeader title="Nhật ký" />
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
