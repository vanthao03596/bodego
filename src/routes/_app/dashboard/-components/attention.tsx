import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import type { DashboardSummary, DashboardTodo, Rate } from '../../../../features/dashboard/model'
import { formatCount, formatShare } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'

const share = ({ count, of }: Rate, period: 'current' | 'previous') =>
  of[period] === 0 ? null : count[period] / of[period]

interface AttentionProps {
  summary: DashboardSummary
  stock: DashboardTodo['stock']
  /** The refused orders of the period. */
  refusedLink?: Pick<LinkProps, 'to' | 'search'>
}

/** What costs money without showing in the sales. */
export function Attention({ summary, stock, refusedLink }: AttentionProps) {
  const { refused, returned, exchanged } = summary
  return (
    <ul className="divide-y divide-divider px-card pt-1 pb-2 text-sm">
      <RateRow
        label="Khách không nhận hàng"
        rate={refused}
        of="đơn đã giao tới"
        link={refusedLink}
      />
      <RateRow
        label="Khách trả hoặc đổi hàng"
        rate={returned}
        of="đơn đã nhận"
        more={
          exchanged.count.current > 0 && `, ${formatCount(exchanged.count.current)} đơn là đổi hàng`
        }
      />
      {stock && (
        <Row
          label="60 ngày không ai mua"
          hint={
            stock.idleValue === null || stock.idle === 0
              ? 'Hàng còn trong kho'
              : `Vốn còn trong kho: ${formatMoney(stock.idleValue)}`
          }
          value={`${formatCount(stock.idle)} biến thể`}
          link={{ to: '/inventory', search: { idle: 'true' } }}
        />
      )}
    </ul>
  )
}

function RateRow({
  label,
  rate,
  of,
  more,
  link,
}: Pick<RowProps, 'label' | 'link'> & { rate: Rate; of: string; more?: string | false }) {
  const now = share(rate, 'current')
  const before = share(rate, 'previous')
  return (
    <Row
      label={label}
      hint={
        now === null
          ? `Chưa có ${of}`
          : `${formatCount(rate.count.current)} trong ${formatCount(rate.of.current)} ${of}${more || ''}`
      }
      value={now === null ? '–' : formatShare(now)}
      before={before === null ? undefined : `trước đó ${formatShare(before)}`}
      link={link}
    />
  )
}

interface RowProps {
  label: string
  hint: string
  value: string
  before?: string
  link?: Pick<LinkProps, 'to' | 'search'>
}

function Row({ label, hint, value, before, link }: RowProps) {
  return (
    <li className="flex justify-between gap-4 py-2.5">
      <div className="min-w-0">
        {link ? (
          <Link {...link} className="font-medium hover:underline">
            {label}
          </Link>
        ) : (
          <span className="font-medium">{label}</span>
        )}
        <p className="text-muted-foreground">{hint}</p>
      </div>
      <div className="shrink-0 text-right tabular-nums">
        {value}
        {before && <p className="text-muted-foreground">{before}</p>}
      </div>
    </li>
  )
}
