import { QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRouter, isNotFound } from '@tanstack/react-router'

import { NotFoundPanel, PendingPanel, RouteErrorPanel } from './components/boundaries'
import { toast } from './components/toaster'
import { regionQuery } from './features/regional/api'
import { onForbidden, onUnauthorized } from './lib/api/http'
import { auth } from './lib/auth/auth'
import { applyRegion } from './lib/region'
import { errorMessage } from './lib/utils'
import { routeTree } from './routeTree.gen'
import { t } from './lib/text'

export const queryClient = new QueryClient({
  // A failed fetch of a query that already has data leaves that data on screen:
  // a background refresh, or a loader falling back to cached data
  // (`lib/route-loading.ts`). Without this toast, nothing would say it may be
  // out of date. A query with no data fails into its route's error panel or its
  // card's error state instead.
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (query.state.data === undefined) return
      if (isNotFound(error)) {
        // Read by a loader (nothing on screen uses it yet): the route shows its
        // not-found panel, so there's no outdated record to warn about.
        if (query.getObserversCount() === 0) return
        toast.error(t('Có dữ liệu trên trang này không còn nữa. Nội dung bạn thấy đã cũ.'))
        return
      }
      toast.error(
        t('Không làm mới được trang: {error} Nội dung bạn thấy có thể đã cũ.', {
          error: errorMessage(error),
        }),
      )
    },
  }),
  defaultOptions: {
    queries: {
      // Data loaded on hover or focus is still fresh when the click lands, so
      // the page doesn't refetch on mount. Older data shows at once and
      // refreshes in the background.
      staleTime: 30_000,
      // No `retry` default on purpose: setting one would make loaders retry too
      // (`queryClient.query()` only skips retries when `retry` is unset), and a
      // failed route should show its error panel right away.
    },
    // Without a connection a save fails at once and says so. By default it would
    // wait, with only a spinner, and go out by itself much later.
    mutations: { networkMode: 'always' },
  },
})

export const router = createRouter({
  routeTree,
  context: { auth, queryClient },
  // Hovering or focusing a link starts loading its route's code and data, so
  // most clicks render instantly.
  defaultPreload: 'intent',
  // TanStack Query owns the data and decides when it's stale, so every preload
  // and navigation runs the loaders and lets the query cache dedupe the work.
  defaultPreloadStaleTime: 0,
  // Revisiting a route waits for its loader instead of rendering the previous
  // result first. Loaders answer from the query cache at once, so this only
  // waits when a write invalidated the data (see `lib/route-loading.ts`);
  // without it, the page would show the outdated values and fix them later.
  defaultStaleReloadMode: 'blocking',
  // Show a route's pending component only if loading takes longer than a
  // second, and then keep it up for at least half a second to avoid flicker.
  defaultPendingMs: 1000,
  defaultPendingMinMs: 500,
  defaultPendingComponent: PendingPanel,
  defaultErrorComponent: RouteErrorPanel,
  defaultNotFoundComponent: () => <NotFoundPanel />,
  scrollRestoration: true,
  defaultStructuralSharing: true,
  Wrap: ({ children }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  ),
})

// Registers the router type globally. This is what makes every <Link>,
// navigate(), redirect() and useSearch() call in the app type-checked.
declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// Someone may have changed the shop's time zone since the last page. The one that is open keeps
// what it was shown with, or a time that is being typed there would mean another moment.
router.subscribe('onBeforeLoad', ({ pathChanged }) => {
  const region = queryClient.getQueryData(regionQuery.queryKey)
  if (pathChanged && region) applyRegion(region)
})

// Whenever the signed-in user changes, in this tab or another one: drop
// everything cached for the previous user and re-run the route guards. The
// `_app` guard sends a signed-out user to the login page, which returns them
// here; the login page's guard sends a signed-in user on. Hearing
// about the same user again changes nothing on screen.
let userId: number | null | undefined
let permissions: string | undefined
auth.subscribe(() => {
  const user = auth.getUser()
  const nextUserId = user?.id ?? null
  const before = permissions
  permissions = user?.permissions.toSorted().join()
  // The first time is a guard finding out who is signed in; nothing to undo yet.
  const first = userId === undefined
  if (first) userId = nextUserId
  if (nextUserId === userId) {
    // With another role, the API hides or shows other parts of the same records.
    if (!first && permissions !== before) void queryClient.invalidateQueries()
    return
  }
  userId = nextUserId
  queryClient.clear()
  router.clearCache()
  void router.invalidate()
})

// The session expired, or an admin ended it.
onUnauthorized(() => {
  if (auth.isAuthenticated()) auth.expire()
})

// An admin changed what this person may do since the page was opened.
onForbidden(auth.refresh)
