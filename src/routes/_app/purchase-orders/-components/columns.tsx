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

export const columns: Array<ListColumn<PurchaseRow, PurchaseSortKey>> = [
  {
    id: 'name',
    header: 'Đơn nhập',
    value: { 'Đơn nhập': ({ name }) => name, 'Mã tham chiếu': ({ reference }) => reference },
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
    header: 'Nhà cung cấp',
    sortKey: 'supplier',
    value: ({ supplier }) => supplier,
    cell: ({ supplier }) => supplier,
  },
  { id: 'to', header: 'Nhập về', value: ({ to }) => to, cell: ({ to }) => to },
  {
    id: 'status',
    phone: 'aside',
    header: 'Trạng thái',
    value: ({ status }) => purchaseStatusLabels[status],
    cell: ({ status }) => (
      <Badge tone={purchaseStatusTones[status]}>{purchaseStatusLabels[status]}</Badge>
    ),
  },
  {
    id: 'received',
    header: 'Đã nhận',
    align: 'right',
    value: { 'Đã nhận': ({ received }) => received, 'Đã đặt': ({ quantity }) => quantity },
    cell: ({ received, quantity }) => `${formatCount(received)}/${formatCount(quantity)}`,
  },
  {
    id: 'total',
    header: 'Tổng cộng',
    sortKey: 'total',
    sortFirst: 'desc',
    align: 'right',
    value: ({ total }) => amountCell(total),
    cell: ({ total }) => formatMoney(total),
  },
  {
    id: 'expectedOn',
    header: 'Dự kiến',
    sortKey: 'expectedOn',
    className: 'whitespace-nowrap',
    value: ({ expectedOn }) => expectedOn && fromLocalInput(expectedOn),
    cell: ({ expectedOn }) => expectedOn && formatDayLong(expectedOn),
  },
  {
    id: 'createdAt',
    header: 'Ngày tạo',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ createdAt }) => new Date(createdAt),
    cell: ({ createdAt }) => formatDate(createdAt),
  },
]
