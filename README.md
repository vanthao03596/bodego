# Admin starter

A starting point for admin dashboards, built with TanStack Router, TanStack
Query, React 19, Zod 4 and Tailwind CSS 4. It ships with sign-in, an app shell,
a placeholder dashboard and two complete CRUD resources to copy from: Users, and
Projects, which refer to users.
`pnpm dev` runs against an in-memory mock API, so it works before any backend exists.

```sh
pnpm install
pnpm dev        # http://localhost:3000, any email and password sign in
pnpm build      # production build, then a full type-check
pnpm typecheck
pnpm test       # unit tests (Vitest)
pnpm test:e2e   # browser tests (Playwright); see "Tests"
```

## Project layout

```
src/
  config/
    app.ts              app name, locale, currency, localStorage prefix
    env.ts              typed VITE_* variables
    navigation.ts       sidebar entries and the home page
  lib/
    api/http.ts         the HTTP client: base URL, auth header, errors, Zod-validated responses
    api/errors.ts       ApiError (status + per-field messages)
    api/types.ts        Page<T>, QueryParams, SortDirection
    auth/               session store (token + user) and login/logout
    crud/resource.ts    createResource(): endpoints, query keys, query and mutation options
    crud/list-search.ts createListSearch(): q/sort/dir/page/pageSize + filters, in the URL
    use-zod-form.ts     small form state around a Zod schema
    format.ts           number and date formatters
  components/           generic UI: DataTable, ListFooter, form fields, dialogs, boundaries...
  features/
    users/              model (schemas, labels), api (resource), badges, form
    projects/           the same for a resource that refers to another (its owner, a user)
    dashboard/          summary schema and query
  routes/               file-based routes (see below)
  mocks/                the mock API; delete it once a real backend exists
```

Routes:

```
__root.tsx                    router context type, progress bar, root error/404
index.tsx                     /  -> redirects to the home page
login.tsx                     /login?redirect=...
_app.tsx                      pathless: auth guard (beforeLoad) + app shell
_app/dashboard.tsx            /dashboard?range=
_app/users/route.tsx          /users        search schema + toolbar
_app/users/index.tsx          /users        results table (loaderDeps -> context -> loader)
_app/users_/new.tsx           /users/new    create form
_app/users_/$userId/route.tsx /users/:id    loader, header, tabs, delete
_app/users_/$userId/index.tsx               overview tab, with a card of the user's projects
_app/users_/$userId/edit.tsx                edit tab, with an unsaved-changes guard
_app/projects/, _app/projects_/             the same six routes for /projects
```

The Vite plugin generates `src/routeTree.gen.ts` (don't edit it) and splits each
route into its own chunk.

## Connecting a real backend

1. Copy `.env.example` to `.env.local` and set:
   - `VITE_API_MOCK=false`
   - `VITE_API_URL`: a full URL (`https://api.example.com`), or `/api` plus
     `API_PROXY_TARGET=http://localhost:8080` to proxy through the dev server and avoid CORS.
2. Make the backend follow the conventions below, or adapt the client in the
   few places noted.
3. Delete `src/mocks/` and `src/components/network-menu.tsx`, and the
   `NetworkMenu` line in `src/routes/_app.tsx`.

Without `VITE_API_MOCK`, the mock is on for `pnpm dev` and off for `pnpm build`.

### API conventions

| Request | Response |
| --- | --- |
| `POST /auth/login` `{ email, password }` | `{ token, user: { id, name, email } }` |
| `GET /things?q=&sort=&dir=asc\|desc&page=&pageSize=&<filter>=` | `{ items, total, page, pageSize, pageCount }` |
| `GET /things/:id` | the item, or 404 |
| `POST /things` | the created item, complete (as `GET /things/:id` would return it) |
| `PATCH /things/:id` | the updated item, complete |
| `DELETE /things/:id` | any body, ignored |
| any error | status code + `{ message?, fieldErrors?: { [field]: message } }` |

- The item a `POST` or `PATCH` returns is cached as that item's detail and shown
  without fetching it again. If your API returns something else from a write,
  change `saved()` in `src/lib/crud/resource.ts` to only invalidate.
- Requests carry `Authorization: Bearer <token>`. A 401 on any of them signs the
  user out and sends them to the login page, which returns them afterwards.
- Filters with several values repeat the key: `?status=active&status=invited`.
- `fieldErrors` (from a 409 or 422) show next to the matching form fields.

Where to change them if your API differs:

| Convention | Place |
| --- | --- |
| Auth header, error body, query encoding, base URL | `src/lib/api/http.ts` |
| Login path and response shape | `src/lib/auth/auth.ts`, `sessionSchema` in `session.ts` |
| List page shape | `pageSchema` in `src/lib/api/types.ts` |
| CRUD paths and methods (PATCH vs PUT) | `src/lib/crud/resource.ts` |

Every response is validated with a Zod schema. When the backend sends something
else, the request fails with a readable message and the details are logged to
the console, instead of breaking somewhere deep in a component.

The session token is kept in localStorage. If your backend can use an httpOnly
cookie instead, prefer it (see the note in `src/lib/auth/session.ts`).

## Adding a resource

Use `features/users` and `routes/_app/users*` as the template, or
`features/projects` and `routes/_app/projects*` if the resource refers to
another one. For a resource called "invoices":

1. **Model**, `src/features/invoices/model.ts`: the item schema
   (`invoiceSchema`), the input schema for create and update
   (`invoiceInputSchema`, with user-facing messages), the sort keys, and labels
   for any enums.
2. **API**, `src/features/invoices/api.ts`:
   ```ts
   export const invoicesResource = createResource({
     key: 'invoices',
     path: '/invoices',
     schema: invoiceSchema,
     input: { create: invoiceInputSchema, update: invoiceInputSchema },
   })
   ```
   Leave out `input` for a read-only resource. The result has `queries` (list,
   detail) for loaders and components, and `mutations` (create, update, remove)
   for `useMutation`. Endpoints that aren't CRUD get a `queryOptions` written
   by hand, like `features/dashboard/api.ts`.
3. **List**: copy `routes/_app/users/route.tsx` (search schema via
   `createListSearch`, toolbar) and `users/index.tsx` (columns for `DataTable`,
   `ListFooter`).
4. **Create, detail and edit**: copy `routes/_app/users_/`, and a form component
   like `features/users/user-form.tsx`. Drop `params.parse` if ids are strings.
5. **Navigation**: add `{ to: '/invoices', label: 'Invoices', icon: ... }` to
   `src/config/navigation.ts`.
6. **Mock** (optional, while the backend isn't ready): seed rows and
   `crudRoutes({...})` in `src/mocks/invoices.ts`, then register them in
   `src/mocks/index.ts`.

**A resource that refers to another** (a project has an owner, who is a user).
Projects show the three places this touches:

- The item schema has the referenced record joined in
  (`owner: { id, name } | null`), and the input schema sends its id (`ownerId`).
  The list and detail pages then need no second request, and a save's response
  already carries the new owner's name. The mock does the join in `present`.
- A form field that picks the reference loads its options like any other route
  data: the route puts their `queryOptions` in `context`, the loader waits for
  them, and the form reads them (`routes/_app/projects_/new.tsx`). Projects offer
  the admins, who fit a plain select; a reference with many candidates needs a
  search box instead.
- The other resource's pages can show the relation too. A user's page lists
  their projects in a card that loads after the page (`deferQuery`).

Nothing has to declare that projects depend on users. Every write invalidates
every query, so renaming or deleting a user reloads the projects pages before
they show again.

Run `pnpm typecheck` as you go. Links, params and search params are all
checked against the route tree, so a wrong path or a missing param is a compile error.

## How it fits together

**Type-safe links and navigation.** `src/router.tsx` registers the router type,
so every `<Link>`, `navigate()`, `redirect()` and `useSearch()` is checked
against the route tree. Styled links are made with `createLink`
(`src/components/links.tsx`) and keep the same checking; the sidebar and the
home link use `linkOptions`. Generic components that render links (`DataTable`
sort headers, `Pagination`, `ListFooter`) take a `render...Link` callback, so
the page writes the link with its own route and the checking still applies. The
one untyped navigation is the post-login `?redirect=`, which is checked to be a
same-origin path first (`src/lib/routing.ts`).

**URL state.** Search, filters, sort, page, page size, the dashboard range and
the active tab all live in the URL, so any screen can be bookmarked, shared, or
restored with Back. `createListSearch` gives every field a `.default()` and a
`.catch()`, so links only pass what they change and a hand-edited URL falls back
to defaults. `stripSearchParams` keeps default values out of the URL.

**Data loading.** The router coordinates and TanStack Query caches, following
[the router's TanStack Query guide](https://tanstack.com/router/latest/docs/integrations/query)
and [Reliable Query Prefetching with TanStack Router](https://tkdodo.eu/blog/reliable-query-prefetching-with-tanstack-router):

- Each route builds the query options it needs in its `context` function from
  `params` and `loaderDeps`; child routes inherit them.
- Loaders call `loadQuery(queryClient, options)` (`src/lib/route-loading.ts`):
  cached data returns at once however old it is, and the component refreshes
  it in the background; data that is missing, or that a write invalidated, is
  fetched before the route renders. (`staleTime: 'static'` on its own, as in the
  router guide, would also serve invalidated data, so a page could open with
  values a save had just changed.) The router's `defaultStaleReloadMode:
  'blocking'` makes revisits wait for the loader too, instead of rendering the
  previous result while it reloads in the background. If fetching invalidated
  data fails, the loader returns the cached data rather than failing the page,
  except for a record that no longer exists, which shows the not-found panel.
- Components read the same options with `Route.useRouteContext()` and
  `useSuspenseQuery`, so they can't ask for different data than was prefetched.
- `defaultPreload: 'intent'` loads a route's code and data on hover or focus.
- The dashboard starts its "latest users" request with `deferQuery` and doesn't
  wait for it; that card has its own loading and error states, and shows its
  loading state rather than invalidated rows.

**After a write.** Pages pass `resource.mutations.create()`, `.update(id)` or
`.remove(id)` to `useMutation`. Each one keeps the cache correct in its own
`onSuccess`:

- Create and update put the item from the response into the cache as that
  item's detail, so the page that shows it next opens without another request.
  A fetch of that item still in flight is cancelled first, so an older response
  can't overwrite the saved values.
- Every other query is invalidated (other resources, like the dashboard, may
  include the changed data), and the ones on screen refetch. Every other page
  then loads fresh data before it shows, so nothing opens with outdated values.
- A delete doesn't refetch the deleted record, which is still on screen until
  the page navigates away. After navigating, the page removes it from the cache
  (`queryClient.removeQueries`), so Back shows the not-found panel.

Navigation after a save happens in the `mutate` call's own callback. A save that
changes loader data (the edit page's document title) also calls
`router.invalidate()` there, with a `filter` for that one route: an invalidated
route shows its pending skeleton at once on its next visit, so invalidating
every route would flash the list's skeleton. A write that isn't create, update
or delete calls `resource.invalidate(queryClient)` in its own `onSuccess`.

**Pending and error boundaries.** A list's toolbar lives in a parent route and
its results in a child route, so changing a filter reloads only the results:
short reloads dim the old results, loads over a second show the route's
skeleton, and the search box keeps focus. Error, not-found and pending UI are per
route. Retry re-runs the loaders, which refetch the failed queries. Loaders don't
retry, so a route's error panel shows at once. That's also why the `QueryClient`
has no `retry` default: one would apply to loaders too. When a fetch fails but
the page still shows cached data (a background refresh, or a loader falling back
to the cache), a toast says it may be out of date (`QueryCache` `onError` in
`src/router.tsx`, after the query's retries), as described in
[React Query Error Handling](https://tkdodo.eu/blog/react-query-error-handling).

**Forms.** `useZodForm` validates with the same schema the API layer sends, and
shows server `fieldErrors` next to their fields. Messages only change on submit,
and a failed submit moves focus to the first invalid field (attach
`form.formRef` to the `<form>`). `UnsavedChangesGuard` asks
before leaving a dirty form, both for in-app navigation and for closing the tab.

## Trying the boundaries

With the mock API, the **Mock API** menu in the header slows requests down (up
to about 3 s) or makes them fail. Slow loads show the pending skeletons; failures
show the error panels with a retry button. `/users/abc` and `/users/999999` show
the not-found states. Signing in with the email of a disabled seeded user shows a
login error. The TanStack Query and Router devtools sit in the bottom corners.

## Tests

**Unit tests** (`pnpm test`, Vitest, `src/**/*.test.ts`) cover the data layer
without a browser: `createResource` (what each write does to the cache) and the
loader helpers in `lib/route-loading.ts`. They stub `fetch` per test with
`src/test/api-stub.ts`, which also lets a test decide when a request answers,
e.g. to check that a response from before a save can't overwrite the saved item.

**Browser tests** (`pnpm test:e2e`, Playwright, `e2e/`) run the real app from a
production build against the mock API. Run `pnpm exec playwright install chromium`
once first. The mock's data lives in the page, so every test starts from the same
seed. They cover create, edit and delete for both resources, failed saves, a
failed reload, and one resource's writes showing on another's pages.

Most of them end with the same check: after a write, no page shows the value
from before it, not even for a moment. `watchFor(page, text)` in `e2e/support.ts`
records every page that showed `text`, on each DOM change, so a page that
rendered outdated data and then fixed it still fails the test.

Two things to know when writing more:

- Navigate inside the app (links, Back) once a test has data to keep.
  `page.goto` reloads the page, which resets the mock data and the cache.
- A navigation changes the URL first and keeps the previous page on screen
  until the next one has loaded. Wait for something on the new page, not for
  the URL, before reading from it.

## Not included yet

Role-based access control, i18n, a code generator for new resources, and a
visual design beyond plain Tailwind defaults.
