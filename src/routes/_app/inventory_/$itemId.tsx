import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { DataTable } from '../../../components/data-table'
import type { Column } from '../../../components/data-table'
import { AreaLink, BackLink, ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { pageTitle } from '../../../config/app'
import { AdjustDialog } from './-components/adjust-dialog'
import { SetAsideDialog } from './-components/set-aside-dialog'
import { inventoryResource } from '../../../features/inventory/api'
import { movementReason } from '../../../features/inventory/model'
import type { InventoryItem } from '../../../features/inventory/model'
import { variantName } from '../../../features/products/model'
import { useCan } from '../../../lib/auth/auth'
import { formatCount, formatDateTime } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { idParam } from '../../../lib/routing'
import { m } from '../../../lib/text'

const title = (item: InventoryItem) => variantName(item.productTitle, item.variantTitle)

export const Route = createFileRoute('/_app/inventory_/$itemId')({
  params: idParam('itemId'),
  context: ({ params }) => ({ recordQuery: inventoryResource.queries.detail(params.itemId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [
      { title: pageTitle(loaderData ? title(loaderData) : m.inventory_item(), m.inventory()) },
    ],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={m.inventory_item_not_found()}
      description={m.inventory_theres_no_item()}
      action={<ButtonLink to="/inventory">{m.inventory()}</ButtonLink>}
    />
  ),
  component: InventoryItemPage,
})

const quantityLabels = {
  available: m.available(),
  committed: m.to_ship(),
  unavailable: m.set_aside(),
  onHand: m.in_stock(),
  incoming: m.incoming(),
}
type Quantity = keyof typeof quantityLabels

const levelColumns: Array<Column<InventoryItem['levels'][number]>> = [
  { id: 'location', header: m.location(), cell: (level) => level.location },
  ...(Object.keys(quantityLabels) as Array<Quantity>).map((id) => ({
    id,
    header: quantityLabels[id],
    align: 'right' as const,
    cell: (level: InventoryItem['levels'][number]) => formatCount(level[id]),
  })),
]

const movementColumns: Array<Column<InventoryItem['movements'][number]>> = [
  {
    id: 'createdAt',
    header: m.inventory_time(),
    className: 'whitespace-nowrap text-muted-foreground',
    cell: (movement) => formatDateTime(movement.createdAt),
  },
  {
    id: 'reason',
    header: m.inventory_what_happened(),
    cell: (movement) => (
      <>
        {movementReason(movement.reason)}
        {movement.orderId !== null && (
          <>
            {' '}
            <AreaLink
              needs="orders.view"
              to="/orders/$orderId"
              params={{ orderId: movement.orderId }}
            >
              {movement.orderNumber}
            </AreaLink>
          </>
        )}
        {movement.transferId !== null && (
          <>
            {' '}
            <Link
              to="/transfers/$transferId"
              params={{ transferId: movement.transferId }}
              className="text-link hover:underline"
            >
              #{movement.transferId}
            </Link>
          </>
        )}
      </>
    ),
  },
  { id: 'actor', header: m.inventory_who_did_it(), cell: (movement) => movement.actor ?? '' },
  { id: 'location', header: m.location(), cell: (movement) => movement.location },
  {
    id: 'state',
    header: m.inventory_kind_of_stock(),
    cell: ({ state }) => quantityLabels[state as Quantity] ?? state,
  },
  {
    id: 'delta',
    header: m.change(),
    align: 'right',
    cell: ({ delta }) => (delta > 0 ? `+${formatCount(delta)}` : formatCount(delta)),
  },
  {
    id: 'after',
    header: m.inventory_balance(),
    align: 'right',
    cell: (movement) => formatCount(movement.quantityAfter),
  },
]

function InventoryItemPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: item } = useSuspenseQuery(recordQuery)
  const [open, setOpen] = useState<'adjust' | 'set-aside' | null>(null)
  const close = () => setOpen(null)
  const canEdit = useCan('inventory.adjust')

  return (
    <div className="max-w-record space-y-page">
      <RecordHeader
        back={<BackLink to="/inventory">{m.inventory()}</BackLink>}
        title={title(item)}
        description={item.sku && `SKU ${item.sku}`}
        actions={
          <>
            <ButtonLink to="/products/$productId" params={{ productId: item.productId }}>
              {m.inventory_view_product()}
            </ButtonLink>
            {canEdit && item.levels.length > 0 && (
              <>
                <Button onClick={() => setOpen('set-aside')}>{m.set_aside()}</Button>
                <Button variant="primary" onClick={() => setOpen('adjust')}>
                  {m.inventory_adjust_stock()}
                </Button>
              </>
            )}
          </>
        }
      />
      <DataTable
        caption={m.inventory_stock_by_location()}
        columns={levelColumns}
        rows={item.levels}
        rowKey={(level) => level.locationId}
      />
      <section className="space-y-3">
        <h2 className="text-base font-semibold">{m.inventory_history()}</h2>
        {item.movements.length === 0 ? (
          <p className="text-sm text-muted-foreground">{m.inventory_no_changes_yet()}</p>
        ) : (
          <DataTable
            caption={m.inventory_stock_history()}
            columns={movementColumns}
            rows={item.movements}
            rowKey={(movement) => movement.id}
          />
        )}
      </section>
      {open === 'adjust' && <AdjustDialog item={item} onClose={close} />}
      {open === 'set-aside' && <SetAsideDialog item={item} onClose={close} />}
    </div>
  )
}
