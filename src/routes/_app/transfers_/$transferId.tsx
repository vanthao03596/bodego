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
import { AreaLink, BackLink, ButtonLink } from '../../../components/links'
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
import { counted, formatCount, formatDateTime, formatDayLong } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { errorMessage } from '../../../lib/utils'
import { ReceiveDialog } from './-components/receive-dialog'
import { TransferForm } from './-components/transfer-form'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/transfers_/$transferId')({
  params: idParam('transferId'),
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
      {
        title: pageTitle(loaderData ? `#${loaderData.id}` : m.transfers_transfer(), m.transfers()),
      },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.transfers_not_found()}
      description={m.transfers_theres_no_transfer()}
      action={<ButtonLink to="/transfers">{m.transfers_all_transfers()}</ButtonLink>}
    />
  ),
  component: TransferPage,
})

const back = <BackLink to="/transfers">{m.transfers_all_transfers()}</BackLink>
const nameOf = ({ id }: Transfer) => m.transfers_transfer_id({ id })
const StatusBadge = ({ transfer: { status } }: { transfer: Transfer }) => (
  <Badge tone={transferStatusTones[status]}>{transferStatusLabels[status]}</Badge>
)
/** Whether a part of it came, so that only the rest can be cancelled. */
const hasArrived = ({ received, rejected }: Transfer) => received + rejected > 0

const useSave = (id: number) => useMutation(transfersResource.mutations.update(id))

function TransferPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: transfer } = useSuspenseQuery(recordQuery)
  // Not in DraftPage: once it's sent that page is gone, and nothing would say that it worked.
  const save = useSave(transfer.id)
  return transfer.status === 'draft' ? (
    <DraftPage key={transfer.id} transfer={transfer} save={save} />
  ) : (
    <SentPage key={transfer.id} transfer={transfer} />
  )
}

function DraftPage({ transfer, save }: { transfer: Transfer; save: ReturnType<typeof useSave> }) {
  const { recordQuery } = Route.useRouteContext()
  const navigate = Route.useNavigate()
  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={back}
        title={nameOf(transfer)}
        badges={<StatusBadge transfer={transfer} />}
        description={m.transfers_nothing_has_left_yet()}
        actions={
          <DeleteButton
            needs="inventory.transfer"
            name={m.transfers_transfer_id_inline({ id: transfer.id })}
            description={m.this_draft_will_be_lost()}
            mutation={transfersResource.mutations.remove(transfer.id)}
            queryKey={recordQuery.queryKey}
            leave={() => navigate({ to: '/transfers', ignoreBlocker: true })}
          />
        }
      />
      <TransferForm
        values={toTransferForm(transfer)}
        record={transfer}
        submitLabel={m.transfers_start_transfer()}
        saving={save.isPending}
        error={save.error}
        onSubmit={(values, reset, opened) =>
          save.mutate(withSeen(values, opened, { items: 'lines' }), {
            onSuccess: (saved) => {
              reset(toTransferForm(saved))
              toast.success(
                values.draft
                  ? m.transfers_saved_draft_of_transfer({ id: saved.id })
                  : m.transfers_is_on_its_way({ id: saved.id }),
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
    header: m.product(),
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
    header: m.transfers_sent(),
    align: 'right',
    cell: (line) => formatCount(line.quantity),
  },
  {
    id: 'received',
    header: m.received(),
    align: 'right',
    cell: (line) => formatCount(line.received),
  },
]
/** Only there for transfers where it happened. */
const rejectedColumn: Column<TransferLine> = {
  id: 'rejected',
  header: m.decline(),
  align: 'right',
  cell: (line) => formatCount(line.rejected),
}
const cancelledColumn: Column<TransferLine> = {
  id: 'cancelled',
  header: m.transfers_cancelled(),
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
        description={m.transfers_from_to({
          from: transfer.from ?? transfer.supplier ?? m.transfers_supplier(),
          to: transfer.to,
        })}
        actions={
          moving && (
            <>
              <Button className="text-danger" onClick={() => setOpen('cancel')}>
                {hasArrived(transfer) ? m.transfers_cancel_rest() : m.transfers_cancel_transfer()}
              </Button>
              <Button variant="primary" onClick={() => setOpen('receive')}>
                {m.receive()}
              </Button>
            </>
          )
        }
      />
      <dl className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
        {(
          [
            [
              m.purchase_order(),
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
            [
              transfer.orderId ? m.order() : m.reference(),
              transfer.orderId ? (
                <AreaLink
                  needs="orders.view"
                  to="/orders/$orderId"
                  params={{ orderId: transfer.orderId }}
                >
                  {transfer.reference}
                </AreaLink>
              ) : (
                transfer.reference
              ),
            ],
            [m.expected(), transfer.expectedOn && formatDayLong(transfer.expectedOn)],
            [
              m.created(),
              [formatDateTime(transfer.createdAt), transfer.actor].filter(Boolean).join(', '),
            ],
            [
              transfer.status === 'cancelled' ? m.cancelled() : m.received(),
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
        caption={m.products()}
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
      <h2 className="text-base font-semibold">{m.transfers_times_received()}</h2>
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
                      line.accepted > 0 && m.transfers_received({ count: counted(line.accepted) }),
                      line.rejected > 0 && m.rejected({ count: counted(line.rejected) }),
                      line.cancelled > 0 && m.count_cancelled({ count: counted(line.cancelled) }),
                    ]
                      .filter(Boolean)
                      .join(', ')}
                    {line.note && ` (${line.note})`}
                    {line.costAfter !== null && (
                      <span className="block text-muted-foreground tabular-nums">
                        {line.costBefore === null
                          ? m.cost_amount({ amount: formatMoney(line.costAfter) })
                          : m.transfers_cost_before_after({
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
      title={
        hasArrived(transfer)
          ? m.transfers_cancel_rest_question()
          : m.transfers_cancel_this_transfer()
      }
      description={
        transfer.from === null
          ? m.transfers_what_hasnt_arrived_no_longer()
          : transfer.orderId
            ? m.transfers_order_may_wait_for_it({ from: transfer.from, number: transfer.reference })
            : m.transfers_what_hasnt_arrived_goes_back({ from: transfer.from })
      }
      cancelLabel={m.set_aside()}
      confirmLabel={
        hasArrived(transfer) ? m.transfers_cancel_rest() : m.transfers_cancel_transfer()
      }
      pending={cancel.isPending}
      error={cancel.error ? errorMessage(cancel.error) : undefined}
      onCancel={onClose}
      onConfirm={() =>
        cancel.mutate(
          undefined,
          closeWith(
            onClose,
            hasArrived(transfer) ? m.transfers_cancelled_rest() : m.transfers_cancelled_transfer(),
          ),
        )
      }
    />
  )
}
