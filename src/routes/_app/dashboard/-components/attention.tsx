import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import type { DashboardSummary, DashboardTodo, Rate } from '../../../../features/dashboard/model'
import { counted, formatShare } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { m } from '../../../../lib/text'
import type { Noun } from '../../../../lib/text'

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
        label={m.refused_by_customer()}
        rate={refused}
        noun={m.noun_order_brought_to_customer}
        link={refusedLink}
      />
      <RateRow
        label={m.dashboard_returns_and_exchanges()}
        rate={returned}
        noun={m.noun_delivered_order}
        more={
          exchanged.count.current > 0 &&
          m.dashboard_of_them_exchanged({ count: counted(exchanged.count.current) })
        }
      />
      {stock && (
        <Row
          label={m.not_sold_for_60_days()}
          hint={
            stock.idleValue === null || stock.idle === 0
              ? m.dashboard_items_in_stock()
              : m.dashboard_cost_of_whats_in_stock({ amount: formatMoney(stock.idleValue) })
          }
          value={m.dashboard_variants({ count: counted(stock.idle) })}
          link={{ to: '/inventory', search: { idle: 'true' } }}
        />
      )}
    </ul>
  )
}

function RateRow({
  label,
  rate,
  noun,
  more,
  link,
}: Pick<RowProps, 'label' | 'link'> & { rate: Rate; noun: Noun; more?: string | false }) {
  const now = share(rate, 'current')
  const before = share(rate, 'previous')
  return (
    <Row
      label={label}
      hint={
        now === null
          ? m.dashboard_no_noun_yet({ noun: noun({ count: 2 }) })
          : m.dashboard_count_of_total({
              count: counted(rate.count.current),
              total: counted(rate.of.current),
              noun: noun({ count: rate.of.current }),
            }) + (more || '')
      }
      value={now === null ? '–' : formatShare(now)}
      before={
        before === null ? undefined : m.dashboard_share_before({ share: formatShare(before) })
      }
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
