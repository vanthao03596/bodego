import { RowLink } from '../../../../components/links'
import { OrderStatus } from '../../../../features/orders/badges'
import { QuickView } from './quick-view'
import { useCan } from '../../../../lib/auth/auth'
import { formatDateTime } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import { formatPhone } from '../../../../lib/phone'
import { placeName, shopPlaceLabel } from '../../../../features/customers/address'
import { useGatewayName } from '../../../../features/orders/api'
import { orderStatusNames } from '../../../../features/orders/model'
import type { OrderRow, OrderSortKey } from '../../../../features/orders/model'
import { createdColumn } from '../../../../components/list'
import type { ListColumn } from '../../../../components/list'
import { m } from '../../../../lib/text'

const columns: Array<ListColumn<OrderRow, OrderSortKey>> = [
  {
    id: 'number',
    header: m.order(),
    value: ({ number }) => number,
    cell: (order) => (
      <RowLink to="/orders/$orderId" params={{ orderId: order.id }}>
        {order.number}
      </RowLink>
    ),
  },
  createdColumn(m.date(), {
    phone: 'plain',
    cell: ({ createdAt }) => formatDateTime(createdAt),
  }),
  {
    id: 'customer',
    phone: 'plain',
    header: m.customer(),
    sortKey: 'customer',
    value: {
      [m.customer()]: ({ customer }) => customer,
      [m.phone_number()]: ({ phone }) => phone && formatPhone(phone),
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
    header: m.status(),
    value: {
      [m.orders_payment()]: (order) => orderStatusNames(order).financial,
      [m.delivery()]: (order) => orderStatusNames(order).fulfillment,
      [m.orders_returns()]: (order) => orderStatusNames(order).returned,
    },
    cell: (order) => <OrderStatus order={order} />,
  },
  {
    id: 'items',
    header: m.quantity(),
    align: 'right',
    value: ({ itemCount }) => itemCount,
    cell: (order) => <QuickView order={order} />,
  },
  {
    id: 'total',
    phone: 'aside',
    header: m.total(),
    sortKey: 'total',
    sortFirst: 'desc',
    align: 'right',
    value: ({ total }) => amountCell(total),
    cell: (order) => formatMoney(order.total),
  },
  {
    id: 'profit',
    header: m.gross_profit(),
    startsHidden: true,
    align: 'right',
    value: ({ profit }) => amountCell(profit),
    cell: ({ profit }) => profit !== null && formatMoney(profit),
  },
  {
    id: 'channel',
    header: m.channel(),
    startsHidden: true,
    value: ({ channel }) => channel,
    cell: ({ channel }) => channel,
  },
  {
    id: 'staff',
    header: m.orders_created_by(),
    startsHidden: true,
    value: ({ staff }) => staff,
    cell: ({ staff }) => staff,
  },
  {
    id: 'city',
    header: m.province(),
    startsHidden: true,
    value: ({ city }) => city && placeName(city),
    cell: ({ city }) => city && placeName(city),
  },
  {
    id: 'note',
    header: m.note(),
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

/** The columns that this person may see, and that make sense in the shop's country. */
export function useOrderColumns() {
  const costs = useCan('costs.view')
  const place = shopPlaceLabel()
  const gatewayName = useGatewayName()
  const way = ({ gateway }: OrderRow) => gateway && gatewayName(gateway)
  const gatewayColumn: (typeof columns)[number] = {
    id: 'gateway',
    header: m.reports_ways_to_pay(),
    startsHidden: true,
    value: way,
    cell: way,
  }
  return columns
    .flatMap((column) => (column.id === 'profit' ? [gatewayColumn, column] : column))
    .filter(({ id }) => (id !== 'profit' || costs) && (id !== 'city' || place))
    .map((column) => (column.id === 'city' && place ? { ...column, header: place } : column))
}
