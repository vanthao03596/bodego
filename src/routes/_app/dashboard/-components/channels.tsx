import { Link, getRouteApi } from '@tanstack/react-router'

import type { DashboardSummary } from '../../../../features/dashboard/model'
import { counted, formatShare } from '../../../../lib/format'
import { formatMoney } from '../../../../lib/money'
import { cn } from '../../../../lib/utils'
import { m } from '../../../../lib/text'

const route = getRouteApi('/_app/dashboard')

/** Net sales by channel. Choosing one makes the whole page about it, choosing it again undoes that. */
export function Channels({ channels }: { channels: DashboardSummary['channels'] }) {
  const { channelId } = route.useSearch()
  const total = channels.reduce((sum, { sales }) => sum + sales, 0)
  if (channels.length === 0) {
    return (
      <p className="px-card pt-3 pb-card text-sm text-muted-foreground">
        {m.dashboard_nothing_sold_in_this_period()}
      </p>
    )
  }
  return (
    <ul className="px-card pt-2 pb-4 text-sm">
      {channels.map(({ id, name, sales, orders }) => {
        const share = total === 0 ? 0 : sales / total
        const others = channelId !== undefined && channelId !== id
        return (
          <li key={id ?? 0} className={cn('py-2', others && 'opacity-60')}>
            <div className="flex justify-between gap-4">
              {id === null ? (
                <span>{m.dashboard_unknown_channel()}</span>
              ) : (
                <Link
                  from="/dashboard"
                  search={(prev) => ({ ...prev, channelId: channelId === id ? undefined : id })}
                  aria-current={channelId === id ? 'true' : undefined}
                  resetScroll={false}
                  className="min-w-0 truncate font-medium hover:underline"
                >
                  {name}
                </Link>
              )}
              <span className="shrink-0 tabular-nums">{formatMoney(sales)}</span>
            </div>
            <div aria-hidden="true" className="mt-1.5 h-2 rounded-full bg-muted">
              <div className="h-full rounded-full bg-chart" style={{ width: `${share * 100}%` }} />
            </div>
            <p className="mt-1 text-muted-foreground">
              {m.dashboard_share_count_orders({
                share: formatShare(share),
                count: counted(orders),
              })}
            </p>
          </li>
        )
      })}
    </ul>
  )
}
