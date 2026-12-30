import type { QueryClient } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import { HeadContent, Outlet, createRootRouteWithContext } from '@tanstack/react-router'
import { TanStackRouterDevtools } from '@tanstack/react-router-devtools'

import { NotFoundScreen, RootErrorScreen } from '../components/boundaries'
import { NavigationProgress } from './-components/navigation-progress'
import { Toaster } from '../components/toaster'
import { appConfig } from '../config/app'
import type { Auth } from '../lib/auth/auth'
import { useWholeScreen } from '../lib/routing'

/** Everything loaders and `beforeLoad` can read from `context`. Provided in `src/router.tsx`. */
export interface RouterContext {
  auth: Auth
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({ meta: [{ title: appConfig.name }] }),
  component: RootLayout,
  errorComponent: RootErrorScreen,
  notFoundComponent: NotFoundScreen,
})

function RootLayout() {
  const wholeScreen = useWholeScreen()
  return (
    <>
      <HeadContent />
      <NavigationProgress />
      <Outlet />
      <Toaster atBottom={wholeScreen} />
      <ReactQueryDevtools buttonPosition="bottom-left" />
      {/* Above the other one: on the right it would cover the save buttons. */}
      <TanStackRouterDevtools
        position="bottom-left"
        toggleButtonProps={{ style: { bottom: '4.5rem' } }}
      />
    </>
  )
}
