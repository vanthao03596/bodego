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
import { Quantities, useQuantities } from '../../../components/quantities'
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
    meta: [{ title: pageTitle(loaderData ? `#${loaderData.id}` : 'Transfer', 'Transfers') }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Transfer not found"
      description="There's no transfer with that ID."
      action={<ButtonLink to="/transfers">All transfers</ButtonLink>}
    />
  ),
  component: TransferPage,
})

type Line = Transfer['lines'][number]
const lineName = ({ productTitle, variantTitle }: Line) =>
  productTitle === null ? 'Deleted product' : variantName(productTitle, variantTitle)

const columns: Array<Column<Line>> = [
  {
    id: 'product',
    header: 'Product',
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
  { id: 'quantity', header: 'Sent', align: 'right', cell: (line) => formatCount(line.quantity) },
  {
    id: 'received',
    header: 'Received',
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
            All transfers
          </ButtonLink>
        }
        title={`Transfer #${transfer.id}`}
        badges={
          <Badge tone={transferStatusTones[transfer.status]}>
            {transferStatusLabels[transfer.status]}
          </Badge>
        }
        description={`From ${transfer.from ?? supplierLabel.toLowerCase()} to ${transfer.to}`}
        actions={
          canEdit &&
          transfer.status === 'in_transit' && (
            <>
              <Button
                size="sm"
                className="text-red-700 dark:text-red-400"
                onClick={() => setOpen('cancel')}
              >
                {transfer.received > 0 ? 'Cancel the rest' : 'Cancel transfer'}
              </Button>
              <Button size="sm" variant="primary" onClick={() => setOpen('receive')}>
                Receive
              </Button>
            </>
          )
        }
      />
      <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
        {(
          [
            ['Reference', transfer.reference],
            ['Expected', transfer.expectedOn && formatDayLong(transfer.expectedOn)],
            [
              'Created',
              [formatDateTime(transfer.createdAt), transfer.actor].filter(Boolean).join(', '),
            ],
            [
              transfer.status === 'cancelled' ? 'Cancelled' : 'Received',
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
        caption="Products"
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
      .map((line) => ({ key: line.id, label: lineName(line), max: line.quantity - line.received })),
    'all',
  )
  const receive = useMutation(transferActions.receive(transfer.id))
  return (
    <FormDialog
      title={`Receive at ${transfer.to}`}
      submitLabel="Receive"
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
          closeWith(onClose, `Added to the stock at ${transfer.to}.`),
        )
      }
      onClose={onClose}
    >
      <p className="text-sm text-gray-600 dark:text-gray-400">
        If something is still missing, enter what arrived. The rest stays on its way.
      </p>
      <Quantities quantities={quantities} />
    </FormDialog>
  )
}

function CancelDialog({ transfer, onClose }: { transfer: Transfer; onClose: () => void }) {
  const cancel = useMutation(transferActions.cancel(transfer.id))
  return (
    <ConfirmDialog
      title={transfer.received > 0 ? 'Cancel the rest?' : 'Cancel this transfer?'}
      description={
        transfer.from === null
          ? "What hasn't arrived no longer counts as incoming. This can't be undone."
          : `What hasn't arrived goes back to the stock at ${transfer.from}. This can't be undone.`
      }
      cancelLabel="Keep it"
      confirmLabel="Cancel transfer"
      pending={cancel.isPending}
      error={cancel.error ? errorMessage(cancel.error) : undefined}
      onCancel={onClose}
      onConfirm={() => cancel.mutate(undefined, closeWith(onClose, 'Cancelled the transfer.'))}
    />
  )
}
