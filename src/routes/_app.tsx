import { noop, useQuery } from '@tanstack/react-query'
import { Outlet, createFileRoute, redirect, useNavigate } from '@tanstack/react-router'
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
  DrawerTrigger,
} from '@ui-sdk/react/drawer'
import { useEffect, useState } from 'react'

import { CloseIcon, MenuIcon } from '../components/icons'
import { SessionEnded } from '../components/session-ended'
import { buttonLook } from '../components/styles'
import { appConfig } from '../config/app'
import { AccountMenu } from './_app/-components/account-menu'
import { GlobalSearch } from './_app/-components/global-search'
import {
  Navigation,
  Sidebar,
  SignOutButton,
  rememberSidebarCollapsed,
  sidebarCollapsed,
} from './_app/-components/sidebar'
import { firstView } from '../features/media/model'
import { UploadTray } from '../features/media/upload-tray'
import { clearUploads } from '../features/media/uploads'
import { regionQuery } from '../features/regional/api'
import { useSessionExpired, useSessionUser } from '../lib/auth/auth'
import type { SessionUser } from '../lib/auth/session'
import { listSettingsQuery } from '../lib/list-settings'
import { startWithRegion } from '../lib/region'
import { loadQuery } from '../lib/route-loading'
import { useWholeScreen } from '../lib/routing'
import { useIsPhone } from '../lib/use-is-phone'
import { cn } from '../lib/utils'
import { m } from '../lib/text'

/** Pathless layout: guards every route below it and renders the app shell. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    await context.auth.load()
    if (!context.auth.isAuthenticated()) {
      throw redirect({ to: '/login', search: { redirect: location.href } })
    }
  },
  loader: async ({ context: { queryClient } }) => {
    await Promise.all([
      // No page may show or read a time without it.
      loadQuery(queryClient, regionQuery).then(startWithRegion),
      // Before any list shows, so that its tabs and columns don't change right after. A list
      // without them still works.
      loadQuery(queryClient, listSettingsQuery).then(noop, noop),
    ])
  },
  component: AppLayout,
})

function AppLayout() {
  const user = useSessionUser()
  const expired = useSessionExpired()

  // Signed out: the guard above is already on its way to the login page.
  if (!user) return null
  // The key starts the pages over when someone else signs in from another tab,
  // so nothing the previous user loaded or typed carries over.
  return (
    <>
      <AppShell key={user.id} user={user} />
      {expired && <SessionEnded name={user.name} />}
    </>
  )
}

function AppShell({ user }: { user: SessionUser }) {
  // Keeps up with changes that someone else makes, for the next page: see `src/router.tsx`.
  useQuery(regionQuery)
  const phone = useIsPhone()
  const wholeScreen = useWholeScreen()
  const navigate = useNavigate()
  // Someone else signed in: what was still waiting isn't theirs.
  useEffect(() => clearUploads, [])
  const [collapsed, setCollapsed] = useState(sidebarCollapsed)
  const toggle = () => {
    setCollapsed(!collapsed)
    rememberSidebarCollapsed(!collapsed)
  }

  if (wholeScreen) return <Outlet />
  return (
    <div
      className={cn(
        'min-h-dvh md:grid',
        collapsed ? 'md:grid-cols-[3.5rem_minmax(0,1fr)]' : 'md:grid-cols-[14rem_minmax(0,1fr)]',
      )}
    >
      <SkipLink />
      {!phone && <Sidebar user={user} collapsed={collapsed} onToggle={toggle} />}
      <div className="flex min-w-0 flex-col">
        {phone && (
          <header className="sticky top-0 z-20 flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center gap-2 border-b border-border bg-surface/85 px-4 pt-[env(safe-area-inset-top)] backdrop-blur">
            <MobileMenu user={user} />
            <GlobalSearch />
            <UserMenu user={user} />
          </header>
        )}
        <main id="content" tabIndex={-1} className="flex-1 px-4 py-page outline-none md:px-6">
          <Outlet />
        </main>
      </div>
      <UploadTray
        // Above the bars at the end of a page. The library in a dialog has one of its own.
        className="fixed right-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] [body:has([data-media-picker])_&]:hidden"
        onShow={({ id }) => navigate({ to: '/media', search: { ...firstView, image: id } })}
      />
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
      {m.skip_to_content()}
    </a>
  )
}

/** The sidebar on small screens, opened from the header. */
function MobileMenu({ user }: { user: SessionUser }) {
  const [open, setOpen] = useState(false)

  return (
    <Drawer side="left" open={open} onOpenChange={setOpen}>
      <DrawerTrigger
        aria-label={m.open_menu()}
        className="-ml-2"
        {...buttonLook({ variant: 'ghost', size: 'sm' })}
      >
        <MenuIcon className="size-5" />
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent className="w-64 gap-0 overflow-y-auto px-3 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between pl-2.5">
          <DrawerTitle className="text-sm tracking-tight">{appConfig.name}</DrawerTitle>
          <DrawerClose
            aria-label={m.close_menu()}
            {...buttonLook({ variant: 'ghost', size: 'sm' })}
          >
            <CloseIcon />
          </DrawerClose>
        </div>
        <Navigation user={user} expanded onNavigate={() => setOpen(false)} />
      </DrawerContent>
    </Drawer>
  )
}

/** On a phone, where the sidebar with the account isn't in view. */
function UserMenu({ user }: { user: SessionUser }) {
  return (
    <div className="ml-auto flex items-center gap-2">
      <AccountMenu user={user} collapsed />
      <SignOutButton className="flush-r">
        <span className="sr-only sm:not-sr-only">{m.sign_out()}</span>
      </SignOutButton>
    </div>
  )
}
