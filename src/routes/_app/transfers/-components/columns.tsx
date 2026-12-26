import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import {
  supplierLabel,
  transferStatusLabels,
  transferStatusTones,
} from '../../../../features/transfers/model'
import { formatCount, formatDate, formatDayLong } from '../../../../lib/format'
import type { TransferRow, TransferSortKey } from '../../../../features/transfers/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<TransferRow, TransferSortKey>> = [
  {
    id: 'id',
    header: 'Phiếu chuyển',
    cell: ({ id, reference }) => (
      <>
        <RowLink to="/transfers/$transferId" params={{ transferId: id }}>
          #{id}
        </RowLink>
        {reference && <span className="block text-muted-foreground">{reference}</span>}
      </>
    ),
  },
  { id: 'from', header: 'Từ', cell: ({ from }) => from ?? supplierLabel },
  { id: 'to', header: 'Đến', cell: ({ to }) => to },
  {
    id: 'status',
    phone: 'aside',
    header: 'Trạng thái',
    cell: ({ status }) => (
      <Badge tone={transferStatusTones[status]}>{transferStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'received',
    header: 'Đã nhận',
    align: 'right',
    cell: ({ received, quantity }) => `${formatCount(received)}/${formatCount(quantity)}`,
  },
  {
    id: 'expectedOn',
    header: 'Dự kiến',
    sortKey: 'expectedOn',
    className: 'whitespace-nowrap',
    cell: ({ expectedOn }) => expectedOn && formatDayLong(expectedOn),
  },
  {
    id: 'createdAt',
    header: 'Ngày gửi',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    cell: ({ createdAt }) => formatDate(createdAt),
  },
]
