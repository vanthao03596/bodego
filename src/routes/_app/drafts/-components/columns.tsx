import { RowLink } from '../../../../components/links'
import { formatCount, formatDateTime } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import { formatPhone } from '../../../../lib/phone'
import type { DraftSortKey, SavedDraftRow } from '../../../../features/orders/model'
import type { ListColumn } from '../../../../components/list'
import { m } from '../../../../lib/text'

export const columns: Array<ListColumn<SavedDraftRow, DraftSortKey>> = [
  {
    id: 'customer',
    header: m.customer(),
    sortKey: 'customer',
    value: {
      [m.customer()]: ({ customer }) => formatPhone(customer),
      [m.contact()]: ({ contact }) => contact && formatPhone(contact),
    },
    cell: ({ id, customer, contact }) => (
      <>
        <RowLink to="/orders/new" search={{ draft: id }}>
          {formatPhone(customer) || m.drafts_no_name_yet()}
        </RowLink>
        {contact && contact !== customer && (
          <span className="block text-muted-foreground">{formatPhone(contact)}</span>
        )}
      </>
    ),
  },
  {
    id: 'channel',
    header: m.channel_short(),
    value: ({ channel }) => channel,
    cell: ({ channel }) => channel,
  },
  {
    id: 'updatedAt',
    phone: 'plain',
    header: m.drafts_last_changed(),
    sortKey: 'updatedAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ updatedAt }) => new Date(updatedAt),
    cell: ({ updatedAt }) => formatDateTime(updatedAt),
  },
  {
    id: 'items',
    header: m.quantity(),
    align: 'right',
    value: ({ itemCount }) => itemCount,
    cell: (row) => formatCount(row.itemCount),
  },
  {
    id: 'subtotal',
    phone: 'aside',
    header: m.subtotal(),
    sortKey: 'subtotal',
    sortFirst: 'desc',
    align: 'right',
    value: ({ subtotal }) => amountCell(subtotal),
    cell: ({ subtotal }) => formatMoney(subtotal),
  },
]
