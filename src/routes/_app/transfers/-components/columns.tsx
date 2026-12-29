import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import {
  originOf,
  transferStatusLabels,
  transferStatusTones,
} from '../../../../features/transfers/model'
import { formatCount, formatDayLong, fromLocalInput } from '../../../../lib/format'
import type { TransferRow, TransferSortKey } from '../../../../features/transfers/model'
import { createdColumn } from '../../../../components/list'
import type { ListColumn } from '../../../../components/list'
import { m } from '../../../../lib/text'

export const columns: Array<ListColumn<TransferRow, TransferSortKey>> = [
  {
    id: 'id',
    header: m.transfers_transfer(),
    value: {
      [m.transfers_transfer()]: ({ id }) => `#${id}`,
      [m.reference()]: ({ reference }) => reference,
    },
    cell: ({ id, reference }) => (
      <>
        <RowLink to="/transfers/$transferId" params={{ transferId: id }}>
          #{id}
        </RowLink>
        {reference && <span className="block text-muted-foreground">{reference}</span>}
      </>
    ),
  },
  {
    id: 'from',
    header: m.transfers_from(),
    value: originOf,
    cell: originOf,
  },
  { id: 'to', header: m.transfers_to(), value: ({ to }) => to, cell: ({ to }) => to },
  {
    id: 'status',
    phone: 'aside',
    header: m.status(),
    value: ({ status }) => transferStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={transferStatusTones[status]}>{transferStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'received',
    header: m.received(),
    align: 'right',
    value: {
      [m.received()]: ({ received }) => received,
      [m.transfers_sent()]: ({ quantity }) => quantity,
    },
    cell: ({ received, quantity }) => `${formatCount(received)}/${formatCount(quantity)}`,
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
