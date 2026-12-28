import { createRouter } from '@tanstack/react-router'

import { ErrorPage, NotFoundPage } from './components/problem-page'
import { rewrite } from './lib/addresses'
import { routeTree } from './routeTree.gen'

export function getRouter() {
  return createRouter({
    routeTree,
    rewrite,
    scrollRestoration: true,
    defaultPreload: 'intent',
    // A page that was just loaded, or preloaded, is shown again as it is.
    defaultPreloadStaleTime: 30_000,
    defaultStaleTime: 30_000,
    defaultErrorComponent: ErrorPage,
    defaultNotFoundComponent: NotFoundPage,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
