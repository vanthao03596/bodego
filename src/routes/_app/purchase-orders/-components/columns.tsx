import { createdColumn } from '../../../../components/list'
import type { ListColumn } from '../../../../components/list'
import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import {
  purchaseStatusLabels,
  purchaseStatusTones,
} from '../../../../features/purchase-orders/model'
import type { PurchaseRow, PurchaseSortKey } from '../../../../features/purchase-orders/model'
import { formatCount, formatDayLong, fromLocalInput } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import { m } from '../../../../lib/text'

export const columns: Array<ListColumn<PurchaseRow, PurchaseSortKey>> = [
  {
    id: 'name',
    header: m.purchase_order(),
    value: {
      [m.purchase_order()]: ({ name }) => name,
      [m.reference()]: ({ reference }) => reference,
    },
    cell: ({ id, name, reference }) => (
      <>
        <RowLink to="/purchase-orders/$orderId" params={{ orderId: id }}>
          {name}
        </RowLink>
        {reference && <span className="block text-muted-foreground">{reference}</span>}
      </>
    ),
  },
  {
    id: 'supplier',
    phone: 'plain',
    header: m.supplier(),
    sortKey: 'supplier',
    value: ({ supplier }) => supplier,
    cell: ({ supplier }) => supplier,
  },
  { id: 'to', header: m.deliver_to(), value: ({ to }) => to, cell: ({ to }) => to },
  {
    id: 'status',
    phone: 'aside',
    header: m.status(),
    value: ({ status }) => purchaseStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={purchaseStatusTones[status]}>{purchaseStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'received',
    header: m.received(),
    align: 'right',
    value: {
      [m.received()]: ({ received }) => received,
      [m.ordered()]: ({ quantity }) => quantity,
    },
    cell: ({ received, quantity }) => `${formatCount(received)}/${formatCount(quantity)}`,
  },
  {
    id: 'total',
    header: m.total(),
    sortKey: 'total',
    sortFirst: 'desc',
    align: 'right',
    value: ({ total }) => amountCell(total),
    cell: ({ total }) => formatMoney(total),
  },
  {
    id: 'expectedOn',
    header: m.expected(),
    sortKey: 'expectedOn',
    className: 'whitespace-nowrap',
    value: ({ expectedOn }) => expectedOn && fromLocalInput(expectedOn),
    cell: ({ expectedOn }) => expectedOn && formatDayLong(expectedOn),
  },
  createdColumn(m.created()),
]
