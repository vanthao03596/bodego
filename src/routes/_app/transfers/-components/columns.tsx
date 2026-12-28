import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import {
  originOf,
  transferStatusLabels,
  transferStatusTones,
} from '../../../../features/transfers/model'
import { formatCount, formatDate, formatDayLong, fromLocalInput } from '../../../../lib/format'
import type { TransferRow, TransferSortKey } from '../../../../features/transfers/model'
import type { ListColumn } from '../../../../components/list'
import { t } from '../../../../lib/text'

export const columns: Array<ListColumn<TransferRow, TransferSortKey>> = [
  {
    id: 'id',
    header: t('Phiếu chuyển'),
    value: {
      [t('Phiếu chuyển')]: ({ id }) => `#${id}`,
      [t('Mã tham chiếu')]: ({ reference }) => reference,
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
    header: t('Từ'),
    value: originOf,
    cell: originOf,
  },
  { id: 'to', header: t('Đến'), value: ({ to }) => to, cell: ({ to }) => to },
  {
    id: 'status',
    phone: 'aside',
    header: t('Trạng thái'),
    value: ({ status }) => transferStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={transferStatusTones[status]}>{transferStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'received',
    header: t('Đã nhận'),
    align: 'right',
    value: {
      [t('Đã nhận')]: ({ received }) => received,
      [t('Đã gửi')]: ({ quantity }) => quantity,
    },
    cell: ({ received, quantity }) => `${formatCount(received)}/${formatCount(quantity)}`,
  },
  {
    id: 'expectedOn',
    header: t('Dự kiến'),
    sortKey: 'expectedOn',
    className: 'whitespace-nowrap',
    value: ({ expectedOn }) => expectedOn && fromLocalInput(expectedOn),
    cell: ({ expectedOn }) => expectedOn && formatDayLong(expectedOn),
  },
  {
    id: 'createdAt',
    header: t('Ngày tạo'),
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ createdAt }) => new Date(createdAt),
    cell: ({ createdAt }) => formatDate(createdAt),
  },
]
