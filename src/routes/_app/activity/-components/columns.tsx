import { Link } from '@tanstack/react-router'

import { createdColumn } from '../../../../components/list'
import type { ListColumn } from '../../../../components/list'
import { changeText, describeAction } from '../../../../features/activity/model'
import type { Activity } from '../../../../features/activity/model'
import { formatCount, formatDateTime } from '../../../../lib/format'
import { t } from '../../../../lib/text'

/** As many as fit without making the row a page of its own. */
const SHOWN = 5

function details(entry: Activity) {
  const { changes = [], more = 0, rows } = entry.details
  return [
    ...(rows === undefined ? [] : [t('{count} dòng', { count: formatCount(rows) })]),
    ...changes.map((change) => changeText(entry, change)),
    ...(more > 0 ? [t('và {count} thay đổi khác', { count: formatCount(more) })] : []),
  ]
}

export const columns: Array<ListColumn<Activity, 'createdAt'>> = [
  {
    id: 'what',
    header: t('Việc đã làm'),
    className: 'min-w-56',
    value: (row) => `${describeAction(row)} ${row.title}`.trim(),
    cell: (row) => (
      <>
        {describeAction(row)} <Subject row={row} />
      </>
    ),
  },
  {
    id: 'details',
    phone: 'plain',
    header: t('Chi tiết'),
    className: 'text-muted-foreground',
    value: (row) => details(row).join('; '),
    cell: (row) => <Details lines={details(row)} />,
  },
  {
    id: 'actor',
    header: t('Nhân viên // one'),
    className: 'whitespace-nowrap',
    value: ({ actor }) => actor,
    cell: ({ actor }) => actor,
  },
  createdColumn(t('Lúc'), { cell: ({ createdAt }) => formatDateTime(createdAt) }),
]

function Details({ lines }: { lines: ReadonlyArray<string> }) {
  const list = (items: ReadonlyArray<string>) => (
    <ul className="grid gap-0.5">
      {items.map((line) => (
        <li key={line} className="break-words">
          {line}
        </li>
      ))}
    </ul>
  )
  if (lines.length <= SHOWN + 1) return lines.length > 0 && list(lines)
  return (
    <>
      {list(lines.slice(0, SHOWN))}
      <details className="mt-0.5">
        <summary className="cursor-pointer text-link">
          {t('Xem thêm {count} thay đổi', { count: formatCount(lines.length - SHOWN) })}
        </summary>
        {list(lines.slice(SHOWN))}
      </details>
    </>
  )
}

/** The record's name then, with a link to it as it is now. It may have been deleted since. */
function Subject({ row: { action, subject, subjectId: id, title } }: { row: Activity }) {
  // There is only one of the settings, so its number says nothing.
  if (id === null || subject.endsWith('-settings')) return null
  const name = title || `#${id}`
  const link = { className: 'font-medium hover:underline', children: name }
  if (action !== 'delete') {
    switch (subject) {
      case 'products':
        return <Link to="/products/$productId" params={{ productId: id }} {...link} />
      case 'price-lists':
        return <Link to="/price-lists/$priceListId" params={{ priceListId: id }} {...link} />
      case 'discounts':
        return <Link to="/discounts/$discountId" params={{ discountId: id }} {...link} />
      case 'customers':
        return <Link to="/customers/$customerId" params={{ customerId: id }} {...link} />
      case 'suppliers':
        return <Link to="/suppliers/$supplierId" params={{ supplierId: id }} {...link} />
      case 'purchase-orders':
        return <Link to="/purchase-orders/$orderId" params={{ orderId: id }} {...link} />
      case 'collections':
        return <Link to="/collections/$collectionId" params={{ collectionId: id }} {...link} />
      case 'users':
        return <Link to="/users/$userId" params={{ userId: id }} {...link} />
      case 'roles':
        return <Link to="/roles/$roleId" params={{ roleId: id }} {...link} />
    }
  }
  return <span className="font-medium">{name}</span>
}
