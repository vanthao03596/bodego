# Admin starter

A starting point for admin dashboards, built with TanStack Router, TanStack
Query, React Hook Form, React 19, Zod 4 and Tailwind CSS 4. It ships with sign-in, an app shell,
a placeholder dashboard and one complete CRUD resource (Users) to copy from.
`pnpm dev` runs against an in-memory mock API, so it works before any backend exists.

```sh
pnpm install
pnpm dev        # http://localhost:3000, any email and password sign in
pnpm build      # production build, then a full type-check
pnpm typecheck
pnpm test       # Vitest, once; pnpm test:watch re-runs on change
pnpm lint       # oxlint; pnpm lint:fix applies the safe fixes
pnpm format     # oxfmt; pnpm format:check only reports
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
    use-zod-form.ts     React Hook Form + Zod, with the options every form here needs
    format.ts           number and date formatters
  components/           generic UI: DataTable, ListFooter, form fields, dialogs, boundaries...
  features/
    users/              model (schemas, labels), api (resource), badges, form
    dashboard/          summary schema and query
  routes/               file-based routes (see below)
  mocks/                the mock API; delete it once a real backend exists
  test/                 test setup, and tests that drive the whole app
```

Routes:

```
__root.tsx                    router context type, progress bar, root error/404
index.tsx                     /  -> redirects to the home page
login.tsx                     /login?redirect=...
logout.tsx                    /logout       ends the session, then shows the login page
_app.tsx                      pathless: auth guard (beforeLoad) + app shell
_app/dashboard.tsx            /dashboard?range=
_app/users/route.tsx          /users        search schema + toolbar
_app/users/index.tsx          /users        results table (loaderDeps -> context -> loader)
_app/users_/new.tsx           /users/new    create form
_app/users_/$userId/route.tsx /users/:id    loader, header, tabs, delete
_app/users_/$userId/index.tsx               overview tab
_app/users_/$userId/edit.tsx                edit tab, with an unsaved-changes guard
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

| Request                                                        | Response                                                          |
| -------------------------------------------------------------- | ----------------------------------------------------------------- |
| `POST /auth/login` `{ email, password }`                       | `{ token, user: { id, name, email } }`                            |
| `GET /things?q=&sort=&dir=asc\|desc&page=&pageSize=&<filter>=` | `{ items, total, page, pageSize, pageCount }`                     |
| `GET /things/:id`                                              | the item, or 404                                                  |
| `POST /things`                                                 | the created item, complete (as `GET /things/:id` would return it) |
| `PATCH /things/:id` with only the changed fields               | the updated item, complete                                        |
| `DELETE /things/:id`                                           | any body, ignored                                                 |
| any error                                                      | status code + `{ message?, fieldErrors?: { [field]: message } }`  |

- The item a `POST` or `PATCH` returns is cached as that item's detail and shown
  without fetching it again. If your API returns something else from a write,
  change `saved()` in `src/lib/crud/resource.ts` to only invalidate.
- Requests carry `Authorization: Bearer <token>`. A 401 on any of them signs the
  user out and sends them to the login page, which returns them afterwards.
- Filters with several values repeat the key: `?status=active&status=invited`.
- `fieldErrors` (from a 409 or 422) show next to the matching form fields.

Where to change them if your API differs:

| Convention                                        | Place                                                   |
| ------------------------------------------------- | ------------------------------------------------------- |
| Auth header, error body, query encoding, base URL | `src/lib/api/http.ts`                                   |
| Login path and response shape                     | `src/lib/auth/auth.ts`, `sessionSchema` in `session.ts` |
| List page shape                                   | `pageSchema` in `src/lib/api/types.ts`                  |
| CRUD paths and methods (PATCH vs PUT)             | `src/lib/crud/resource.ts`                              |

Every response is validated with a Zod schema. When the backend sends something
else, the request fails with a readable message and the details are logged to
the console, instead of breaking somewhere deep in a component.

The session token is kept in localStorage. If your backend can use an httpOnly
cookie instead, prefer it (see the note in `src/lib/auth/session.ts`).

## Adding a resource

Use `features/users` and `routes/_app/users*` as the template. For a resource
called "projects":

1. **Model**, `src/features/projects/model.ts`: the item schema
   (`projectSchema`), the input schema for create
   (`projectInputSchema`, with user-facing messages), its partial version for
   update (`projectUpdateSchema = projectInputSchema.partial()`), the sort keys,
   and labels for any enums.
2. **API**, `src/features/projects/api.ts`:
   ```ts
   export const projectsResource = createResource({
     key: 'projects',
     path: '/projects',
     schema: projectSchema,
     input: { create: projectInputSchema, update: projectUpdateSchema },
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
5. **Navigation**: add `{ to: '/projects', label: 'Projects', icon: ... }` to
   `src/config/navigation.ts`.
6. **Mock** (optional, while the backend isn't ready): seed rows and
   `crudRoutes({...})` in `src/mocks/projects.ts`, then register them in
   `src/mocks/index.ts`.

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

Navigation after a save happens in the `mutate` call's own callback, and so does
the confirmation: `toast.success(...)` from `src/components/toaster.tsx`. A delete
shows it after navigating, because screen readers can't announce anything behind
an open dialog. A save that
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

**Forms.** Forms use [React Hook Form](https://react-hook-form.com) through
`useZodForm` (`src/lib/use-zod-form.ts`), which returns everything `useForm` does
plus `submit` for the `<form>`:

- It validates with the same Zod schema the API layer sends. Messages appear on
  submit and update as the user corrects a field; focus moves to the first one.
- Server `fieldErrors` show next to their fields the same way.
- Fields the user hasn't edited follow the record, also when a background refresh
  changes it. `onSubmit(values, changes)` gets every field and only the edited
  ones. Creates send `values`; updates send `changes`, so saving a form that was
  open for a while doesn't undo what someone else saved to another field. If your
  API replaces the whole record (PUT), send `values` and have the backend reject
  outdated versions. `changes` works per top-level field: editing one line of an
  array sends the whole array.

Spread `register('name')` onto `TextField`, `TextareaField` and `SelectField`. Wrap
components with their own value and change props, like `ChoiceField`, in
`Controller` (`features/users/user-form.tsx` shows both). Rows that can be added
and removed use `useFieldArray` with the form's `control`. The login page has no
state to manage, so it reads its `FormData` directly.

`UnsavedChangesGuard` asks before leaving an edited form, both for in-app
navigation and for closing the tab.

**Session.** `src/router.tsx` reacts to the signed-in user changing, whichever
way it happens (signing in or out, a 401, another tab): it clears the query and
router caches and re-runs the route guards. Sign out by navigating to `/logout`,
not by calling `auth.logout()`, so a form with unsaved changes can ask first.

## Tests

Vitest runs the `*.test.ts(x)` files in jsdom. Unit tests sit next to the code
they cover. `src/test/app.test.tsx` starts the real router with a stubbed `fetch`
(`src/test/app.tsx`), for behaviour that spans routes, session, cache and forms.
Keep tests out of `src/routes/`, where every file becomes a route. The CI
workflow (`.github/workflows/ci.yml`) runs lint, the format check, the tests, the
build and the type-check on every pull request and on `main`.

## Linting and formatting

[oxlint](https://oxc.rs/docs/guide/usage/linter) and
[oxfmt](https://oxc.rs/docs/guide/usage/formatter), configured in `.oxlintrc.json`
and `.oxfmtrc.json`. ESLint isn't an option for now: typescript-eslint doesn't
support TypeScript 7. The lint rules cover correctness, React hooks, accessibility,
unhandled promises, and TanStack's own rules for Query and Router; oxfmt also sorts
Tailwind classes. When a rule is wrong for one line, disable it there and say why:
`// oxlint-disable-next-line rule -- reason`. In VS Code, the recommended Oxc
extension shows problems and formats on save.

## Trying the boundaries

With the mock API, the **Mock API** menu in the header slows requests down (up
to about 3 s) or makes them fail. Slow loads show the pending skeletons; failures
show the error panels with a retry button. `/users/abc` and `/users/999999` show
the not-found states. Signing in with the email of a disabled seeded user shows a
login error. The TanStack Query and Router devtools sit in the bottom corners.

## Not included yet

Role-based access control, i18n, a code generator for new resources, and a
visual design beyond plain Tailwind defaults.
