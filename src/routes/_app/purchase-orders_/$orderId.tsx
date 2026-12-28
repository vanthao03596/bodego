import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { DataTable } from '../../../components/data-table'
import type { Column } from '../../../components/data-table'
import { AreaLink, ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { Badge, Card, CardHeader } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery } from '../../../features/inventory/api'
import { variantName } from '../../../features/products/model'
import { purchaseOrdersResource } from '../../../features/purchase-orders/api'
import {
  chargeKindLabels,
  purchaseStatusLabels,
  purchaseStatusTones,
  toPurchaseForm,
} from '../../../features/purchase-orders/model'
import type { PurchaseLine, PurchaseOrder } from '../../../features/purchase-orders/model'
import { activeSuppliersQuery } from '../../../features/suppliers/api'
import { paymentTermsLabels } from '../../../features/suppliers/model'
import { useCan } from '../../../lib/auth/auth'
import { withSeen } from '../../../lib/crud/seen'
import { formatCount, formatDateTime, formatDayLong, taxName } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { percentText } from '../../../lib/numbers'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { DetailsDialog } from './-components/details-dialog'
import { PurchaseOrderForm } from './-components/purchase-order-form'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/purchase-orders_/$orderId')({
  params: {
    parse: ({ orderId }) => ({ orderId: parseIdParam(orderId) }),
    stringify: ({ orderId }) => ({ orderId: String(orderId) }),
  },
  context: ({ params }) => ({ recordQuery: purchaseOrdersResource.queries.detail(params.orderId) }),
  loader: async ({ context }) => {
    const [order] = await Promise.all([
      loadQuery(context.queryClient, context.recordQuery),
      // For the form of a draft.
      loadQuery(context.queryClient, allLocationsQuery),
      loadQuery(context.queryClient, activeSuppliersQuery),
    ])
    return order
  },
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.name ?? t('Đơn nhập'), t('Đơn nhập hàng')) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy đơn nhập')}
      description={t('Không có đơn nhập nào với mã này. Có thể nó đã bị xóa.')}
      action={<ButtonLink to="/purchase-orders">{t('Tất cả đơn nhập')}</ButtonLink>}
    />
  ),
  component: PurchaseOrderPage,
})

const back = (
  <ButtonLink to="/purchase-orders" variant="ghost" size="sm" className="flush-l">
    {t('Tất cả đơn nhập')}
  </ButtonLink>
)

function PurchaseOrderPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: order } = useSuspenseQuery(recordQuery)
  return order.status === 'draft' ? (
    // Another order is another form.
    <DraftPage key={order.id} order={order} />
  ) : (
    <OrderedPage key={order.id} order={order} />
  )
}

const StatusBadge = ({ order: { status } }: { order: PurchaseOrder }) => (
  <Badge tone={purchaseStatusTones[status]}>{purchaseStatusLabels[status]}</Badge>
)

function DraftPage({ order }: { order: PurchaseOrder }) {
  const { recordQuery } = Route.useRouteContext()
  const navigate = Route.useNavigate()
  const save = useMutation(purchaseOrdersResource.mutations.update(order.id))
  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={back}
        title={order.name}
        badges={<StatusBadge order={order} />}
        description={t('Chưa đặt nên chưa tính là hàng đang về.')}
        actions={
          <DeleteButton
            needs="purchases.edit"
            name={order.name}
            description={t('Bản nháp này sẽ mất. Không thể hoàn tác thao tác này.')}
            mutation={purchaseOrdersResource.mutations.remove(order.id)}
            queryKey={recordQuery.queryKey}
            leave={() => navigate({ to: '/purchase-orders', ignoreBlocker: true })}
          />
        }
      />
      <PurchaseOrderForm
        values={toPurchaseForm(order)}
        record={order}
        ready
        saving={save.isPending}
        error={save.error}
        onSubmit={(_values, changes, reset, opened) =>
          save.mutate(withSeen(changes, opened), {
            onSuccess: (saved) => {
              reset(toPurchaseForm(saved))
              toast.success(
                changes.place
                  ? t('Đã đặt {name}.', { name: saved.name })
                  : t('Đã lưu nháp {name}.', { name: saved.name }),
              )
            },
          })
        }
      />
    </div>
  )
}

const lineName = ({ productTitle, variantTitle }: PurchaseLine) =>
  variantName(productTitle, variantTitle)

const columns: Array<Column<PurchaseLine>> = [
  {
    id: 'product',
    header: t('Sản phẩm // one'),
    cell: (line) => (
      <>
        {line.productId === null ? (
          <span className="font-medium">{lineName(line)}</span>
        ) : (
          <Link
            to="/inventory/$itemId"
            params={{ itemId: line.inventoryItemId }}
            className="font-medium hover:underline"
          >
            {lineName(line)}
          </Link>
        )}
        <span className="block text-xs text-muted-foreground">
          {[line.sku, line.supplierSku && t('NCC: {code}', { code: line.supplierSku })]
            .filter(Boolean)
            .join(', ')}
        </span>
      </>
    ),
  },
  { id: 'quantity', header: t('Đặt'), align: 'right', cell: (line) => formatCount(line.quantity) },
  {
    id: 'received',
    header: t('Đã nhận'),
    align: 'right',
    cell: ({ received, rejected, cancelled }) => (
      <>
        {formatCount(received)}
        {rejected > 0 && (
          <span className="block text-xs text-danger">
            {t('từ chối {count}', { count: formatCount(rejected) })}
          </span>
        )}
        {cancelled > 0 && (
          <span className="block text-xs text-muted-foreground">
            {t('hủy {count}', { count: formatCount(cancelled) })}
          </span>
        )}
      </>
    ),
  },
  {
    id: 'unitCost',
    header: t('Giá nhập'),
    align: 'right',
    cell: ({ unitCost, taxRateBps }) => (
      <>
        {formatMoney(unitCost)}
        {taxRateBps > 0 && (
          <span className="block text-xs text-muted-foreground">
            {taxName()} {percentText(taxRateBps)}%
          </span>
        )}
      </>
    ),
  },
  {
    id: 'landedUnitCost',
    header: t('Giá vốn nhập'),
    align: 'right',
    cell: ({ landedUnitCost }) => formatMoney(landedUnitCost),
  },
  {
    id: 'subtotal',
    header: t('Thành tiền'),
    align: 'right',
    cell: ({ subtotal }) => formatMoney(subtotal),
  },
]

function OrderedPage({ order }: { order: PurchaseOrder }) {
  const canEdit = useCan('purchases.edit')
  const canReceive = useCan('inventory.transfer')
  const [editing, setEditing] = useState(false)
  const open = order.status === 'ordered' || order.status === 'partial'
  const { transferId } = order
  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={back}
        title={order.name}
        badges={<StatusBadge order={order} />}
        description={t('Từ {supplier} về {to}', { supplier: order.supplier, to: order.to })}
        actions={
          <>
            {canEdit && (
              <ButtonLink to="/purchase-orders/new" search={{ from: order.id }}>
                {t('Đặt lại')}
              </ButtonLink>
            )}
            {transferId !== null &&
              (open && canReceive ? (
                <ButtonLink
                  to="/transfers/$transferId"
                  params={{ transferId }}
                  search={{ receive: true }}
                  variant="primary"
                >
                  {t('Nhận hàng')}
                </ButtonLink>
              ) : (
                <ButtonLink to="/transfers/$transferId" params={{ transferId }}>
                  {t('Xem phiếu nhận hàng')}
                </ButtonLink>
              ))}
          </>
        }
      />
      <div className="grid items-start gap-page lg:grid-cols-aside">
        <div className="min-w-0 space-y-page">
          <DataTable
            caption={t('Sản phẩm')}
            columns={columns}
            rows={order.lines}
            rowKey={(line) => line.id}
          />
          <TotalsCard order={order} />
        </div>
        <Card>
          <CardHeader
            title={t('Đơn nhập')}
            actions={
              canEdit && (
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  {t('Sửa')}
                </Button>
              )
            }
          />
          <Details order={order} />
        </Card>
      </div>
      {editing && <DetailsDialog order={order} onClose={() => setEditing(false)} />}
    </div>
  )
}

function Details({ order }: { order: PurchaseOrder }) {
  const rows = [
    [
      t('Nhà cung cấp // one'),
      <AreaLink
        key="supplier"
        needs="purchases.view"
        to="/suppliers/$supplierId"
        params={{ supplierId: order.supplierId }}
      >
        {order.supplier}
      </AreaLink>,
    ],
    [t('Nhập về'), order.to],
    [t('Ngày dự kiến'), order.expectedOn && formatDayLong(order.expectedOn)],
    [t('Hạn thanh toán'), order.paymentTerms && paymentTermsLabels[order.paymentTerms]],
    [t('Mã tham chiếu'), order.reference],
    [t('Ghi chú'), order.note],
    [
      taxName(),
      [order.taxIncluded && t('Đã gồm trong giá nhập'), order.taxInCost && t('Tính vào giá vốn')]
        .filter(Boolean)
        .join('. '),
    ],
    [t('Đặt lúc'), order.orderedAt && formatDateTime(order.orderedAt)],
    [t('Người tạo'), order.actor],
  ] as const
  return (
    <dl className="grid gap-3 px-card pt-3 pb-card text-sm">
      {rows
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="mt-0.5 break-words whitespace-pre-wrap">{value}</dd>
          </div>
        ))}
    </dl>
  )
}

function TotalsCard({ order }: { order: PurchaseOrder }) {
  const rows = [
    [t('Tiền hàng ({count} món)', { count: formatCount(order.quantity) }), order.goods],
    ...(order.taxIncluded ? [] : ([[taxName(), order.tax]] as const)),
    ...order.charges.map(
      ({ kind, amount }) =>
        [chargeKindLabels[kind], kind === 'discount' ? -amount : amount] as const,
    ),
  ] as const
  return (
    <Card>
      <CardHeader title={t('Tổng tiền')} />
      <dl className="grid gap-2 px-card pt-3 pb-card text-sm tabular-nums">
        {rows.map(([label, amount], index) => (
          <div key={index} className="flex justify-between gap-4">
            <dt>{label}</dt>
            <dd>{formatMoney(amount)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 text-base font-semibold">
          <dt>{t('Tổng cộng')}</dt>
          <dd>{formatMoney(order.total)}</dd>
        </div>
        {order.taxIncluded && order.tax > 0 && (
          <div className="flex justify-between gap-4">
            <dt>{t('Trong đó {tax}', { tax: taxName() })}</dt>
            <dd>{formatMoney(order.tax)}</dd>
          </div>
        )}
      </dl>
    </Card>
  )
}
