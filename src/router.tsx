import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createRouter } from '@tanstack/react-router'

import { NotFoundPanel, PendingPanel, RouteErrorPanel } from './components/boundaries'
import { onUnauthorized } from './lib/api/http'
import { auth } from './lib/auth/auth'
import { routeTree } from './routeTree.gen'

export const queryClient = new QueryClient({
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

// An expired or revoked token: sign out and re-run the route guards, so the
// `_app` guard sends the user to the login page, which returns them here.
onUnauthorized(() => {
  if (!auth.isAuthenticated()) return
  auth.logout()
  void router.invalidate()
})
