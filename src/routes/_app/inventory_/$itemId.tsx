import { useSuspenseQuery } from '@tanstack/react-query'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'

import { NotFoundPanel } from '../../../components/boundaries'
import { Button } from '../../../components/button'
import { DataTable } from '../../../components/data-table'
import type { Column } from '../../../components/data-table'
import { AreaLink, ButtonLink } from '../../../components/links'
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
import { parseIdParam } from '../../../lib/routing'
import { t } from '../../../lib/text'

const title = (item: InventoryItem) => variantName(item.productTitle, item.variantTitle)

export const Route = createFileRoute('/_app/inventory_/$itemId')({
  params: {
    parse: ({ itemId }) => ({ itemId: parseIdParam(itemId) }),
    stringify: ({ itemId }) => ({ itemId: String(itemId) }),
  },
  context: ({ params }) => ({ recordQuery: inventoryResource.queries.detail(params.itemId) }),
  loader: ({ context }) => loadQuery(context.queryClient, context.recordQuery),
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData ? title(loaderData) : t('Mặt hàng'), t('Tồn kho')) }],
  }),
  pendingComponent: RecordPending,
  notFoundComponent: () => (
    <NotFoundPanel
      title={t('Không tìm thấy mặt hàng')}
      description={t('Không có mặt hàng nào với mã này. Có thể sản phẩm đã bị xóa.')}
      action={<ButtonLink to="/inventory">{t('Tồn kho')}</ButtonLink>}
    />
  ),
  component: InventoryItemPage,
})

const levelColumns: Array<Column<InventoryItem['levels'][number]>> = [
  { id: 'location', header: t('Địa điểm // one'), cell: (level) => level.location },
  {
    id: 'available',
    header: t('Có thể bán'),
    align: 'right',
    cell: (level) => formatCount(level.available),
  },
  {
    id: 'committed',
    header: t('Chờ giao'),
    align: 'right',
    cell: (level) => formatCount(level.committed),
  },
  {
    id: 'unavailable',
    header: t('Giữ lại'),
    align: 'right',
    cell: (level) => formatCount(level.unavailable),
  },
  {
    id: 'onHand',
    header: t('Tồn thực tế'),
    align: 'right',
    cell: (level) => formatCount(level.onHand),
  },
  {
    id: 'incoming',
    header: t('Sắp về'),
    align: 'right',
    cell: (level) => formatCount(level.incoming),
  },
]

const stateLabels: Record<string, string> = {
  available: t('Có thể bán'),
  committed: t('Chờ giao'),
  unavailable: t('Giữ lại'),
  incoming: t('Sắp về'),
}

const movementColumns: Array<Column<InventoryItem['movements'][number]>> = [
  {
    id: 'createdAt',
    header: t('Thời điểm'),
    className: 'whitespace-nowrap text-muted-foreground',
    cell: (movement) => formatDateTime(movement.createdAt),
  },
  {
    id: 'reason',
    header: t('Nội dung // of a stock change'),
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
  { id: 'actor', header: t('Người thực hiện'), cell: (movement) => movement.actor ?? '' },
  { id: 'location', header: t('Địa điểm // one'), cell: (movement) => movement.location },
  { id: 'state', header: t('Loại tồn'), cell: ({ state }) => stateLabels[state] ?? state },
  {
    id: 'delta',
    header: t('Thay đổi'),
    align: 'right',
    cell: ({ delta }) => (delta > 0 ? `+${formatCount(delta)}` : formatCount(delta)),
  },
  {
    id: 'after',
    header: t('Sau đó'),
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
        back={
          <ButtonLink to="/inventory" variant="ghost" size="sm" className="flush-l">
            {t('Tồn kho')}
          </ButtonLink>
        }
        title={title(item)}
        description={item.sku && `SKU ${item.sku}`}
        actions={
          <>
            <ButtonLink to="/products/$productId" params={{ productId: item.productId }}>
              {t('Xem sản phẩm')}
            </ButtonLink>
            {canEdit && item.levels.length > 0 && (
              <>
                <Button onClick={() => setOpen('set-aside')}>{t('Giữ lại')}</Button>
                <Button variant="primary" onClick={() => setOpen('adjust')}>
                  {t('Điều chỉnh tồn kho')}
                </Button>
              </>
            )}
          </>
        }
      />
      <DataTable
        caption={t('Tồn kho theo địa điểm')}
        columns={levelColumns}
        rows={item.levels}
        rowKey={(level) => level.locationId}
      />
      <section className="space-y-3">
        <h2 className="text-base font-semibold">{t('Lịch sử')}</h2>
        {item.movements.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('Chưa có thay đổi nào.')}</p>
        ) : (
          <DataTable
            caption={t('Lịch sử tồn kho')}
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
