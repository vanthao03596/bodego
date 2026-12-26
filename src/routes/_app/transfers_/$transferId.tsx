import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { ConfirmDialog } from '../../../components/confirm-dialog'
import { DataTable } from '../../../components/data-table'
import type { Column } from '../../../components/data-table'
import { FormDialog, closeWith } from '../../../components/form-dialog'
import { ButtonLink } from '../../../components/links'
import { Quantities, ScanField, useQuantities } from '../../../components/quantities'
import { RecordHeader, RecordPending } from '../../../components/record'
import { Badge } from '../../../components/ui'
import { pageTitle } from '../../../config/app'
import { variantName } from '../../../features/products/model'
import { transferActions, transfersResource } from '../../../features/transfers/api'
import {
  supplierLabel,
  transferStatusLabels,
  transferStatusTones,
} from '../../../features/transfers/model'
import type { Transfer } from '../../../features/transfers/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { formatCount, formatDateTime, formatDayLong } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'
import { useOnceKey } from '../../../lib/use-once-key'
import { errorMessage } from '../../../lib/utils'

export const Route = createFileRoute('/_app/transfers_/$transferId')({
  params: {
    parse: ({ transferId }) => ({ transferId: parseIdParam(transferId) }),
    stringify: ({ transferId }) => ({ transferId: String(transferId) }),
  },
  context: ({ params }) => ({ recordQuery: transfersResource.queries.detail(params.transferId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData ? `#${loaderData.id}` : 'Phiếu chuyển', 'Chuyển kho') }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Không tìm thấy phiếu chuyển"
      description="Không có phiếu chuyển nào với mã này."
      action={<ButtonLink to="/transfers">Tất cả phiếu chuyển</ButtonLink>}
    />
  ),
  component: TransferPage,
})

type Line = Transfer['lines'][number]
const lineName = ({ productTitle, variantTitle }: Line) =>
  productTitle === null ? 'Sản phẩm đã xóa' : variantName(productTitle, variantTitle)

const columns: Array<Column<Line>> = [
  {
    id: 'product',
    header: 'Sản phẩm',
    cell: (line) =>
      line.productTitle === null ? (
        lineName(line)
      ) : (
        <Link
          to="/inventory/$itemId"
          params={{ itemId: line.inventoryItemId }}
          className="font-medium hover:underline"
        >
          {lineName(line)}
        </Link>
      ),
  },
  {
    id: 'sku',
    header: 'SKU',
    className: 'text-gray-600 dark:text-gray-400',
    cell: ({ sku }) => sku,
  },
  { id: 'quantity', header: 'Đã gửi', align: 'right', cell: (line) => formatCount(line.quantity) },
  {
    id: 'received',
    header: 'Đã nhận',
    align: 'right',
    cell: (line) => formatCount(line.received),
  },
]

function TransferPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: transfer } = useSuspenseQuery(recordQuery)
  const canEdit = useCanEdit()
  const [open, setOpen] = useState<'receive' | 'cancel' | null>(null)
  const close = () => setOpen(null)

  return (
    <div key={transfer.id} className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/transfers" variant="ghost" size="sm" className="-ml-2.5">
            Tất cả phiếu chuyển
          </ButtonLink>
        }
        title={`Phiếu chuyển #${transfer.id}`}
        badges={
          <Badge tone={transferStatusTones[transfer.status]}>
            {transferStatusLabels[transfer.status]}
          </Badge>
        }
        description={`Từ ${transfer.from ?? supplierLabel.toLowerCase()} đến ${transfer.to}`}
        actions={
          canEdit &&
          transfer.status === 'in_transit' && (
            <>
              <Button
                size="sm"
                className="text-red-700 dark:text-red-400"
                onClick={() => setOpen('cancel')}
              >
                {transfer.received > 0 ? 'Hủy phần còn lại' : 'Hủy phiếu chuyển'}
              </Button>
              <Button size="sm" variant="primary" onClick={() => setOpen('receive')}>
                Nhận hàng
              </Button>
            </>
          )
        }
      />
      <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
        {(
          [
            ['Mã tham chiếu', transfer.reference],
            ['Dự kiến', transfer.expectedOn && formatDayLong(transfer.expectedOn)],
            [
              'Ngày tạo',
              [formatDateTime(transfer.createdAt), transfer.actor].filter(Boolean).join(', '),
            ],
            [
              transfer.status === 'cancelled' ? 'Đã hủy' : 'Đã nhận',
              transfer.closedAt && formatDateTime(transfer.closedAt),
            ],
          ] as const
        )
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt className="text-gray-600 dark:text-gray-400">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <DataTable
        caption="Sản phẩm"
        columns={columns}
        rows={transfer.lines}
        rowKey={(line) => line.id}
      />
      {open === 'receive' && <ReceiveDialog transfer={transfer} onClose={close} />}
      {open === 'cancel' && <CancelDialog transfer={transfer} onClose={close} />}
    </div>
  )
}

function ReceiveDialog({ transfer, onClose }: { transfer: Transfer; onClose: () => void }) {
  const key = useOnceKey()
  const quantities = useQuantities(
    transfer.lines
      .filter(({ quantity, received }) => quantity > received)
      .map((line) => ({
        key: line.id,
        label: lineName(line),
        max: line.quantity - line.received,
        sku: line.sku,
      })),
    'all',
  )
  const receive = useMutation(transferActions.receive(transfer.id))
  return (
    <FormDialog
      title={`Nhận tại ${transfer.to}`}
      submitLabel={
        quantities.counting
          ? `Nhận ${formatCount(quantities.count)}/${formatCount(quantities.total)} món`
          : 'Nhận hàng'
      }
      wide
      pending={receive.isPending}
      error={receive.error}
      disabled={quantities.picked.length === 0}
      onSubmit={() =>
        receive.mutate(
          {
            key,
            items: quantities.picked.map(({ row, quantity }) => ({ lineId: row.key, quantity })),
          },
          closeWith(onClose, `Đã nhập kho tại ${transfer.to}.`),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        Nếu còn thiếu, hãy nhập số đã nhận. Phần còn lại vẫn đang chuyển.
      </p>
      <ScanField quantities={quantities} />
      <Quantities quantities={quantities} />
    </FormDialog>
  )
}

function CancelDialog({ transfer, onClose }: { transfer: Transfer; onClose: () => void }) {
  const cancel = useMutation(transferActions.cancel(transfer.id))
  return (
    <ConfirmDialog
      title={transfer.received > 0 ? 'Hủy phần còn lại?' : 'Hủy phiếu chuyển này?'}
      description={
        transfer.from === null
          ? 'Hàng chưa đến sẽ không còn tính là sắp về. Không thể hoàn tác thao tác này.'
          : `Hàng chưa đến được trả về kho tại ${transfer.from}. Không thể hoàn tác thao tác này.`
      }
      cancelLabel="Giữ lại"
      confirmLabel="Hủy phiếu chuyển"
      pending={cancel.isPending}
      error={cancel.error ? errorMessage(cancel.error) : undefined}
      onCancel={onClose}
      onConfirm={() => cancel.mutate(undefined, closeWith(onClose, 'Đã hủy phiếu chuyển.'))}
    />
  )
}
