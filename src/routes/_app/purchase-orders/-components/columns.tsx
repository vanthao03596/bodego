import type { ListColumn } from '../../../../components/list'
import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import {
  purchaseStatusLabels,
  purchaseStatusTones,
} from '../../../../features/purchase-orders/model'
import type { PurchaseRow, PurchaseSortKey } from '../../../../features/purchase-orders/model'
import { formatCount, formatDate, formatDayLong, fromLocalInput } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import { t } from '../../../../lib/text'

export const columns: Array<ListColumn<PurchaseRow, PurchaseSortKey>> = [
  {
    id: 'name',
    header: t('Đơn nhập'),
    value: {
      [t('Đơn nhập')]: ({ name }) => name,
      [t('Mã tham chiếu')]: ({ reference }) => reference,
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
    header: t('Nhà cung cấp // one'),
    sortKey: 'supplier',
    value: ({ supplier }) => supplier,
    cell: ({ supplier }) => supplier,
  },
  { id: 'to', header: t('Nhập về'), value: ({ to }) => to, cell: ({ to }) => to },
  {
    id: 'status',
    phone: 'aside',
    header: t('Trạng thái'),
    value: ({ status }) => purchaseStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={purchaseStatusTones[status]}>{purchaseStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'received',
    header: t('Đã nhận'),
    align: 'right',
    value: {
      [t('Đã nhận')]: ({ received }) => received,
      [t('Đã đặt')]: ({ quantity }) => quantity,
    },
    cell: ({ received, quantity }) => `${formatCount(received)}/${formatCount(quantity)}`,
  },
  {
    id: 'total',
    header: t('Tổng cộng'),
    sortKey: 'total',
    sortFirst: 'desc',
    align: 'right',
    value: ({ total }) => amountCell(total),
    cell: ({ total }) => formatMoney(total),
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
