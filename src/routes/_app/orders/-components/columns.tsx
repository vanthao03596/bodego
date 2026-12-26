import { RowLink } from '../../../../components/links'
import { OrderStatus } from '../../../../features/orders/badges'
import { QuickView } from './quick-view'
import { formatDateTime, formatPhone } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import type { OrderRow, OrderSortKey } from '../../../../features/orders/model'
import type { ListColumn } from '../../../../components/list'

export const columns: Array<ListColumn<OrderRow, OrderSortKey>> = [
  {
    id: 'number',
    header: 'Đơn hàng',
    cell: (order) => (
      <RowLink to="/orders/$orderId" params={{ orderId: order.id }}>
        {order.number}
      </RowLink>
    ),
  },
  {
    id: 'createdAt',
    phone: 'plain',
    header: 'Ngày',
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    cell: (order) => formatDateTime(order.createdAt),
  },
  {
    id: 'customer',
    phone: 'plain',
    header: 'Khách hàng',
    sortKey: 'customer',
    cell: ({ customer, phone }) => (
      <span className="gap-x-2 md:flex md:flex-wrap">
        {customer}
        {phone && phone !== customer && (
          <span className="block text-muted-foreground tabular-nums">{formatPhone(phone)}</span>
        )}
      </span>
    ),
  },
  {
    id: 'status',
    phone: 'plain',
    header: 'Trạng thái',
    cell: (order) => <OrderStatus order={order} />,
  },
  {
    id: 'items',
    header: 'Số lượng',
    align: 'right',
    cell: (order) => <QuickView order={order} />,
  },
  {
    id: 'total',
    phone: 'aside',
    header: 'Tổng cộng',
    sortKey: 'total',
    sortFirst: 'desc',
    align: 'right',
    cell: (order) => formatMoney(order.total),
  },
  {
    id: 'channel',
    header: 'Kênh bán',
    startsHidden: true,
    cell: ({ channel }) => channel,
  },
  {
    id: 'city',
    header: 'Tỉnh thành',
    startsHidden: true,
    cell: ({ city }) => city,
  },
  {
    id: 'note',
    header: 'Ghi chú',
    startsHidden: true,
    className: 'max-w-64',
    cell: ({ note }) =>
      note && (
        <span title={note} className="line-clamp-2 break-words">
          {note}
        </span>
      ),
  },
]
