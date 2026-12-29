import { RowLink } from '../../../../components/links'
import { formatCount, formatDateTime } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import { formatPhone } from '../../../../lib/phone'
import type { DraftSortKey, SavedDraftRow } from '../../../../features/orders/model'
import type { ListColumn } from '../../../../components/list'
import { t } from '../../../../lib/text'

export const columns: Array<ListColumn<SavedDraftRow, DraftSortKey>> = [
  {
    id: 'customer',
    header: t('Khách hàng // one'),
    sortKey: 'customer',
    value: {
      [t('Khách hàng // one')]: ({ customer }) => formatPhone(customer),
      [t('Liên hệ')]: ({ contact }) => contact && formatPhone(contact),
    },
    cell: ({ id, customer, contact }) => (
      <>
        <RowLink to="/orders/new" search={{ draft: id }}>
          {formatPhone(customer) || t('Chưa có tên')}
        </RowLink>
        {contact && contact !== customer && (
          <span className="block text-muted-foreground">{formatPhone(contact)}</span>
        )}
      </>
    ),
  },
  {
    id: 'channel',
    header: t('Kênh'),
    value: ({ channel }) => channel,
    cell: ({ channel }) => channel,
  },
  {
    id: 'updatedAt',
    phone: 'plain',
    header: t('Sửa lần cuối'),
    sortKey: 'updatedAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ updatedAt }) => new Date(updatedAt),
    cell: ({ updatedAt }) => formatDateTime(updatedAt),
  },
  {
    id: 'items',
    header: t('Số lượng'),
    align: 'right',
    value: ({ itemCount }) => itemCount,
    cell: (row) => formatCount(row.itemCount),
  },
  {
    id: 'subtotal',
    phone: 'aside',
    header: t('Tạm tính'),
    sortKey: 'subtotal',
    sortFirst: 'desc',
    align: 'right',
    value: ({ subtotal }) => amountCell(subtotal),
    cell: ({ subtotal }) => formatMoney(subtotal),
  },
]
