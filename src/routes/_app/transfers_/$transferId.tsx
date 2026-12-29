import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { z } from 'zod'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { ConfirmDialog } from '../../../components/confirm-dialog'
import { DataTable } from '../../../components/data-table'
import type { Column } from '../../../components/data-table'
import { closeWith } from '../../../components/form-dialog'
import { AreaLink, ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { toast } from '../../../components/toaster'
import { Badge, Card } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { allLocationsQuery } from '../../../features/inventory/api'
import { transferActions, transfersResource } from '../../../features/transfers/api'
import {
  toTransferForm,
  transferLineName,
  transferStatusLabels,
  transferStatusTones,
} from '../../../features/transfers/model'
import type { Transfer, TransferLine } from '../../../features/transfers/model'
import { useCan } from '../../../lib/auth/auth'
import { withSeen } from '../../../lib/crud/seen'
import { formatCount, formatDateTime, formatDayLong } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { errorMessage } from '../../../lib/utils'
import { ReceiveDialog } from './-components/receive-dialog'
import { TransferForm } from './-components/transfer-form'
import { t } from '../../../lib/text'

export const Route = createFileRoute('/_app/transfers_/$transferId')({
  params: {
    parse: ({ transferId }) => ({ transferId: parseIdParam(transferId) }),
    stringify: ({ transferId }) => ({ transferId: String(transferId) }),
  },
  /** Opens with the dialog for what arrived. */
  validateSearch: z.object({ receive: z.boolean().optional().catch(undefined) }),
  context: ({ params }) => ({ recordQuery: transfersResource.queries.detail(params.transferId) }),
  loader: async ({ context }) => {
    const [transfer] = await Promise.all([
      loadQuery(context.queryClient, context.recordQuery),
      // For the form of a draft.
      loadQuery(context.queryClient, allLocationsQuery),
    ])
    return transfer
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: pageTitle(loaderData ? `#${loaderData.id}` : t('Phiếu chuyển'), t('Chuyển kho')) },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy phiếu chuyển')}
      description={t('Không có phiếu chuyển nào với mã này.')}
      action={<ButtonLink to="/transfers">{t('Tất cả phiếu chuyển')}</ButtonLink>}
    />
  ),
  component: TransferPage,
})

const back = (
  <ButtonLink to="/transfers" variant="ghost" size="sm" className="flush-l">
    {t('Tất cả phiếu chuyển')}
  </ButtonLink>
)
const nameOf = ({ id }: Transfer) => t('Phiếu chuyển #{id}', { id })
const StatusBadge = ({ transfer: { status } }: { transfer: Transfer }) => (
  <Badge tone={transferStatusTones[status]}>{transferStatusLabels[status]}</Badge>
)
/** Whether a part of it came, so that only the rest can be cancelled. */
const hasArrived = ({ received, rejected }: Transfer) => received + rejected > 0

function TransferPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: transfer } = useSuspenseQuery(recordQuery)
  return transfer.status === 'draft' ? (
    // Another transfer is another form.
    <DraftPage key={transfer.id} transfer={transfer} />
  ) : (
    <SentPage key={transfer.id} transfer={transfer} />
  )
}

function DraftPage({ transfer }: { transfer: Transfer }) {
  const { recordQuery } = Route.useRouteContext()
  const navigate = Route.useNavigate()
  const save = useMutation(transfersResource.mutations.update(transfer.id))
  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={back}
        title={nameOf(transfer)}
        badges={<StatusBadge transfer={transfer} />}
        description={t('Hàng chưa rời kho và chưa được tính là sắp về.')}
        actions={
          <DeleteButton
            needs="inventory.transfer"
            name={t('phiếu chuyển #{id}', { id: transfer.id })}
            description={t('Bản nháp này sẽ mất. Không thể hoàn tác thao tác này.')}
            mutation={transfersResource.mutations.remove(transfer.id)}
            queryKey={recordQuery.queryKey}
            leave={() => navigate({ to: '/transfers', ignoreBlocker: true })}
          />
        }
      />
      <TransferForm
        values={toTransferForm(transfer)}
        record={transfer}
        submitLabel={t('Bắt đầu chuyển')}
        saving={save.isPending}
        error={save.error}
        onSubmit={(values, reset, opened) =>
          save.mutate(withSeen(values, opened, { items: 'lines' }), {
            onSuccess: (saved) => {
              reset(toTransferForm(saved))
              toast.success(
                values.draft
                  ? t('Đã lưu nháp phiếu chuyển #{id}.', { id: saved.id })
                  : t('Phiếu chuyển #{id} đang trên đường.', { id: saved.id }),
              )
            },
          })
        }
      />
    </div>
  )
}

const columns: Array<Column<TransferLine>> = [
  {
    id: 'product',
    header: t('Sản phẩm // one'),
    cell: (line) =>
      line.productTitle === null ? (
        transferLineName(line)
      ) : (
        <Link
          to="/inventory/$itemId"
          params={{ itemId: line.inventoryItemId }}
          className="font-medium hover:underline"
        >
          {transferLineName(line)}
        </Link>
      ),
  },
  {
    id: 'sku',
    header: 'SKU',
    className: 'text-muted-foreground',
    cell: ({ sku }) => sku,
  },
  {
    id: 'quantity',
    header: t('Đã gửi'),
    align: 'right',
    cell: (line) => formatCount(line.quantity),
  },
  {
    id: 'received',
    header: t('Đã nhận'),
    align: 'right',
    cell: (line) => formatCount(line.received),
  },
]
/** Only there for transfers where it happened. */
const rejectedColumn: Column<TransferLine> = {
  id: 'rejected',
  header: t('Từ chối'),
  align: 'right',
  cell: (line) => formatCount(line.rejected),
}
const cancelledColumn: Column<TransferLine> = {
  id: 'cancelled',
  header: t('Hủy // a quantity'),
  align: 'right',
  cell: (line) => formatCount(line.cancelled),
}

function SentPage({ transfer }: { transfer: Transfer }) {
  const { receive } = Route.useSearch()
  const navigate = Route.useNavigate()
  const canEdit = useCan('inventory.transfer')
  const moving = canEdit && transfer.status === 'in_transit'
  const [open, setOpen] = useState<'receive' | 'cancel' | null>(
    receive && moving ? 'receive' : null,
  )
  const close = () => {
    setOpen(null)
    // So that a reload doesn't open it again.
    if (receive) void navigate({ search: {}, replace: true })
  }

  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={back}
        title={nameOf(transfer)}
        badges={<StatusBadge transfer={transfer} />}
        description={t('Từ {from} đến {to}', {
          from: transfer.from ?? transfer.supplier ?? t('nhà cung cấp'),
          to: transfer.to,
        })}
        actions={
          moving && (
            <>
              <Button className="text-danger" onClick={() => setOpen('cancel')}>
                {hasArrived(transfer) ? t('Hủy phần còn lại') : t('Hủy phiếu chuyển')}
              </Button>
              <Button variant="primary" onClick={() => setOpen('receive')}>
                {t('Nhận hàng')}
              </Button>
            </>
          )
        }
      />
      <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
        {(
          [
            [
              t('Đơn nhập'),
              transfer.purchaseOrderId && (
                <AreaLink
                  needs="purchases.view"
                  to="/purchase-orders/$orderId"
                  params={{ orderId: transfer.purchaseOrderId }}
                >
                  #PO{transfer.purchaseOrderId}
                </AreaLink>
              ),
            ],
            [t('Mã tham chiếu'), transfer.reference],
            [t('Dự kiến'), transfer.expectedOn && formatDayLong(transfer.expectedOn)],
            [
              t('Ngày tạo'),
              [formatDateTime(transfer.createdAt), transfer.actor].filter(Boolean).join(', '),
            ],
            [
              transfer.status === 'cancelled' ? t('Đã hủy') : t('Đã nhận'),
              transfer.closedAt && formatDateTime(transfer.closedAt),
            ],
          ] as const
        )
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <DataTable
        caption={t('Sản phẩm')}
        columns={[
          ...columns,
          ...(transfer.rejected > 0 ? [rejectedColumn] : []),
          ...(transfer.cancelled > 0 ? [cancelledColumn] : []),
        ]}
        rows={transfer.lines}
        rowKey={(line) => line.id}
      />
      <Receipts transfer={transfer} />
      {open === 'receive' && <ReceiveDialog transfer={transfer} onClose={close} />}
      {open === 'cancel' && <CancelDialog transfer={transfer} onClose={close} />}
    </div>
  )
}

/** What came in each time, and what that did to the cost of the goods. */
function Receipts({ transfer }: { transfer: Transfer }) {
  if (transfer.receipts.length === 0) return null
  const names = new Map(transfer.lines.map((line) => [line.id, transferLineName(line)]))
  return (
    <section className="space-y-3">
      <h2 className="text-base font-semibold">{t('Các lần nhận')}</h2>
      <Card>
        <ol className="divide-y divide-divider px-card text-sm">
          {transfer.receipts.map((receipt) => (
            <li key={receipt.id} className="grid gap-2 py-4">
              <p className="text-muted-foreground">
                {[formatDateTime(receipt.createdAt), receipt.actor].filter(Boolean).join(', ')}
              </p>
              <ul className="grid gap-2">
                {receipt.lines.map((line) => (
                  <li key={line.lineId}>
                    <span className="font-medium">{names.get(line.lineId)}</span>:{' '}
                    {[
                      line.accepted > 0 && t('nhận {count}', { count: formatCount(line.accepted) }),
                      line.rejected > 0 &&
                        t('từ chối {count}', { count: formatCount(line.rejected) }),
                      line.cancelled > 0 &&
                        t('hủy {count}', { count: formatCount(line.cancelled) }),
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    {line.note && ` (${line.note})`}
                    {line.costAfter !== null && (
                      <span className="block text-muted-foreground tabular-nums">
                        {line.costBefore === null
                          ? t('Giá vốn {amount}', { amount: formatMoney(line.costAfter) })
                          : t('Giá vốn {before} → {after}', {
                              before: formatMoney(line.costBefore),
                              after: formatMoney(line.costAfter),
                            })}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </Card>
    </section>
  )
}

function CancelDialog({ transfer, onClose }: { transfer: Transfer; onClose: () => void }) {
  const cancel = useMutation(transferActions.cancel(transfer.id))
  return (
    <ConfirmDialog
      title={hasArrived(transfer) ? t('Hủy phần còn lại?') : t('Hủy phiếu chuyển này?')}
      description={
        transfer.from === null
          ? t('Hàng chưa đến sẽ không còn tính là sắp về. Không thể hoàn tác thao tác này.')
          : t('Hàng chưa đến được trả về kho tại {from}. Không thể hoàn tác thao tác này.', {
              from: transfer.from,
            })
      }
      cancelLabel={t('Giữ lại')}
      confirmLabel={hasArrived(transfer) ? t('Hủy phần còn lại') : t('Hủy phiếu chuyển')}
      pending={cancel.isPending}
      error={cancel.error ? errorMessage(cancel.error) : undefined}
      onCancel={onClose}
      onConfirm={() =>
        cancel.mutate(
          undefined,
          closeWith(
            onClose,
            hasArrived(transfer) ? t('Đã hủy phần còn lại.') : t('Đã hủy phiếu chuyển.'),
          ),
        )
      }
    />
  )
}
