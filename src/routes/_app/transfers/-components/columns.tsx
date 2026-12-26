import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import {
  supplierLabel,
  transferStatusLabels,
  transferStatusTones,
} from '../../../../features/transfers/model'
import { formatCount, formatDate, formatDayLong, fromDateKey } from '../../../../lib/format'
import type { TransferRow, TransferSortKey } from '../../../../features/transfers/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<TransferRow, TransferSortKey>> = [
  {
    id: 'id',
    header: 'Phiếu chuyển',
    value: {
      'Phiếu chuyển': ({ id }) => `#${id}`,
      'Mã tham chiếu': ({ reference }) => reference,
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
    header: 'Từ',
    value: ({ from }) => from ?? supplierLabel,
    cell: ({ from }) => from ?? supplierLabel,
  },
  { id: 'to', header: 'Đến', value: ({ to }) => to, cell: ({ to }) => to },
  {
    id: 'status',
    phone: 'aside',
    header: 'Trạng thái',
    value: ({ status }) => transferStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={transferStatusTones[status]}>{transferStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'received',
    header: 'Đã nhận',
    align: 'right',
    value: { 'Đã nhận': ({ received }) => received, 'Đã gửi': ({ quantity }) => quantity },
    cell: ({ received, quantity }) => `${formatCount(received)}/${formatCount(quantity)}`,
  },
  {
    id: 'expectedOn',
    header: 'Dự kiến',
    sortKey: 'expectedOn',
    className: 'whitespace-nowrap',
    value: ({ expectedOn }) => expectedOn && fromDateKey(expectedOn),
    cell: ({ expectedOn }) => expectedOn && formatDayLong(expectedOn),
  },
  {
    id: 'createdAt',
    header: 'Ngày gửi',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ createdAt }) => new Date(createdAt),
    cell: ({ createdAt }) => formatDate(createdAt),
  },
]
