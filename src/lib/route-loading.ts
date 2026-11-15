import { noop } from '@tanstack/react-query'
import type { DefaultError, QueryClient, QueryExecuteOptions, QueryKey } from '@tanstack/react-query'

/*
 * How route loaders read TanStack Query data. Every loader goes through one of
 * these two functions, so all pages treat cached data the same way:
 *
 * - Cached data is used as is, however old, and the component refreshes it in
 *   the background (`useSuspenseQuery` with the client's `staleTime`).
 * - Data a write invalidated is the exception. It's fetched again before the
 *   page shows it, so a page never opens with values that a save just changed.
 *
 * `staleTime: Infinity` gives exactly that: cached data never goes stale with
 * time, but invalidation still marks it stale. (`staleTime: 'static'`, the
 * router guide's example, ignores invalidation entirely.) This is the approach
 * the TanStack Query maintainer suggests for loaders that must not serve
 * invalidated data: https://github.com/TanStack/query/discussions/6424
 */

/** Resolves with the query's data: from the cache, or fetched first if missing or invalidated. */
export function loadQuery<
  TQueryFnData,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
  TPageParam = never,
>(
  queryClient: QueryClient,
  options: QueryExecuteOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam>,
) {
  return queryClient.query({ ...options, staleTime: Infinity })
}

/**
 * Starts loading data the page doesn't wait for; its component shows its own
 * loading and error states (with `useQuery`). Data a write invalidated is
 * dropped first, so that component shows its loading state rather than
 * outdated rows next to fresh ones.
 */
export function deferQuery<
  TQueryFnData,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
  TPageParam = never,
>(
  queryClient: QueryClient,
  options: QueryExecuteOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam>,
) {
  if (queryClient.getQueryState(options.queryKey)?.isInvalidated) {
    void queryClient.resetQueries({ queryKey: options.queryKey, exact: true })
  }
  void queryClient.query(options).catch(noop)
}
