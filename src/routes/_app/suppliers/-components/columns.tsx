import type { ListColumn } from '../../../../components/list'
import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import { paymentTermsLabels } from '../../../../features/suppliers/model'
import type { Supplier, SupplierSortKey } from '../../../../features/suppliers/model'
import { formatCount, formatDate } from '../../../../lib/format'
import { t } from '../../../../lib/text'

export const columns: Array<ListColumn<Supplier, SupplierSortKey>> = [
  {
    id: 'name',
    header: t('Tên'),
    sortKey: 'name',
    value: ({ name }) => name,
    cell: ({ id, name, active }) => (
      <span className="flex flex-wrap items-center gap-2">
        <RowLink to="/suppliers/$supplierId" params={{ supplierId: id }}>
          {name}
        </RowLink>
        {!active && <Badge>{t('Ngừng dùng')}</Badge>}
      </span>
    ),
  },
  {
    id: 'contact',
    phone: 'plain',
    header: t('Liên hệ'),
    className: 'text-muted-foreground',
    value: {
      [t('Người liên hệ')]: ({ contactName }) => contactName,
      [t('Số điện thoại')]: ({ phone }) => phone,
      Email: ({ email }) => email,
    },
    cell: ({ contactName, phone, email }) =>
      [contactName, phone || email].filter(Boolean).join(', '),
  },
  {
    id: 'paymentTerms',
    header: t('Hạn thanh toán'),
    value: ({ paymentTerms }) => paymentTerms && paymentTermsLabels[paymentTerms],
    cell: ({ paymentTerms }) => paymentTerms && paymentTermsLabels[paymentTerms],
  },
  {
    id: 'orderCount',
    header: t('Đơn nhập // how many'),
    sortKey: 'orderCount',
    sortFirst: 'desc',
    align: 'right',
    value: ({ orderCount }) => orderCount,
    cell: ({ orderCount }) => formatCount(orderCount),
  },
  {
    id: 'createdAt',
    header: t('Ngày thêm'),
    sortKey: 'createdAt',
    sortFirst: 'desc',
    startsHidden: true,
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ createdAt }) => new Date(createdAt),
    cell: ({ createdAt }) => formatDate(createdAt),
  },
]
