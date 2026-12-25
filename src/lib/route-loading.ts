import { noop } from '@tanstack/react-query'
import type {
  DefaultError,
  QueryClient,
  QueryExecuteOptions,
  QueryKey,
} from '@tanstack/react-query'
import { isNotFound } from '@tanstack/react-router'

/*
 * How route loaders read TanStack Query data. Every loader goes through one of
 * these two functions, so all pages treat cached data the same way:
 *
 * - Cached data is used as is, however old, and the component refreshes it in
 *   the background (`useSuspenseQuery` with the client's `staleTime`).
 * - Data a write invalidated is the exception. It's fetched again before the
 *   page shows it, so a page never opens with values that a save just changed.
 * - If that fetch fails, the page shows the cached data instead of an error
 *   panel, and a toast says it may be out of date (`QueryCache` `onError` in
 *   `src/router.tsx`). A record that no longer exists (`notFound()`) is never
 *   shown: the route's not-found panel renders instead.
 *
 * `staleTime: Infinity` gives exactly that: cached data never goes stale with
 * time, but invalidation still marks it stale. (`staleTime: 'static'`, the
 * router guide's example, ignores invalidation entirely.) Invalidated data is
 * stale for every other `staleTime`, so passing one is enough; no need to check
 * `isInvalidated` by hand, as the TanStack Query maintainer answered in
 * https://github.com/TanStack/query/discussions/6424
 */

/**
 * Resolves with the query's data: from the cache, or fetched first if missing or
 * invalidated. When fetching invalidated data fails, resolves with the cached
 * data anyway, unless the record no longer exists.
 */
export async function loadQuery<
  TQueryFnData,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
  TPageParam = never,
>(
  queryClient: QueryClient,
  options: QueryExecuteOptions<TQueryFnData, TError, TData, TQueryData, TQueryKey, TPageParam>,
): Promise<TData> {
  try {
    return await queryClient.query({ ...options, staleTime: Infinity })
  } catch (error) {
    // A failed fetch keeps the query's previous data.
    const cached = queryClient.getQueryState(options.queryKey)?.data as TQueryData | undefined
    if (cached === undefined || isNotFound(error)) throw error
    return options.select ? options.select(cached) : (cached as unknown as TData)
  }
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
