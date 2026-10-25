import { useRouterState } from '@tanstack/react-router'

/**
 * True while a navigation that only changes the search params of the current
 * page is loading, e.g. a new filter or page number. Views use it to dim their
 * previous results instead of swapping in a skeleton for short reloads.
 */
export function useIsRefreshing() {
  return useRouterState({
    select: (state) =>
      state.status === 'pending' &&
      state.location.pathname === state.resolvedLocation?.pathname &&
      state.location.searchStr !== state.resolvedLocation.searchStr,
  })
}
