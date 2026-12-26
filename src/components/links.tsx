import { createLink } from '@tanstack/react-router'
import { Button as UiButton } from '@ui-sdk/react/button'
import type { ComponentPropsWithRef, ReactNode } from 'react'

import type { SortDirection } from '../lib/api/types'
import { cn } from '../lib/utils'
import { ArrowDownIcon, ArrowUpIcon, SortIcon } from './icons'
import { buttonLook } from './styles'
import type { ButtonStyleProps } from './styles'

/*
 * Styled anchors wrapped with `createLink`. The wrapped components accept every
 * `<Link>` prop with full inference, so `to`, `params` and `search` are checked
 * against the route tree exactly as they are on `<Link>` itself.
 */

type AnchorProps = ComponentPropsWithRef<'a'>

/*
 * The router marks a link active (`aria-current="page"`) when the current URL
 * contains its target. For action links such as "Clear filters" or "Close",
 * which point at a subset of the current URL, that is always true and
 * misleading, so these components drop it.
 */

export function ButtonAnchor({
  variant,
  size,
  className,
  children,
  'aria-current': _ariaCurrent,
  ...props
}: AnchorProps & ButtonStyleProps) {
  return (
    <UiButton {...buttonLook({ variant, size })} className={className} render={<a {...props} />}>
      {children}
    </UiButton>
  )
}

export const ButtonLink = createLink(ButtonAnchor)

/** The link that a table row stands for: `DataTable` follows it from anywhere in the row. */
function RowAnchor({ className, 'aria-current': _ariaCurrent, ...props }: AnchorProps) {
  return <a data-row-action className={cn('font-medium hover:underline', className)} {...props} />
}

export const RowLink = createLink(RowAnchor)

/** One option in a segmented control. Styling keys off the router's own `data-status="active"`. */
function SegmentAnchor({ className, ...props }: AnchorProps) {
  return (
    <a
      className={cn(
        'inline-flex h-7 items-center rounded px-2 text-sm font-medium whitespace-nowrap text-gray-600 transition-colors hover:text-gray-900 active:text-gray-900 min-[22.5rem]:px-2.5 dark:active:text-gray-100 pointer-coarse:h-11',
        'data-[status=active]:bg-white data-[status=active]:text-gray-900 data-[status=active]:shadow-sm',
        'dark:text-gray-400 dark:hover:text-gray-100 dark:data-[status=active]:bg-gray-700 dark:data-[status=active]:text-white',
        className,
      )}
      {...props}
    />
  )
}

export const SegmentLink = createLink(SegmentAnchor)

export function SegmentedControl({
  label,
  className,
  children,
}: {
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md bg-gray-100 p-0.5 dark:bg-gray-800',
        className,
      )}
    >
      {children}
    </div>
  )
}

/**
 * A toggle chip for multi-select filters. Selection is passed in explicitly:
 * the link points at the *toggled* state, so the router's active state would be inverted.
 */
function FilterChipAnchor({ selected, className, ...props }: AnchorProps & { selected: boolean }) {
  return (
    <a
      className={cn(
        'inline-flex h-7 items-center rounded-full border px-3 text-sm font-medium transition-[color,background-color,border-color,scale] duration-150 active:scale-97 motion-reduce:active:scale-100 pointer-coarse:h-11 pointer-coarse:px-4',
        selected
          ? 'border-blue-600 bg-blue-600 text-white dark:border-blue-500 dark:bg-blue-500'
          : 'border-gray-300 bg-white text-gray-700 hover:border-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-300 dark:hover:border-gray-500',
        className,
      )}
      {...props}
      aria-current={selected ? 'true' : undefined}
    />
  )
}

export const FilterChipLink = createLink(FilterChipAnchor)

function SortAnchor({
  direction,
  className,
  children,
  'aria-current': _ariaCurrent,
  ...props
}: AnchorProps & { direction: SortDirection | false }) {
  const Indicator =
    direction === 'asc' ? ArrowUpIcon : direction === 'desc' ? ArrowDownIcon : SortIcon
  return (
    <a
      className={cn(
        'group inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-gray-100',
        direction && 'text-gray-900 dark:text-gray-100',
        className,
      )}
      {...props}
    >
      {children}
      <Indicator className={cn('size-3.5', !direction && 'opacity-40 group-hover:opacity-100')} />
    </a>
  )
}

export const SortLink = createLink(SortAnchor)

/** One tab of a section whose tabs are nested routes. Styling keys off `data-status="active"`. */
function TabAnchor({ className, ...props }: AnchorProps) {
  return (
    <a
      className={cn(
        '-mb-px border-b-2 border-transparent px-1 pb-2.5 text-sm font-medium text-gray-600 hover:text-gray-900 pointer-coarse:py-3',
        'data-[status=active]:border-blue-600 data-[status=active]:text-gray-900',
        'dark:text-gray-400 dark:hover:text-gray-100 dark:data-[status=active]:border-blue-400 dark:data-[status=active]:text-white',
        className,
      )}
      {...props}
    />
  )
}

export const TabLink = createLink(TabAnchor)

export function Tabs({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="flex gap-6 border-b border-gray-200 dark:border-gray-800">
      {children}
    </nav>
  )
}
