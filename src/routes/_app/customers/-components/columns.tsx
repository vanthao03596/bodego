import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import { customerStateLabels, customerStateTones } from '../../../../features/customers/model'
import { formatCount } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import { formatPhone } from '../../../../lib/phone'
import type { CustomerRow, CustomerSortKey } from '../../../../features/customers/model'
import { createdColumn } from '../../../../components/list'
import type { ListColumn } from '../../../../components/list'
import { m } from '../../../../lib/text'

export const columns: Array<ListColumn<CustomerRow, CustomerSortKey>> = [
  {
    id: 'name',
    header: m.name(),
    sortKey: 'name',
    value: ({ name }) => name,
    cell: (customer) => (
      <RowLink to="/customers/$customerId" params={{ customerId: customer.id }}>
        {customer.name}
      </RowLink>
    ),
  },
  {
    id: 'contact',
    phone: 'plain',
    header: m.contact(),
    className: 'text-muted-foreground',
    value: {
      Email: ({ email }) => email,
      [m.phone_number()]: ({ phone }) => phone && formatPhone(phone),
    },
    cell: ({ email, phone }) => [email, phone && formatPhone(phone)].filter(Boolean).join(', '),
  },
  {
    id: 'state',
    phone: 'plain',
    header: m.account(),
    value: ({ state }) => customerStateLabels[state],
    cell: ({ state }) => (
      <Badge tone={customerStateTones[state]}>{customerStateLabels[state]}</Badge>
    ),
  },
  {
    id: 'orderCount',
    header: m.orders(),
    sortKey: 'orderCount',
    sortFirst: 'desc',
    align: 'right',
    value: ({ orderCount }) => orderCount,
    cell: (customer) => formatCount(customer.orderCount),
  },
  {
    id: 'spent',
    header: m.paid(),
    sortKey: 'spent',
    sortFirst: 'desc',
    align: 'right',
    value: ({ spent }) => amountCell(spent),
    cell: (customer) => formatMoney(customer.spent),
  },
  createdColumn(m.customers_since()),
]
