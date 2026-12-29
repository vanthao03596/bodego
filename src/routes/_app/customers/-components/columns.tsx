import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import { customerStateLabels, customerStateTones } from '../../../../features/customers/model'
import { formatCount, formatDate } from '../../../../lib/format'
import { amountCell, formatMoney } from '../../../../lib/money'
import { formatPhone } from '../../../../lib/phone'
import type { CustomerRow, CustomerSortKey } from '../../../../features/customers/model'
import type { ListColumn } from '../../../../components/list'
import { t } from '../../../../lib/text'

export const columns: Array<ListColumn<CustomerRow, CustomerSortKey>> = [
  {
    id: 'name',
    header: t('Tên'),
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
    header: t('Liên hệ'),
    className: 'text-muted-foreground',
    value: {
      Email: ({ email }) => email,
      [t('Số điện thoại')]: ({ phone }) => phone && formatPhone(phone),
    },
    cell: ({ email, phone }) => [email, phone && formatPhone(phone)].filter(Boolean).join(', '),
  },
  {
    id: 'state',
    phone: 'plain',
    header: t('Tài khoản'),
    value: ({ state }) => customerStateLabels[state],
    cell: ({ state }) => (
      <Badge tone={customerStateTones[state]}>{customerStateLabels[state]}</Badge>
    ),
  },
  {
    id: 'orderCount',
    header: t('Đơn hàng'),
    sortKey: 'orderCount',
    sortFirst: 'desc',
    align: 'right',
    value: ({ orderCount }) => orderCount,
    cell: (customer) => formatCount(customer.orderCount),
  },
  {
    id: 'spent',
    header: t('Đã trả'),
    sortKey: 'spent',
    sortFirst: 'desc',
    align: 'right',
    value: ({ spent }) => amountCell(spent),
    cell: (customer) => formatMoney(customer.spent),
  },
  {
    id: 'createdAt',
    header: t('Từ ngày // a customer'),
    sortKey: 'createdAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ createdAt }) => new Date(createdAt),
    cell: (customer) => formatDate(customer.createdAt),
  },
]
