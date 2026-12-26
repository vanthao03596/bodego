import { noop, useQuery } from '@tanstack/react-query'
import { Link, Outlet, createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer'
import { useState } from 'react'

import { Button } from '../components/button'
import { CloseIcon, MenuIcon, SignOutIcon } from '../components/icons'
import { buttonLook } from '../components/styles'
import { Avatar } from '../components/ui'
import { appConfig } from '../config/app'
import {
  adminNavigation,
  homeLink,
  homeNavigation,
  settingsNavigation,
  shopNavigation,
  stockNavigation,
} from '../config/navigation'
import { orderCountsQuery } from '../features/orders/api'
import { GlobalSearch } from './_app/-components/global-search'
import { useSessionUser } from '../lib/auth/auth'
import type { SessionUser } from '../lib/auth/session'
import { formatCount } from '../lib/format'
import { listSettingsQuery } from '../lib/list-settings'
import { loadQuery } from '../lib/route-loading'

/** Pathless layout: guards every route below it and renders the app shell. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    await context.auth.load()
    if (!context.auth.isAuthenticated()) {
      throw redirect({ to: '/login', search: { redirect: location.href } })
    }
  },
  // Before any list shows, so that its tabs and columns don't change right after. A list
  // without them still works.
  loader: ({ context }) => loadQuery(context.queryClient, listSettingsQuery).then(noop, noop),
  component: AppLayout,
})

const navLinkStyles =
  'flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm pointer-coarse:py-3 font-medium text-muted-foreground transition-colors active:bg-muted-strong hover:bg-muted hover:text-foreground data-[status=active]:bg-muted data-[status=active]:text-foreground'

function AppLayout() {
  const user = useSessionUser()

  // Signed out: the guard above is already on its way to the login page.
  if (!user) return null
  // The key starts the pages over when someone else signs in from another tab,
  // so nothing the previous user loaded or typed carries over.
  return <AppShell key={user.id} user={user} />
}

function AppShell({ user }: { user: SessionUser }) {
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[13rem_minmax(0,1fr)]">
      <SkipLink />
      <aside className="sticky top-0 hidden h-dvh flex-col overflow-y-auto border-r border-border bg-surface px-3 py-4 md:flex">
        <Link {...homeLink} className="px-2.5 text-sm font-semibold tracking-tight">
          {appConfig.name}
        </Link>
        <Navigation user={user} />
      </aside>

      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center gap-2 border-b border-border bg-surface/85 px-4 pt-[env(safe-area-inset-top)] backdrop-blur md:px-6">
          <MobileMenu user={user} />
          <GlobalSearch />
          <div className="ml-auto flex items-center gap-1">
            <UserMenu user={user} />
          </div>
        </header>
        <main id="content" tabIndex={-1} className="flex-1 px-4 py-6 outline-none md:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}

/** The first Tab stop of every page: past the menu, to the page itself. */
function SkipLink() {
  return (
    <a
      href="#content"
      className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      onClick={(event) => {
        // Only the focus moves: the address, with its filters, stays as it is.
        event.preventDefault()
        document.getElementById('content')?.focus()
      }}
    >
      Đến nội dung chính
    </a>
  )
}

function Navigation({ user, onNavigate }: { user: SessionUser; onNavigate?: () => void }) {
  // Kept up to date by every change to an order, like any list.
  const { data } = useQuery(orderCountsQuery)
  const toShip = data?.shipping ?? 0
  const groups = [
    { items: homeNavigation },
    { label: 'Bán hàng', items: shopNavigation },
    { label: 'Hàng hóa', items: stockNavigation },
    {
      label: 'Cài đặt',
      items: [...settingsNavigation, ...(user.role === 'admin' ? adminNavigation : [])],
    },
  ]
  return (
    <nav aria-label="Chính" className="mt-6 grid gap-4">
      {groups.map(({ label: group, items }) => (
        <div key={group ?? ''} className="grid gap-0.5">
          {group && (
            <p className="mb-1 px-2.5 text-xs font-medium text-muted-foreground">{group}</p>
          )}
          {items.map(({ label, icon: Icon, ...options }) => (
            <Link key={options.to} {...options} className={navLinkStyles} onClick={onNavigate}>
              <Icon />
              {label}{' '}
              {options.to === '/orders' && toShip > 0 && (
                <>
                  <span
                    aria-hidden="true"
                    className="ml-auto rounded-full bg-primary px-1.5 text-xs leading-5 font-medium text-primary-foreground tabular-nums"
                  >
                    {formatCount(toShip)}
                  </span>
                  <span className="sr-only">{formatCount(toShip)} đơn chờ giao</span>
                </>
              )}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  )
}

/** The sidebar on small screens, opened from the header. */
function MobileMenu({ user }: { user: SessionUser }) {
  const [open, setOpen] = useState(false)

  return (
    <div className="md:hidden">
      <Drawer side="left" open={open} onOpenChange={setOpen}>
        <DrawerTrigger
          aria-label="Mở menu"
          className="-ml-2"
          {...buttonLook({ variant: 'ghost', size: 'sm' })}
        >
          <MenuIcon className="size-5" />
        </DrawerTrigger>
        <DrawerBackdrop />
        <DrawerContent className="w-64 gap-0 overflow-y-auto px-3 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <div className="flex items-center justify-between pl-2.5">
            <DrawerTitle className="text-sm tracking-tight">{appConfig.name}</DrawerTitle>
            <DrawerClose aria-label="Đóng menu" {...buttonLook({ variant: 'ghost', size: 'sm' })}>
              <CloseIcon />
            </DrawerClose>
          </div>
          <Navigation user={user} onNavigate={() => setOpen(false)} />
        </DrawerContent>
      </Drawer>
    </div>
  )
}

function UserMenu({ user }: { user: SessionUser }) {
  const navigate = useNavigate()

  return (
    <div className="flex items-center gap-2">
      <Avatar name={user.name} />
      <span className="hidden text-sm font-medium lg:inline">{user.name}</span>
      <Button
        variant="ghost"
        size="sm"
        // The session ends in that route, not here, so a form with unsaved
        // changes can still ask first (see `routes/logout.tsx`).
        onClick={() => navigate({ to: '/logout' })}
      >
        <SignOutIcon />
        <span className="sr-only sm:not-sr-only">Đăng xuất</span>
      </Button>
    </div>
  )
}
