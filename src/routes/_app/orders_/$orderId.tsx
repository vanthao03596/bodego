import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import type { ReactNode } from 'react'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { Badge, Card, CardHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { addressLines } from '../../../features/customers/model'
import type { Address } from '../../../features/customers/model'
import { orderActions, ordersResource } from '../../../features/orders/api'
import { FinancialBadge, FulfillmentBadge, ReturnBadge } from '../../../features/orders/badges'
import { DetailsDialog } from '../../../features/orders/details-dialog'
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
  lineName,
} from '../../../features/orders/dialogs'
import {
  cancelReasonName,
  describeEvent,
  gatewayName,
  returnReasonName,
  returnStatusBadge,
  transactionStatusName,
} from '../../../features/orders/model'
import type { Order } from '../../../features/orders/model'
import { propertyLabel } from '../../../features/orders/draft'
import { PaymentLinkButton } from '../../../features/orders/payment-link'
import { variantName } from '../../../features/products/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { formatCount, formatDate, formatDateTime } from '../../../lib/format'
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

function OrderPage() {
  const { orderQuery } = Route.useRouteContext()
  const { data: order } = useSuspenseQuery(orderQuery)
  const canEdit = useCanEdit()
  const [open, setOpen] = useState<Open | null>(null)
  const close = () => setOpen(null)

  const toShip = order.fulfillmentOrders.filter(({ lines }) =>
    lines.some(({ remaining }) => remaining > 0),
  )
  const cancelled = order.cancelledAt !== null
  const canReturn = order.fulfillments.some(({ lines }) =>
    lines.some(({ returnable }) => returnable > 0),
  )
  // Also once nothing is left to ship: the dialog closes itself when it's done.
  const shipping = open?.name === 'ship' && order.fulfillmentOrders.find(({ id }) => id === open.id)
  const receiving = open?.name === 'receive' && order.returns.find(({ id }) => id === open.id)
  const declining = open?.name === 'decline' && order.returns.find(({ id }) => id === open.id)
  const tracking = open?.name === 'tracking' && order.fulfillments.find(({ id }) => id === open.id)

  return (
    <div key={order.id} className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/orders" variant="ghost" size="sm" className="-ml-2.5">
            Tất cả đơn hàng
          </ButtonLink>
        }
        title={order.number}
        badges={
          <span className="flex flex-wrap gap-1.5">
            {cancelled && <Badge tone="red">Đã hủy</Badge>}
            {!cancelled && order.closedAt && <Badge>Đã lưu trữ</Badge>}
            <FinancialBadge status={order.financialStatus} />
            <FulfillmentBadge status={order.fulfillmentStatus} />
            <ReturnBadge status={order.returnStatus} />
          </span>
        }
        description={`${formatDateTime(order.createdAt)}, ${order.channel ? `từ ${order.channel}` : 'do nhân viên tạo'}`}
        actions={
          canEdit && (
            <>
              {canReturn && (
                <Button size="sm" onClick={() => setOpen({ name: 'return' })}>
                  Trả hàng
                </Button>
              )}
              {!cancelled && (
                <Button size="sm" onClick={() => setOpen({ name: 'add' })}>
                  Thêm sản phẩm
                </Button>
              )}
              {toShip.length > 0 && !cancelled && (
                <Button size="sm" onClick={() => setOpen({ name: 'remove' })}>
                  Bớt sản phẩm
                </Button>
              )}
              {!cancelled && order.fulfillments.length === 0 && (
                <Button
                  size="sm"
                  className="text-red-700 dark:text-red-400"
                  onClick={() => setOpen({ name: 'cancel' })}
                >
                  Hủy đơn
                </Button>
              )}
              {!cancelled && <ArchiveButton order={order} />}
            </>
          )
        }
      />

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          {toShip.map((shipment) => (
            <Card key={shipment.id}>
              <CardHeader
                title={
                  shipment.deliveryMethod === 'shipping'
                    ? `Chờ giao từ ${shipment.location}`
                    : shipment.deliveryMethod === 'pickup'
                      ? `Chờ khách nhận tại ${shipment.location}`
                      : 'Chờ giao cho khách'
                }
                actions={
                  canEdit && (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => setOpen({ name: 'ship', id: shipment.id })}
                    >
                      {shipment.deliveryMethod === 'shipping' ? 'Giao hàng' : 'Giao cho khách'}
                    </Button>
                  )
                }
              />
              <Rows>
                {shipment.lines
                  .filter(({ remaining }) => remaining > 0)
                  .map((line) => (
                    <Row
                      key={line.id}
                      label={lineName(order, line.lineId)}
                      value={`× ${formatCount(line.remaining)}`}
                    />
                  ))}
              </Rows>
            </Card>
          ))}

          <ItemsCard order={order} />

          {order.returns.map((record) => (
            <ReturnCard
              key={record.id}
              order={order}
              record={record}
              onReceive={() => setOpen({ name: 'receive', id: record.id })}
              onDecline={() => setOpen({ name: 'decline', id: record.id })}
            />
          ))}

          {order.fulfillments.map((parcel) => (
            <Card key={parcel.id}>
              <CardHeader
                title={`Kiện hàng ${parcel.name}`}
                actions={
                  <span className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
                    {[
                      formatDate(parcel.createdAt),
                      [parcel.carrier, parcel.trackingNumber].filter(Boolean).join(' '),
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Sửa vận đơn của ${parcel.name}`}
                        onClick={() => setOpen({ name: 'tracking', id: parcel.id })}
                      >
                        Sửa
                      </Button>
                    )}
                  </span>
                }
              />
              <Rows>
                {parcel.lines.map((line) => (
                  <Row
                    key={line.fulfillmentOrderLineId}
                    label={lineName(order, line.lineId)}
                    value={`× ${formatCount(line.quantity)}`}
                  />
                ))}
              </Rows>
            </Card>
          ))}
        </div>

        <div className="min-w-0 space-y-6">
          <PaymentCard
            order={order}
            onPay={() => setOpen({ name: 'pay' })}
            onRefund={() => setOpen({ name: 'refund' })}
          />
          <CustomerCard
            order={order}
            onEdit={canEdit && !cancelled ? () => setOpen({ name: 'details' }) : undefined}
          />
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
  return <dl className="grid gap-2 px-5 pt-3 pb-5 text-sm">{children}</dl>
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

function ArchiveButton({ order }: { order: Order }) {
  const archive = useMutation(orderActions.archive(order.id))
  const archived = order.closedAt !== null
  return (
    <Button
      size="sm"
      disabled={archive.isPending}
      onClick={() =>
        archive.mutate(
          { archived: !archived },
          {
            onSuccess: () => toast.success(archived ? 'Đã đưa về đơn đang mở.' : 'Đã lưu trữ.'),
            onError: (error) => toast.error(errorMessage(error)),
          },
        )
      }
    >
      {archived ? 'Bỏ lưu trữ' : 'Lưu trữ'}
    </Button>
  )
}

function ItemsCard({ order }: { order: Order }) {
  return (
    <Card>
      <CardHeader title="Sản phẩm" />
      <ul className="divide-y divide-gray-100 px-5 pt-1 pb-2 text-sm dark:divide-gray-800">
        {order.lines.map((line) => {
          const name = variantName(line.title, line.variantTitle)
          const changes = [
            line.removed > 0 && `đã bớt ${formatCount(line.removed)}`,
            line.returned > 0 && `đã trả ${formatCount(line.returned)}`,
          ].filter(Boolean)
          return (
            <li key={line.id} className="flex items-start justify-between gap-4 py-3">
              <div className="min-w-0">
                {line.productId === null ? (
                  <p className="font-medium">{name}</p>
                ) : (
                  <Link
                    to="/products/$productId"
                    params={{ productId: line.productId }}
                    className="font-medium hover:underline"
                  >
                    {name}
                  </Link>
                )}
                {line.sku && <p className="text-gray-600 dark:text-gray-400">SKU {line.sku}</p>}
                {Object.entries(line.properties ?? {}).map(([key, value]) => (
                  <p key={key} className="text-gray-600 dark:text-gray-400">
                    {propertyLabel(key)}: {String(value)}
                  </p>
                ))}
                {changes.length > 0 && (
                  <p className="text-amber-800 dark:text-amber-300">{changes.join(', ')}</p>
                )}
              </div>
              <div className="shrink-0 text-right tabular-nums">
                <p>{formatMoney(line.unitPrice * line.quantity)}</p>
                <p className="text-gray-600 dark:text-gray-400">
                  {formatMoney(line.unitPrice)} × {formatCount(line.quantity)}
                </p>
              </div>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}

function PaymentCard({
  order,
  onPay,
  onRefund,
}: {
  order: Order
  onPay: () => void
  onRefund: () => void
}) {
  const canEdit = useCanEdit()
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
        <Row label="Thuế" value={formatMoney(order.taxTotal)} />
        <Row label="Tổng cộng" value={formatMoney(order.total)} strong />
        {order.currentTotal !== order.total && (
          <Row label="Sau thay đổi" value={formatMoney(order.currentTotal)} strong />
        )}
        <div className="my-1 border-t border-gray-100 dark:border-gray-800" />
        {transactions.map((transaction) => (
          <Row
            key={transaction.id}
            label={
              <>
                {transaction.kind === 'refund' ? 'Đã hoàn' : 'Đã trả'}
                {transaction.status !== 'success' &&
                  ` (${transactionStatusName(transaction.status)})`}
                <span className="block text-gray-600 dark:text-gray-400">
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
        {canEdit && (order.balance < 0 || order.paid > order.refunded) && (
          <div className="mt-2 flex flex-wrap gap-2">
            {order.balance < 0 && (
              <Button variant="primary" size="sm" onClick={onPay}>
                Ghi nhận thanh toán
              </Button>
            )}
            {order.balance < 0 && <PaymentLinkButton order={order} />}
            {order.paid > order.refunded && (
              <Button
                variant={order.balance > 0 ? 'primary' : 'secondary'}
                size="sm"
                onClick={onRefund}
              >
                Hoàn tiền
              </Button>
            )}
          </div>
        )}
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
  const canEdit = useCanEdit()
  const closeReturn = useMutation(orderActions.closeReturn(order.id, record.id))
  const approve = useMutation(orderActions.approveReturn(order.id, record.id))
  const isOpen = record.status === 'open'
  const [statusLabel, statusTone] = returnStatusBadge(record.status)
  return (
    <Card>
      <CardHeader
        title={`Phiếu trả ${record.name}`}
        actions={
          canEdit && isOpen ? (
            <span className="flex gap-2">
              <Button
                size="sm"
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
              <Button variant="primary" size="sm" onClick={onReceive}>
                Nhận hàng
              </Button>
            </span>
          ) : (
            <span className="flex items-center gap-2">
              <Badge tone={statusTone}>{statusLabel}</Badge>
              {canEdit && record.status === 'requested' && (
                <>
                  <Button size="sm" disabled={approve.isPending} onClick={onDecline}>
                    Từ chối
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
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
                <span className="block text-gray-600 dark:text-gray-400">
                  {returnReasonName(line.reason)}
                  {line.note && `: ${line.note}`}
                </span>
                {line.restockingFee > 0 && (
                  <span className="block text-gray-600 dark:text-gray-400">
                    Phí nhập lại kho {formatMoney(line.restockingFee)}
                  </span>
                )}
              </>
            }
            value={`${formatCount(line.received)} of ${formatCount(line.quantity)} received`}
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

function AddressBlock({ title, address }: { title: string; address: Address }) {
  return (
    <div>
      <h3 className="text-gray-600 dark:text-gray-400">{title}</h3>
      {addressLines(address).map((line, index) => (
        <p key={index}>{line}</p>
      ))}
    </div>
  )
}

function CustomerCard({ order, onEdit }: { order: Order; onEdit?: () => void }) {
  return (
    <Card>
      <CardHeader
        title="Khách hàng"
        actions={
          onEdit && (
            <Button
              size="sm"
              variant="ghost"
              aria-label="Sửa liên hệ, địa chỉ và ghi chú"
              onClick={onEdit}
            >
              Sửa
            </Button>
          )
        }
      />
      <div className="space-y-4 px-5 pt-3 pb-5 text-sm break-words">
        <div>
          {order.customerId === null ? (
            <p className="font-medium">{order.customerName || 'Không có tên'}</p>
          ) : (
            <Link
              to="/customers/$customerId"
              params={{ customerId: order.customerId }}
              className="font-medium hover:underline"
            >
              {order.customerName}
            </Link>
          )}
          {order.email && <p>{order.email}</p>}
          {order.phone && <p>{order.phone}</p>}
        </div>
        {order.shippingAddress && <AddressBlock title="Giao đến" address={order.shippingAddress} />}
        {order.billingAddress && (
          <AddressBlock title="Địa chỉ thanh toán" address={order.billingAddress} />
        )}
        {order.note && (
          <div>
            <h3 className="text-gray-600 dark:text-gray-400">Ghi chú</h3>
            <p className="whitespace-pre-wrap">{order.note}</p>
          </div>
        )}
        {order.cancelledAt && (
          <div>
            <h3 className="text-gray-600 dark:text-gray-400">Đã hủy</h3>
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
      <ol className="grid gap-3 px-5 pt-3 pb-5 text-sm">
        {order.events.map((event) => (
          <li key={event.id}>
            <p>{describeEvent(event)}</p>
            <p className="text-gray-600 dark:text-gray-400">
              {formatDateTime(event.createdAt)}
              {event.actor && `, ${event.actor}`}
            </p>
          </li>
        ))}
      </ol>
    </Card>
  )
}
