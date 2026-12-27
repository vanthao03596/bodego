import { AvatarFallback, Avatar as UiAvatar } from '@ui-sdk/react/avatar'
import type { ComponentPropsWithRef, ReactNode } from 'react'

import { cn, initials } from '../lib/utils'

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      {/* With finger-sized buttons beside it, the title is as high as they are. */}
      <div className={cn('min-w-0', Boolean(actions) && 'title-line')}>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

export function Card({ className, ...props }: ComponentPropsWithRef<'section'>) {
  return (
    <section
      className={cn('rounded-lg border border-border bg-surface shadow-xs', className)}
      {...props}
    />
  )
}

export function CardHeader({
  title,
  actions,
  className,
}: {
  title: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn('flex flex-wrap items-center justify-between gap-3 px-card pt-4', className)}
    >
      <h2 className="text-base font-semibold">{title}</h2>
      {/* No higher than the title, which stays where it is in cards without actions. */}
      {actions && <div className="pointer-fine:-my-1">{actions}</div>}
    </div>
  )
}

const badgeTones = {
  gray: 'bg-muted text-foreground ring-foreground/15',
  blue: 'bg-info-subtle text-info ring-info/20',
  green: 'bg-success-subtle text-success ring-success/20',
  amber: 'bg-warning-subtle text-warning ring-warning/25',
  red: 'bg-danger-subtle text-danger ring-danger/20',
  violet: 'bg-accent-subtle text-accent ring-accent/20',
}

export type BadgeTone = keyof typeof badgeTones

export function Badge({ tone = 'gray', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset',
        badgeTones[tone],
      )}
    >
      {children}
    </span>
  )
}

export function Avatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  return (
    <UiAvatar
      aria-hidden="true"
      className={cn(
        'rounded-full bg-muted-strong font-semibold text-foreground',
        size === 'lg' ? 'size-14 text-lg' : 'size-8 text-xs',
      )}
    >
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </UiAvatar>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn('animate-pulse rounded-sm bg-muted-strong', className)} />
  )
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent',
        className,
      )}
    />
  )
}

/**
 * A button's label with a spinner over it while the button works. The label keeps its
 * place, so the button stays as wide as it was, and screen readers still read it.
 */
export function BusyLabel({ busy, children }: { busy: boolean; children: ReactNode }) {
  return (
    <span className="relative">
      <span className={cn(busy && 'opacity-0')}>{children}</span>
      {busy && <Spinner className="absolute inset-0 m-auto size-3.5" />}
    </span>
  )
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="rounded-lg border border-dashed border-border-strong px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

/** Label and value pairs, e.g. the fields of a record on its detail page. */
export function DescriptionList({
  items,
  className,
}: {
  items: ReadonlyArray<{ label: string; value: ReactNode }>
  className?: string
}) {
  return (
    <dl className={cn('grid gap-4 text-sm sm:grid-cols-2', className)}>
      {items.map((item) => (
        <div key={item.label} className="min-w-0">
          <dt className="text-muted-foreground">{item.label}</dt>
          <dd className="mt-0.5 break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A generic pending state for a list or table. */
export function ListSkeleton({ rows = 8, className }: { rows?: number; className?: string }) {
  return (
    <Card className={cn('divide-y divide-divider', className)} aria-busy="true">
      {Array.from({ length: rows }, (_, index) => (
        // As high as a row of a table, so that the page doesn't jump.
        <div key={index} className="flex items-center gap-4 px-card py-2.5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-5 w-56 min-w-0 shrink" />
          <Skeleton className="ml-auto h-5 w-16" />
        </div>
      ))}
    </Card>
  )
}
