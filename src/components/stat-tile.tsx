import { formatChange } from '../lib/format'
import { cn } from '../lib/utils'
import { TrendDownIcon, TrendUpIcon } from './icons'
import { Card } from './ui'

interface StatTileProps {
  label: string
  /** The formatted current value. */
  value: string
  /** Raw numbers for the trend line. Leave out to show no trend. */
  change?: { current: number; previous: number }
  /** What the change is compared with, e.g. "vs previous 30 days". */
  comparison?: string
}

/** A KPI tile. Render several inside a `<dl>`. */
export function StatTile({ label, value, change, comparison }: StatTileProps) {
  const up = change ? change.current >= change.previous : true
  const Trend = up ? TrendUpIcon : TrendDownIcon

  return (
    <Card className="px-5 py-4">
      <dt className="text-sm text-gray-600 dark:text-gray-400">{label}</dt>
      <dd className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{value}</dd>
      {change && (
        <dd className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
          <span
            className={cn(
              'inline-flex items-center gap-1 font-medium',
              up ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400',
            )}
          >
            <Trend className="size-3.5" />
            {formatChange(change.current, change.previous)}
          </span>
          {comparison && <span className="text-gray-500 dark:text-gray-400">{comparison}</span>}
        </dd>
      )}
    </Card>
  )
}
