import type { QueryClient } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import { HeadContent, Outlet, createRootRouteWithContext } from '@tanstack/react-router'
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'

import type { Auth } from '../auth'
import { NotFoundScreen, RootErrorScreen } from '../components/boundaries'
import { NavigationProgress } from '../components/navigation-progress'

/** Everything loaders and `beforeLoad` can read from `context`. Provided in `src/router.tsx`. */
export interface RouterContext {
  auth: Auth
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({ meta: [{ title: 'Acme Admin' }] }),
  component: RootLayout,
  errorComponent: RootErrorScreen,
  notFoundComponent: NotFoundScreen,
})

function RootLayout() {
  return (
    <>
      <HeadContent />
      <NavigationProgress />
      <Outlet />
      <ReactQueryDevtools buttonPosition="bottom-left" />
      <TanStackRouterDevtools position="bottom-right" />
    </>
  )
}
