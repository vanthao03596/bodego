import type { ReactNode } from 'react'

import { cn } from '../lib/utils'

/** The body of a card with a name and a value on every line. */
export function Rows({ children }: { children: ReactNode }) {
  return <dl className="grid gap-2 px-card pt-3 pb-card text-sm">{children}</dl>
}

export function Row({
  label,
  value,
  strong = false,
  className,
}: {
  label: ReactNode
  value: ReactNode
  strong?: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-4',
        strong && 'font-semibold',
        className,
      )}
    >
      <dt className="min-w-0">{label}</dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  )
}
