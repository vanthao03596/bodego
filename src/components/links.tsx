import { createLink } from '@tanstack/react-router'
import { Button as UiButton } from '@ui-sdk/react/button'
import type { ComponentPropsWithRef, ReactNode } from 'react'

import type { SortDirection } from '../lib/api/types'
import { useCan } from '../lib/auth/auth'
import type { Permission } from '../lib/auth/permissions'
import { cn } from '../lib/utils'
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, SortIcon } from './icons'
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
    <UiButton
      {...buttonLook({ variant, size } as ButtonStyleProps)}
      className={className}
      render={<a {...props} />}
    >
      {children}
    </UiButton>
  )
}

export const ButtonLink = createLink(ButtonAnchor)

/** Leads from a record to its list, in the place and the look of `BackButton`. */
export const BackLink = createLink((props: AnchorProps) => (
  <ButtonAnchor {...props} variant="ghost" size="sm" className="flush-l" />
))

function AddAnchor({ children, ...props }: AnchorProps) {
  return (
    <ButtonAnchor variant="primary" {...props}>
      <PlusIcon />
      {children}
    </ButtonAnchor>
  )
}

/** The button above a list that opens the form for a new record. */
export const AddLink = createLink(AddAnchor)

/** The link that a table row stands for: `DataTable` follows it from anywhere in the row. */
function RowAnchor({ className, 'aria-current': _ariaCurrent, ...props }: AnchorProps) {
  return <a data-row-action className={cn('font-medium hover:underline', className)} {...props} />
}

export const RowLink = createLink(RowAnchor)

/** A link to another part of the shop. Only its text for people who may not see that part. */
function AreaAnchor({
  needs,
  className = 'text-link hover:underline',
  children,
  'aria-current': _ariaCurrent,
  ...props
}: AnchorProps & { needs: Permission }) {
  if (!useCan(needs)) return <span>{children}</span>
  return (
    <a className={className} {...props}>
      {children}
    </a>
  )
}

export const AreaLink = createLink(AreaAnchor)

/** One option in a segmented control. Styling keys off the router's own `data-status="active"`. */
function SegmentAnchor({ className, ...props }: AnchorProps) {
  return (
    <a
      className={cn(
        'inline-flex h-full items-center rounded-sm px-2 text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:text-foreground active:text-foreground min-[22.5rem]:px-2.5',
        'data-[status=active]:bg-raised data-[status=active]:text-foreground data-[status=active]:shadow-sm',
        className,
      )}
      {...props}
    />
  )
}

export const SegmentLink = createLink(SegmentAnchor)

export function SegmentedControl({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex h-control items-center gap-0.5 rounded-md bg-muted p-0.5"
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
        'inline-flex h-control items-center rounded-full border px-3 text-sm font-medium transition-[color,background-color,border-color,scale] duration-150 active:scale-97 motion-reduce:active:scale-100 pointer-coarse:px-4',
        selected
          ? 'border-primary bg-primary text-primary-foreground'
          : 'border-border-strong bg-surface text-foreground hover:border-input',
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
        'group inline-flex items-center gap-1 hover:text-foreground',
        direction && 'text-foreground',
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
        '-mb-px border-b-2 border-transparent px-1 pb-2.5 text-sm font-medium text-muted-foreground hover:text-foreground pointer-coarse:py-3',
        'data-[status=active]:border-primary data-[status=active]:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export const TabLink = createLink(TabAnchor)

/**
 * One tab of a list that has several views. Which one is open is passed in, because
 * a view is only some of the search params: the router would match more than one.
 */
function ViewAnchor({ selected, className, ...props }: AnchorProps & { selected: boolean }) {
  return (
    <a
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 border-b-2 px-1 pt-1.5 pb-2 text-sm font-medium whitespace-nowrap focus-visible:-outline-offset-2 pointer-coarse:py-3',
        selected
          ? 'border-primary text-foreground'
          : 'border-transparent text-muted-foreground hover:text-foreground',
        className,
      )}
      {...props}
      aria-current={selected ? 'true' : undefined}
    />
  )
}

export const ViewLink = createLink(ViewAnchor)

export function Tabs({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav aria-label={label} className="flex gap-5 border-b border-border">
      {children}
    </nav>
  )
}
