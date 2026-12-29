import type { ListColumn } from '../../../../components/list'
import { RowLink } from '../../../../components/links'
import type { BankTransfer, BankTransferSortKey } from '../../../../features/bank-transfers/model'
import { formatDateTime } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { m } from '../../../../lib/text'
import { TransferActions } from './transfer-actions'

export const columns: Array<ListColumn<BankTransfer, BankTransferSortKey>> = [
  {
    id: 'content',
    header: m.bank_transfers_content(),
    className: 'break-words',
    value: ({ content }) => content,
    // Some banks leave it out.
    cell: ({ content }) =>
      content || <span className="text-muted-foreground">{m.activity_empty()}</span>,
  },
  {
    id: 'amount',
    header: m.amount(),
    sortKey: 'amount',
    sortFirst: 'desc',
    align: 'right',
    phone: 'aside',
    className: 'whitespace-nowrap',
    value: ({ amount }) => amount,
    cell: ({ amount }) => formatMoney(amount),
  },
  {
    id: 'sentAt',
    header: m.bank_transfers_time(),
    sortKey: 'sentAt',
    sortFirst: 'desc',
    className: 'whitespace-nowrap text-muted-foreground',
    value: ({ sentAt }) => new Date(sentAt),
    cell: ({ sentAt }) => formatDateTime(sentAt),
  },
  {
    id: 'bankReference',
    header: m.reports_transaction_number(),
    startsHidden: true,
    className: 'text-muted-foreground',
    value: ({ bankReference }) => bankReference,
    cell: ({ bankReference }) => bankReference,
  },
  {
    id: 'order',
    header: m.order(),
    phone: 'plain',
    value: ({ orderNumber, ignored }) =>
      orderNumber ?? (ignored ? m.bank_transfers_not_for_order() : m.bank_transfers_no_order_yet()),
    cell: (transfer) =>
      transfer.orderId === null ? (
        <TransferActions transfer={transfer} />
      ) : (
        <RowLink to="/orders/$orderId" params={{ orderId: transfer.orderId }}>
          {transfer.orderNumber}
        </RowLink>
      ),
  },
]
