import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import type { CSSProperties } from 'react'

import { formatChange as formatPercentChange } from '../../../../lib/format'
import { cn } from '../../../../lib/utils'
import { TrendDownIcon, TrendUpIcon } from '../../../../components/icons'
import { Card } from '../../../../components/ui'

interface StatTileProps {
  label: string
  /** The formatted current value. */
  value: string
  /** Raw numbers for the trend line. Leave out to show no trend. */
  change?: { current: number; previous: number }
  /** How the change is written: in percent, unless the numbers already are shares. */
  formatChange?: (current: number, previous: number) => string
  /** What the value is made of, in a few words. */
  hint?: string
  /** What the change is compared with, e.g. "so với 30 ngày trước". */
  comparison?: string
  /** Where the number comes from. The whole tile opens it. */
  link?: Pick<LinkProps, 'to' | 'search'>
}

/** A KPI tile. Render several inside a `<dl>`, with a `--stat-size` if they get narrow. */
export function StatTile({
  label,
  value,
  hint,
  change,
  formatChange = formatPercentChange,
  comparison,
  link,
}: StatTileProps) {
  const difference = change ? change.current - change.previous : 0
  const Trend = difference > 0 ? TrendUpIcon : TrendDownIcon

  return (
    <Card className="relative px-4 py-3 sm:px-card sm:py-4">
      <dt className="text-sm text-muted-foreground">
        {link ? (
          <Link {...link} className="after:absolute after:inset-0 hover:underline">
            {label}
          </Link>
        ) : (
          label
        )}
      </dt>
      <dd className="@container mt-1 text-xl font-semibold tracking-tight sm:text-[length:var(--stat-size,1.875rem)] sm:leading-9">
        {/* A long amount gets smaller instead of leaving its tile: a digit is about 0.6em wide. */}
        <span
          style={{ '--size': `${100 / (value.length * 0.6)}cqi` } as CSSProperties}
          className="block text-[length:min(1em,var(--size))] whitespace-nowrap tabular-nums"
        >
          {value}
        </span>
      </dd>
      {hint && <dd className="mt-1 text-sm text-muted-foreground">{hint}</dd>}
      {change && (
        <dd className="mt-2 flex flex-wrap items-center gap-1.5 text-sm">
          <span
            className={cn(
              'inline-flex items-center gap-1 font-medium',
              difference > 0 && 'text-success',
              difference < 0 && 'text-danger',
            )}
          >
            {difference !== 0 && <Trend className="size-3.5" />}
            {formatChange(change.current, change.previous)}
          </span>
          {comparison && <span className="text-muted-foreground">{comparison}</span>}
        </dd>
      )}
    </Card>
  )
}
