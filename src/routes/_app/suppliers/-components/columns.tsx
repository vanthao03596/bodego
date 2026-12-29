import { createdColumn } from '../../../../components/list'
import type { ListColumn } from '../../../../components/list'
import { RowLink } from '../../../../components/links'
import { Badge } from '../../../../components/ui'
import { paymentTermsLabels } from '../../../../features/suppliers/model'
import type { Supplier, SupplierSortKey } from '../../../../features/suppliers/model'
import { formatCount } from '../../../../lib/format'
import { m } from '../../../../lib/text'

export const columns: Array<ListColumn<Supplier, SupplierSortKey>> = [
  {
    id: 'name',
    header: m.name(),
    sortKey: 'name',
    value: ({ name }) => name,
    cell: ({ id, name, active }) => (
      <span className="flex flex-wrap items-center gap-2">
        <RowLink to="/suppliers/$supplierId" params={{ supplierId: id }}>
          {name}
        </RowLink>
        {!active && <Badge>{m.suppliers_no_longer_used()}</Badge>}
      </span>
    ),
  },
  {
    id: 'contact',
    phone: 'plain',
    header: m.contact(),
    className: 'text-muted-foreground',
    value: {
      [m.contact_person()]: ({ contactName }) => contactName,
      [m.phone_number()]: ({ phone }) => phone,
      Email: ({ email }) => email,
    },
    cell: ({ contactName, phone, email }) =>
      [contactName, phone || email].filter(Boolean).join(', '),
  },
  {
    id: 'paymentTerms',
    header: m.payment_terms(),
    value: ({ paymentTerms }) => paymentTerms && paymentTermsLabels[paymentTerms],
    cell: ({ paymentTerms }) => paymentTerms && paymentTermsLabels[paymentTerms],
  },
  {
    id: 'orderCount',
    header: m.suppliers_purchase_orders(),
    sortKey: 'orderCount',
    sortFirst: 'desc',
    align: 'right',
    value: ({ orderCount }) => orderCount,
    cell: ({ orderCount }) => formatCount(orderCount),
  },
  createdColumn(m.suppliers_added(), { startsHidden: true }),
]
