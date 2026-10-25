# Acme Admin

A small store admin (dashboard, customers, orders) built with TanStack Router,
TanStack Query, React 19, Zod 4 and Tailwind CSS 4. The data comes from an in-memory mock API
with adjustable latency and failure injection, so it runs with no backend.

```sh
pnpm install
pnpm dev        # http://localhost:3000, sign in with any name
pnpm build      # production build, then a full type-check
pnpm typecheck
```

## Route tree

File-based routes in `src/routes`. The Vite plugin generates
`src/routeTree.gen.ts` (don't edit it) and splits every route's components into
their own chunk (`autoCodeSplitting: true` in `vite.config.js`).

```
__root.tsx                       router context type, progress bar, root error/404
index.tsx                        /  -> redirects to /dashboard
login.tsx                        /login?redirect=...
_app.tsx                         pathless: auth guard (beforeLoad) + app shell
_app/dashboard.tsx               /dashboard?range=&metric=
_app/customers/route.tsx         /customers   search schema + toolbar
_app/customers/index.tsx         /customers   results (loaderDeps -> context -> loader)
_app/customers_/$customerId/     /customers/$customerId (un-nested from the list layout)
  route.tsx                        typed numeric param, loader, tabs
  index.tsx                        overview
  edit.tsx                         form with an unsaved-changes blocker
_app/orders/route.tsx            /orders      search schema + toolbar
_app/orders/_list.tsx            pathless: list data, renders the detail beside it
_app/orders/_list/index.tsx      "no order selected"
_app/orders/_list/$orderId.tsx   /orders/$orderId
```

## How it fits together

**Type-safe links and navigation.** `src/router.tsx` registers the router type,
so every `<Link>`, `navigate()`, `redirect()` and `useSearch()` is checked
against the route tree: unknown paths, missing params, a string where a numeric
id belongs, or an unknown search value are compile errors. Styled links are made
with `createLink` (`src/components/links.tsx`) and keep the same checking; the
sidebar uses `linkOptions`. The one untyped navigation is the post-login
`?redirect=`, which is a runtime URL; it is checked to be a same-origin path
first (`src/lib/routing.ts`).

**Params and search schemas.** `$customerId` and `$orderId` are parsed to
numbers once, in `params.parse`; a non-numeric id throws `notFound()`. Each list
validates its search params with a Zod schema where every field has
`.default()` and `.catch()`, so links only pass what they change, and a
hand-edited URL falls back to defaults instead of erroring.
`stripSearchParams` keeps default values out of the URL.

**URL state.** Filters, sort, page, page size, table/cards view, dashboard
range and chart metric, the selected order and the active customer tab all live
in the URL, so any screen can be bookmarked, shared, or restored with Back.
Params that only change presentation (`view`, `metric`) are left out of
`loaderDeps`, so switching them doesn't refetch.

**Data loading with TanStack Query.** The router coordinates and TanStack
Query caches, following the router's
[TanStack Query guide](https://tanstack.com/router/latest/docs/integrations/query)
and [Reliable Query Prefetching with TanStack Router](https://tkdodo.eu/blog/reliable-query-prefetching-with-tanstack-router):

- `src/router.tsx` creates the `QueryClient`, puts it on the router context
  and wraps the app in `QueryClientProvider` through `Wrap`.
  `defaultPreloadStaleTime: 0` hands every preload and navigation to the query
  cache, which decides what's fresh (`staleTime: 30_000`).
- `src/api/queries.ts` holds the `queryOptions` for every read endpoint.
- Each route builds the options it needs in its `context` function from
  `params` and `loaderDeps`. That function only re-runs when they change, and
  child routes inherit its result.
- Loaders read those options from `context` and call
  `queryClient.query({ ...options, staleTime: 'static' })`: cached data returns
  at once, anything missing is fetched before the route renders.
- Components read the same options with `Route.useRouteContext()` and pass them
  to `useSuspenseQuery`, so they can't ask for different data than the loader
  prefetched.
- `ensureQueryData`, `fetchQuery` and `prefetchQuery` are deprecated in
  TanStack Query 5, so nothing here uses them. `queryClient.query()` replaces
  all three.

`defaultPreload: 'intent'` starts loading a route's code and data on hover or
focus. The dashboard starts its slower "latest orders" request without awaiting
it, and that card reads it with `useQuery` and shows its own loading and error
states. Mutations use `useMutation`: its `onSuccess` calls
`queryClient.invalidateQueries()`, which refetches what's on screen before the
mutation settles, and navigating away after a save happens in the `mutate`
call's own callback.

**Pending and error boundaries.** Each list's toolbar lives in a parent route
and its results in a child route. When a filter changes, only the results
reload: short reloads dim the old results, and loads over a second show that
route's skeleton, while the search box stays mounted and focused. Error,
not-found and pending UI are per route, so a failed order panel leaves the list
beside it working. Retry calls `router.invalidate()`. That re-runs the loaders,
which refetch the failed queries, and the error panel resets TanStack Query's
error boundary as the router guide recommends.

## Trying the boundaries

Use **Network** in the header to slow the mock API down (up to about 3 s) or
make requests fail, then browse. Slow loads show the pending skeletons; failures
show the error panels with a retry button. Loaders don't retry, so a route's
error panel appears right away. Queries that components start themselves (the
dashboard's latest orders card, or its "Try again") use TanStack Query's
default of 3 retries, so that card shows its error only after the retries.
The TanStack Query devtools sit in the bottom-left corner. `/orders/abc` and `/customers/999999`
show the not-found states.
