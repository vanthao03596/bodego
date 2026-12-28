import { RowLink } from '../../../../components/links'
import { formatCount, formatDateTime } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import type { DraftSortKey, SavedDraftRow } from '../../../../features/orders/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<SavedDraftRow, DraftSortKey>> = [
  {
    id: 'customer',
    header: 'Khách hàng',
    sortKey: 'customer',
    value: {
      'Khách hàng': ({ customer }) => customer,
      'Liên hệ': ({ contact }) => contact,
    },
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
  {
    id: 'channel',
    header: 'Kênh',
    value: ({ channel }) => channel,
    cell: ({ channel }) => channel,
  },
  {
    id: 'updatedAt',
    phone: 'plain',
    header: 'Sửa lần cuối',
    sortKey: 'updatedAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ updatedAt }) => new Date(updatedAt),
    cell: ({ updatedAt }) => formatDateTime(updatedAt),
  },
  {
    id: 'items',
    header: 'Số lượng',
    align: 'right',
    value: ({ itemCount }) => itemCount,
    cell: (row) => formatCount(row.itemCount),
  },
  {
    id: 'subtotal',
    phone: 'aside',
    header: 'Tạm tính',
    sortKey: 'subtotal',
    sortFirst: 'desc',
    align: 'right',
    value: ({ subtotal }) => amountCell(subtotal),
    cell: ({ subtotal }) => formatMoney(subtotal),
  },
]
