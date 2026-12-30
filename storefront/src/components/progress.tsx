import { useRouterState } from '@tanstack/react-router'

/**
 * Moves along the bottom of the header while the next page is on its way, so that a tap on a slow
 * connection doesn't look lost. A fast page is there before it shows.
 */
export function Progress() {
  const loading = useRouterState({ select: (state) => state.isLoading })
  return <div aria-hidden="true" className="progress" data-loading={loading || undefined} />
}
