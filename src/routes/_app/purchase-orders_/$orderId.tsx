import { useMutation, useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { DataTable } from '../../../components/data-table'
import type { Column } from '../../../components/data-table'
import { AreaLink, BackLink, ButtonLink } from '../../../components/links'
import { DeleteButton, RecordHeader, RecordPending } from '../../../components/record'
import { Row, Rows } from '../../../components/rows'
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
import { counted, formatCount, formatDateTime, formatDayLong, taxName } from '../../../lib/format'
import { formatMoney } from '../../../lib/money'
import { percentText } from '../../../lib/numbers'
import { loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { DetailsDialog } from './-components/details-dialog'
import { PurchaseOrderForm } from './-components/purchase-order-form'
import { m } from '../../../lib/text'

export const Route = createFileRoute('/_app/purchase-orders_/$orderId')({
  params: idParam('orderId'),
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
    meta: [{ title: pageTitle(loaderData?.name ?? m.purchase_order(), m.purchase_orders()) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.purchase_orders_purchase_order_not_found()}
      description={m.purchase_orders_theres_no_purchase_order()}
      action={
        <ButtonLink to="/purchase-orders">{m.purchase_orders_all_purchase_orders()}</ButtonLink>
      }
    />
  ),
  component: PurchaseOrderPage,
})

const back = <BackLink to="/purchase-orders">{m.purchase_orders_all_purchase_orders()}</BackLink>

const useSave = (id: number) => useMutation(purchaseOrdersResource.mutations.update(id))

function PurchaseOrderPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: order } = useSuspenseQuery(recordQuery)
  // Not in DraftPage: once it's ordered that page is gone, and nothing would say that it worked.
  const save = useSave(order.id)
  return order.status === 'draft' ? (
    <DraftPage key={order.id} order={order} save={save} />
  ) : (
    <OrderedPage key={order.id} order={order} />
  )
}

const StatusBadge = ({ order: { status } }: { order: PurchaseOrder }) => (
  <Badge tone={purchaseStatusTones[status]}>{purchaseStatusLabels[status]}</Badge>
)

function DraftPage({ order, save }: { order: PurchaseOrder; save: ReturnType<typeof useSave> }) {
  const { recordQuery } = Route.useRouteContext()
  const navigate = Route.useNavigate()
  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={back}
        title={order.name}
        badges={<StatusBadge order={order} />}
        description={m.purchase_orders_not_ordered_yet()}
        actions={
          <DeleteButton
            needs="purchases.edit"
            name={order.name}
            description={m.this_draft_will_be_lost()}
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
                  ? m.purchase_orders_ordered_name({ name: saved.name })
                  : m.purchase_orders_saved_draft({ name: saved.name }),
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
    header: m.product(),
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
          {[
            line.sku,
            line.supplierSku && m.purchase_orders_suppliers_code({ code: line.supplierSku }),
          ]
            .filter(Boolean)
            .join(', ')}
        </span>
      </>
    ),
  },
  {
    id: 'quantity',
    header: m.purchase_orders_ordered(),
    align: 'right',
    cell: (line) => formatCount(line.quantity),
  },
  {
    id: 'received',
    header: m.received(),
    align: 'right',
    cell: ({ received, rejected, cancelled }) => (
      <>
        {formatCount(received)}
        {rejected > 0 && (
          <span className="block text-xs text-danger">
            {m.rejected({ count: counted(rejected) })}
          </span>
        )}
        {cancelled > 0 && (
          <span className="block text-xs text-muted-foreground">
            {m.count_cancelled({ count: counted(cancelled) })}
          </span>
        )}
      </>
    ),
  },
  {
    id: 'unitCost',
    header: m.purchase_orders_purchase_price(),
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
    header: m.purchase_orders_landed_cost(),
    align: 'right',
    cell: ({ landedUnitCost }) => formatMoney(landedUnitCost),
  },
  {
    id: 'subtotal',
    header: m.purchase_orders_line_total(),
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
        description={m.purchase_orders_from_to({ supplier: order.supplier, to: order.to })}
        actions={
          <>
            {canEdit && (
              <ButtonLink to="/purchase-orders/new" search={{ from: order.id }}>
                {m.purchase_orders_order_again()}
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
                  {m.receive()}
                </ButtonLink>
              ) : (
                <ButtonLink to="/transfers/$transferId" params={{ transferId }}>
                  {m.purchase_orders_see_transfer()}
                </ButtonLink>
              ))}
          </>
        }
      />
      <div className="grid items-start gap-page lg:grid-cols-aside">
        <div className="min-w-0 space-y-page">
          <DataTable
            caption={m.products()}
            columns={columns}
            rows={order.lines}
            rowKey={(line) => line.id}
          />
          <TotalsCard order={order} />
        </div>
        <Card>
          <CardHeader
            title={m.purchase_order()}
            actions={
              canEdit && (
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  {m.edit()}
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
      m.supplier(),
      <AreaLink
        key="supplier"
        needs="purchases.view"
        to="/suppliers/$supplierId"
        params={{ supplierId: order.supplierId }}
      >
        {order.supplier}
      </AreaLink>,
    ],
    [m.deliver_to(), order.to],
    [m.expected_date(), order.expectedOn && formatDayLong(order.expectedOn)],
    [m.payment_terms(), order.paymentTerms && paymentTermsLabels[order.paymentTerms]],
    [m.reference(), order.reference],
    [m.note(), order.note],
    [
      taxName(),
      [
        order.taxIncluded && m.purchase_orders_included_in_purchase_prices(),
        order.taxInCost && m.purchase_orders_added_to_cost(),
      ]
        .filter(Boolean)
        .join('. '),
    ],
    [m.purchase_orders_ordered_on(), order.orderedAt && formatDateTime(order.orderedAt)],
    [m.purchase_orders_created_by(), order.actor],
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
  return (
    <Card>
      <CardHeader title={m.purchase_orders_grand_total()} />
      <Rows>
        <Row
          label={m.purchase_orders_goods_items({ count: counted(order.quantity) })}
          value={formatMoney(order.goods)}
        />
        {!order.taxIncluded && <Row label={taxName()} value={formatMoney(order.tax)} />}
        {order.charges.map(({ kind, amount }, index) => (
          <Row
            key={index}
            label={chargeKindLabels[kind]}
            value={formatMoney(kind === 'discount' ? -amount : amount)}
          />
        ))}
        <Row label={m.total()} value={formatMoney(order.total)} strong className="text-base" />
        {order.taxIncluded && order.tax > 0 && (
          <Row
            label={m.purchase_orders_includes_tax({ tax: taxName() })}
            value={formatMoney(order.tax)}
          />
        )}
      </Rows>
    </Card>
  )
}
