import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { DataTable } from '../../../components/data-table'
import type { Column } from '../../../components/data-table'
import { ButtonLink } from '../../../components/links'
import { RecordHeader, RecordPending } from '../../../components/record'
import { pageTitle } from '../../../config/app'
import { AdjustDialog } from '../../../features/inventory/adjust-dialog'
import { SetAsideDialog } from '../../../features/inventory/set-aside-dialog'
import { inventoryResource } from '../../../features/inventory/api'
import { movementReason } from '../../../features/inventory/model'
import type { InventoryItem } from '../../../features/inventory/model'
import { variantName } from '../../../features/products/model'
import { useCanEdit } from '../../../lib/auth/auth'
import { formatCount, formatDateTime } from '../../../lib/format'
import { loadQuery } from '../../../lib/route-loading'
import { parseIdParam } from '../../../lib/routing'

const title = (item: InventoryItem) => variantName(item.productTitle, item.variantTitle)

export const Route = createFileRoute('/_app/inventory_/$itemId')({
  params: {
    parse: ({ itemId }) => ({ itemId: parseIdParam(itemId) }),
    stringify: ({ itemId }) => ({ itemId: String(itemId) }),
  },
  context: ({ params }) => ({ recordQuery: inventoryResource.queries.detail(params.itemId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData ? title(loaderData) : 'Mặt hàng', 'Tồn kho') }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title="Không tìm thấy mặt hàng"
      description="Không có mặt hàng nào với mã này. Có thể sản phẩm đã bị xóa."
      action={<ButtonLink to="/inventory">Tồn kho</ButtonLink>}
    />
  ),
  component: InventoryItemPage,
})

const levelColumns: Array<Column<InventoryItem['levels'][number]>> = [
  { id: 'location', header: 'Địa điểm', cell: (level) => level.location },
  {
    id: 'available',
    header: 'Có thể bán',
    align: 'right',
    cell: (level) => formatCount(level.available),
  },
  {
    id: 'committed',
    header: 'Chờ giao',
    align: 'right',
    cell: (level) => formatCount(level.committed),
  },
  {
    id: 'unavailable',
    header: 'Giữ lại',
    align: 'right',
    cell: (level) => formatCount(level.unavailable),
  },
  {
    id: 'onHand',
    header: 'Tồn thực tế',
    align: 'right',
    cell: (level) => formatCount(level.onHand),
  },
  {
    id: 'incoming',
    header: 'Sắp về',
    align: 'right',
    cell: (level) => formatCount(level.incoming),
  },
]

const stateLabels: Record<string, string> = {
  available: 'Có thể bán',
  committed: 'Chờ giao',
  unavailable: 'Giữ lại',
  incoming: 'Sắp về',
}

const movementColumns: Array<Column<InventoryItem['movements'][number]>> = [
  {
    id: 'createdAt',
    header: 'Thời điểm',
    className: 'whitespace-nowrap text-gray-600 dark:text-gray-400',
    cell: (movement) => formatDateTime(movement.createdAt),
  },
  {
    id: 'reason',
    header: 'Nội dung',
    cell: (movement) => (
      <>
        {movementReason(movement.reason)}
        {movement.orderId !== null && (
          <>
            {' '}
            <Link
              to="/orders/$orderId"
              params={{ orderId: movement.orderId }}
              className="text-blue-600 hover:underline dark:text-blue-400"
            >
              {movement.orderNumber}
            </Link>
          </>
        )}
        {movement.transferId !== null && (
          <>
            {' '}
            <Link
              to="/transfers/$transferId"
              params={{ transferId: movement.transferId }}
              className="text-blue-600 hover:underline dark:text-blue-400"
            >
              #{movement.transferId}
            </Link>
          </>
        )}
      </>
    ),
  },
  { id: 'actor', header: 'Người thực hiện', cell: (movement) => movement.actor ?? '' },
  { id: 'location', header: 'Địa điểm', cell: (movement) => movement.location },
  { id: 'state', header: 'Loại tồn', cell: ({ state }) => stateLabels[state] ?? state },
  {
    id: 'delta',
    header: 'Thay đổi',
    align: 'right',
    cell: ({ delta }) => (delta > 0 ? `+${formatCount(delta)}` : formatCount(delta)),
  },
  {
    id: 'after',
    header: 'Sau đó',
    align: 'right',
    cell: (movement) => formatCount(movement.quantityAfter),
  },
]

function InventoryItemPage() {
  const { recordQuery } = Route.useRouteContext()
  const { data: item } = useSuspenseQuery(recordQuery)
  const [open, setOpen] = useState<'adjust' | 'set-aside' | null>(null)
  const close = () => setOpen(null)
  const canEdit = useCanEdit()

  return (
    <div className="space-y-6">
      <RecordHeader
        back={
          <ButtonLink to="/inventory" variant="ghost" size="sm" className="-ml-2.5">
            Tồn kho
          </ButtonLink>
        }
        title={title(item)}
        description={item.sku && `SKU ${item.sku}`}
        actions={
          <>
            <ButtonLink to="/products/$productId" params={{ productId: item.productId }}>
              Xem sản phẩm
            </ButtonLink>
            {canEdit && item.levels.length > 0 && (
              <>
                <Button onClick={() => setOpen('set-aside')}>Giữ lại</Button>
                <Button variant="primary" onClick={() => setOpen('adjust')}>
                  Điều chỉnh tồn kho
                </Button>
              </>
            )}
          </>
        }
      />
      <DataTable
        caption="Tồn kho theo địa điểm"
        columns={levelColumns}
        rows={item.levels}
        rowKey={(level) => level.locationId}
      />
      <section className="space-y-3">
        <h2 className="text-base font-semibold">Lịch sử</h2>
        {item.movements.length === 0 ? (
          <p className="text-sm text-gray-600 dark:text-gray-400">Chưa có thay đổi nào.</p>
        ) : (
          <DataTable
            caption="Lịch sử tồn kho"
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
