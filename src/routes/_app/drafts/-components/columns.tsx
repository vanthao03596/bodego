import { RowLink } from '../../../../components/links'
import { formatCount, formatDateTime } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import type { DraftSortKey, SavedDraftRow } from '../../../../features/orders/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<SavedDraftRow, DraftSortKey>> = [
  {
    id: 'customer',
    header: 'Khách hàng',
    sortKey: 'customer',
    cell: ({ id, customer, contact }) => (
      <>
        <RowLink to="/orders/new" search={{ draft: id }}>
          {customer || 'Chưa có tên'}
        </RowLink>
        {contact && contact !== customer && (
          <span className="block text-muted-foreground">{contact}</span>
        )}
      </>
    ),
  },
  { id: 'channel', header: 'Kênh', cell: ({ channel }) => channel },
  {
    id: 'updatedAt',
    phone: 'plain',
    header: 'Sửa lần cuối',
    sortKey: 'updatedAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    cell: ({ updatedAt }) => formatDateTime(updatedAt),
  },
  { id: 'items', header: 'Số lượng', align: 'right', cell: (row) => formatCount(row.itemCount) },
  {
    id: 'subtotal',
    phone: 'aside',
    header: 'Tạm tính',
    sortKey: 'subtotal',
    sortFirst: 'desc',
    align: 'right',
    cell: ({ subtotal }) => formatMoney(subtotal),
  },
]
