import { createRouter } from '@tanstack/react-router'

import { ErrorPage, NotFoundPage } from './components/problem-page'
import { rewrite } from './lib/addresses'
import type { Glimpse } from './lib/glimpse'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  return createRouter({
    routeTree,
    rewrite,
    scrollRestoration: true,
    defaultPreload: 'intent',
    // A page that was just loaded is shown again as it is.
    defaultStaleTime: 30_000,
    defaultErrorComponent: ErrorPage,
    defaultNotFoundComponent: NotFoundPage,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
  interface HistoryState {
    /** For the page of a product, which shows this until the rest has arrived. */
    product?: Glimpse
  }
}
