import { RowLink } from '../../../../components/links'
import { OrderStatus } from '../../../../features/orders/badges'
import { QuickView } from './quick-view'
import { useCan } from '../../../../lib/auth/auth'
import { formatDateTime, formatPhone } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import { orderStatusNames } from '../../../../features/orders/model'
import type { OrderRow, OrderSortKey } from '../../../../features/orders/model'
import type { ListColumn } from '../../../../components/list'

const columns: Array<ListColumn<OrderRow, OrderSortKey>> = [
  {
    id: 'number',
    header: 'Đơn hàng',
    value: ({ number }) => number,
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
    value: ({ createdAt }) => new Date(createdAt),
    cell: (order) => formatDateTime(order.createdAt),
  },
  {
    id: 'customer',
    phone: 'plain',
    header: 'Khách hàng',
    sortKey: 'customer',
    value: {
      'Khách hàng': ({ customer }) => customer,
      'Số điện thoại': ({ phone }) => phone && formatPhone(phone),
    },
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
    value: {
      'Thanh toán': (order) => orderStatusNames(order).financial,
      'Giao hàng': (order) => orderStatusNames(order).fulfillment,
      'Trả hàng': (order) => orderStatusNames(order).returned,
    },
    cell: (order) => <OrderStatus order={order} />,
  },
  {
    id: 'items',
    header: 'Số lượng',
    align: 'right',
    value: ({ itemCount }) => itemCount,
    cell: (order) => <QuickView order={order} />,
  },
  {
    id: 'total',
    phone: 'aside',
    header: 'Tổng cộng',
    sortKey: 'total',
    sortFirst: 'desc',
    align: 'right',
    value: ({ total }) => amountCell(total),
    cell: (order) => formatMoney(order.total),
  },
  {
    id: 'profit',
    header: 'Lãi gộp',
    startsHidden: true,
    align: 'right',
    value: ({ profit }) => amountCell(profit),
    cell: ({ profit }) => profit !== null && formatMoney(profit),
  },
  {
    id: 'channel',
    header: 'Kênh bán',
    startsHidden: true,
    value: ({ channel }) => channel,
    cell: ({ channel }) => channel,
  },
  {
    id: 'staff',
    header: 'Nhân viên tạo',
    startsHidden: true,
    value: ({ staff }) => staff,
    cell: ({ staff }) => staff,
  },
  {
    id: 'city',
    header: 'Tỉnh thành',
    startsHidden: true,
    value: ({ city }) => city,
    cell: ({ city }) => city,
  },
  {
    id: 'note',
    header: 'Ghi chú',
    startsHidden: true,
    className: 'max-w-64',
    value: ({ note }) => note,
    cell: ({ note }) =>
      note && (
        <span title={note} className="line-clamp-2 break-words">
          {note}
        </span>
      ),
  },
]
const withoutProfit = columns.filter(({ id }) => id !== 'profit')

/** The columns that this person may see. */
export const useOrderColumns = () => (useCan('costs.view') ? columns : withoutProfit)
