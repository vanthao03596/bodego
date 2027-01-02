import { useQuery } from '@tanstack/react-query'
import { Link, createLink, useLocation, useNavigate } from '@tanstack/react-router'
import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/react/tooltip'
import type { ComponentProps, ReactNode } from 'react'

import { Button } from '../../../components/button'
import { SettingsIcon, SidebarIcon, SignOutIcon } from '../../../components/icons'
import { buttonLook } from '../../../components/styles'
import { appConfig } from '../../../config/app'
import { homeLink, navigationFor } from '../../../config/navigation'
import { storagePrefix } from '../../../config/storage'
import { orderCountsQuery } from '../../../features/orders/api'
import { reviewCountsQuery } from '../../../features/reviews/api'
import { allows } from '../../../lib/auth/session'
import type { SessionUser } from '../../../lib/auth/session'
import { counted, formatCount } from '../../../lib/format'
import { cn } from '../../../lib/utils'
import { AccountMenu } from './account-menu'
import { GlobalSearch } from './global-search'
import { m } from '../../../lib/text'

const COLLAPSED_KEY = `${storagePrefix}.sidebar-collapsed`

/** Whether the person last left the sidebar collapsed in this browser. */
export const sidebarCollapsed = () => localStorage.getItem(COLLAPSED_KEY) === 'true'

export const rememberSidebarCollapsed = (collapsed: boolean) =>
  localStorage.setItem(COLLAPSED_KEY, String(collapsed))

interface SidebarProps {
  user: SessionUser
  /** Only the icons, for more room beside it. */
  collapsed: boolean
  onToggle: () => void
}

/** Beside every page, except on a phone: the menu, the search box and the account. */
export function Sidebar({ user, collapsed, onToggle }: SidebarProps) {
  return (
    <aside
      className={cn(
        'sticky top-0 flex h-dvh flex-col border-r border-border bg-surface py-3',
        collapsed ? 'items-center' : 'px-3',
      )}
    >
      <div className="flex min-h-control items-center justify-between gap-2">
        {!collapsed && (
          <Link
            {...homeLink}
            className="min-w-0 truncate pl-2.5 text-sm font-semibold tracking-tight"
          >
            {appConfig.name}
          </Link>
        )}
        <Hint label={collapsed ? m.layout_expand_menu() : m.layout_collapse_menu()}>
          <TooltipTrigger onClick={onToggle} {...buttonLook({ variant: 'ghost', size: 'sm' })}>
            <SidebarIcon />
          </TooltipTrigger>
        </Hint>
      </div>
      <GlobalSearch
        collapsed={collapsed}
        className={cn('mt-3 shrink-0', !collapsed && 'justify-start')}
      />
      <Navigation user={user} collapsed={collapsed} />
      <div
        className={cn(
          'flex items-center gap-2 border-t border-border pt-3',
          collapsed && 'flex-col',
        )}
      >
        <AccountMenu user={user} collapsed={collapsed} />
        <SignOutButton>
          <span className="sr-only">{m.sign_out()}</span>
        </SignOutButton>
      </div>
    </aside>
  )
}

const linkStyles =
  'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm pointer-coarse:py-3 font-medium text-muted-foreground transition-colors active:bg-muted-strong hover:bg-muted hover:text-foreground data-[status=active]:bg-muted data-[status=active]:text-foreground'

/** Opens the first of its pages, which is also a link of its own: only that one is marked. */
function GroupAnchor({
  'aria-current': _ariaCurrent,
  'data-status': _status,
  children,
  ...props
}: ComponentProps<'a'> & { 'data-status'?: string }) {
  return <a {...props}>{children}</a>
}

const GroupLink = createLink(GroupAnchor)

interface Waiting {
  count: number
  label: string
}

/** What waits for this person, by the page where they do it. Every change to one counts them again. */
function useWaiting(user: SessionUser) {
  const orders = useQuery({ ...orderCountsQuery, enabled: allows(user, 'orders.view') })
  const reviews = useQuery({ ...reviewCountsQuery, enabled: allows(user, 'reviews.edit') })
  const toShip = orders.data?.shipping ?? 0
  const toAnswer = reviews.data?.waiting ?? 0
  const waiting = new Map<string, Waiting>()
  if (toShip > 0) {
    const label = m.layout_orders_to_ship({ count: counted(toShip) })
    waiting.set('/orders', { count: toShip, label })
  }
  if (toAnswer > 0) {
    const label = m.reviews_to_answer({ count: counted(toAnswer) })
    waiting.set('/reviews', { count: toAnswer, label })
  }
  return waiting
}

interface NavigationProps {
  user: SessionUser
  /** Shows the pages of every group, not only of the open one. */
  expanded?: boolean
  /** Shows an icon for each group, and nothing else. */
  collapsed?: boolean
  onNavigate?: () => void
}

export function Navigation({
  user,
  expanded = false,
  collapsed = false,
  onNavigate,
}: NavigationProps) {
  const { pathname } = useLocation()
  const waiting = useWaiting(user)
  const { groups, settings } = navigationFor(user)
  const menu = [
    ...groups.map(([first, ...pages]) => ({ first, label: first.label, icon: first.icon, pages })),
    // The settings have no page of their own, so all of their pages show under the entry.
    { first: settings[0], label: m.settings(), icon: SettingsIcon, pages: settings },
  ]
  const isOpen = (to: string) => pathname === to || pathname.startsWith(`${to}/`)

  return (
    <nav
      aria-label={m.main()}
      className={cn(
        'mt-3 flex min-h-0 flex-1 flex-col gap-0.5',
        // Up to the edges, so that the focus rings aren't cut off.
        !expanded && 'overflow-y-auto pb-3',
        !expanded && (collapsed ? 'w-full items-center' : '-mx-3 px-3'),
      )}
    >
      {menu.map(({ first, label, icon: Icon, pages }) => {
        const open = isOpen(first.to) || pages.some(({ to }) => isOpen(to))
        const own = !pages.some(({ to }) => to === first.to)
        const shown = !collapsed && (open || expanded) ? pages : []
        // What waits on a page that isn't shown, its group says.
        const here = [first, ...pages].find(
          ({ to }) => waiting.has(to) && !shown.some((page) => page.to === to),
        )
        const news = here && waiting.get(here.to)
        const EntryLink = own ? Link : GroupLink

        if (collapsed)
          return (
            <Hint key={label} label={news ? `${label}, ${news.label}` : label}>
              <TooltipTrigger
                className={cn(
                  'relative size-9 shrink-0 text-muted-foreground hover:text-foreground',
                  open && 'bg-muted text-foreground',
                )}
                {...buttonLook({ variant: 'ghost', size: 'sm' })}
                render={<EntryLink to={first.to} />}
              >
                <Icon />
                {news && (
                  <span
                    aria-hidden="true"
                    className="absolute top-1 right-1 size-2 rounded-full bg-primary"
                  />
                )}
              </TooltipTrigger>
            </Hint>
          )

        return (
          <div key={label} className="grid gap-0.5">
            <EntryLink
              to={first.to}
              // Only one of them is marked, also when the others are below it.
              activeOptions={{ exact: pages.some(({ to }) => to.startsWith(`${first.to}/`)) }}
              className={cn(linkStyles, open && 'text-foreground')}
              onClick={onNavigate}
            >
              <Icon />
              {label}
              <WaitingCount waiting={news} />
            </EntryLink>
            {shown.map((page) => (
              <Link
                key={page.to}
                to={page.to}
                activeOptions={{ exact: pages.some(({ to }) => to.startsWith(`${page.to}/`)) }}
                className={cn(linkStyles, 'pl-9 font-normal')}
                onClick={onNavigate}
              >
                {page.label}
                <WaitingCount waiting={waiting.get(page.to)} />
              </Link>
            ))}
          </div>
        )
      })}
    </nav>
  )
}

function WaitingCount({ waiting }: { waiting: Waiting | undefined }) {
  if (!waiting) return null
  return (
    <>
      <span
        aria-hidden="true"
        className="ml-auto rounded-full bg-primary px-1.5 text-xs leading-5 font-medium text-primary-foreground tabular-nums"
      >
        {formatCount(waiting.count)}
      </span>
      <span className="sr-only"> {waiting.label}</span>
    </>
  )
}

interface SignOutButtonProps {
  className?: string
  children: ReactNode
}

export function SignOutButton({ className, children }: SignOutButtonProps) {
  const navigate = useNavigate()
  return (
    <Button
      variant="ghost"
      size="sm"
      className={className}
      // The session ends in that route, not here, so a form with unsaved
      // changes can still ask first (see `routes/logout.tsx`).
      onClick={() => navigate({ to: '/logout' })}
    >
      <SignOutIcon />
      {children}
    </Button>
  )
}

/** Names a button or link that is only an icon, for people who see it too. */
function Hint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip type="label">
      {children}
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}
