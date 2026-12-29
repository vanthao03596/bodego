# Contributing

This is about the panel, in `src/`. The [API](api/README.md) and the [website](storefront/README.md)
have their own READMEs, and the [quick start](README.md#quick-start) gets all three running.

## Commands

```sh
pnpm dev        # http://localhost:3000, needs the API: `make run` in api/
pnpm build      # production build, then a full type-check
pnpm typecheck
pnpm messages   # messages/*.json to functions; dev, build, test, lint and typecheck do it too
pnpm test       # Vitest, once; pnpm test:watch re-runs on change
pnpm lint       # oxlint; pnpm lint:fix applies the safe fixes
pnpm format     # oxfmt; pnpm format:check only reports
```

GitHub runs the lint, the format check, the tests and the build on every pull request, for the panel, for
`api/` and for `storefront/`. `pnpm check` here runs the same for the parts that your branch changes, one
at a time, and skips files that passed in the last day.

The website uses the API's public routes under `/v1/store`, in `api/internal/storefront`, which need no
login: whatever they return, anyone can read.

## Roles

What someone may do comes from their role. The first person to sign in becomes admin and adds the others
on the Staff page. Admins make and change roles on the Roles page; the shop starts with these:

| Role          | Can                                                                 |
| ------------- | ------------------------------------------------------------------- |
| Quản trị viên | do everything, and is the only one to manage staff and roles; fixed |
| Biên tập viên | change the shop: orders, products, stock, discounts, most settings  |
| Người xem     | see everything except staff                                         |
| Bán hàng      | take orders, record payments, ship, look after customers            |
| Kho           | ship, receive returns, count and move stock                         |
| Kế toán       | record payments, refund, see costs and sales figures, export lists  |

## Project layout

```
api/                    the Go backend
messages/               what the panel says, a file for each language
src/
  config/
    app.ts              app name
    storage.ts          localStorage prefix
    navigation.ts       sidebar groups and the home page
  lib/
    api/http.ts         the HTTP client: errors, Zod-validated responses
    api/errors.ts       ApiError (status + per-field messages)
    api/types.ts        Page<T>, QueryParams, SortDirection
    auth/               who is signed in, useCan(), the list of permissions
    crud/resource.ts    createResource(): endpoints, query keys, query and mutation options
    crud/list-search.ts createListSearch(): q/sort/dir/page/pageSize + filters, in the URL
    text.ts             `m`, the messages, and the language that they're in
    money.ts            amounts: format, read from a text box, Zod fields
    use-zod-form.ts     React Hook Form + Zod, with the options every form here needs
  components/           generic UI: lists, record pages, form fields, pickers, dialogs...
  features/<name>/      model (schemas, labels), api (resource), components several routes share
  routes/               file-based routes, each folder with its own -components/
  test/                 test setup, and tests that drive the whole app
```

Most sections have the same routes, here for products:

```
_app/products/route.tsx          /products        search schema + toolbar
_app/products/index.tsx          /products        results table (loaderDeps -> context -> loader)
_app/products/-components/       (no route)       the columns of the table
_app/products_/new.tsx           /products/new    create form
_app/products_/$productId.tsx    /products/:id    the record: edit form, delete
_app/products_/-components/      (no route)       the form and dialogs of the two pages above
```

A component that only the routes of one folder use lives in that folder's `-components/`.
The router skips files and folders whose name starts with `-`, so they don't become
routes. When a route in another folder needs the component too, move it to
`features/<name>/`, or to `components/` if it knows nothing about the shop. Models and API
calls always stay in `features/`.

Short lists (locations, customer groups) are one page with a dialog. The `_app.tsx`
layout has the auth guard and the app shell. The Vite plugin generates
`src/routeTree.gen.ts` (don't edit it) and splits each route into its own chunk.

## API conventions

| Request                                                        | Response                                                          |
| -------------------------------------------------------------- | ----------------------------------------------------------------- |
| `GET /things?q=&sort=&dir=asc\|desc&page=&pageSize=&<filter>=` | `{ items, total, page, pageSize, pageCount }`                     |
| `GET /things/:id`                                              | the item, or 404                                                  |
| `POST /things`                                                 | the created item, complete (as `GET /things/:id` would return it) |
| `PATCH /things/:id` with only the changed fields               | the updated item, complete                                        |
| `POST /things/:id/<action>`                                    | the changed item, complete                                        |
| `DELETE /things/:id`                                           | nothing                                                           |
| any error                                                      | status code + `{ detail, errors?: [{ location, message }] }`      |

- The item a write returns is cached as that item's detail and shown without
  fetching it again.
- The session is an httpOnly cookie, so the API has to be on the same origin: the
  dev server proxies `/v1`, `/auth`, `/images` and `/pay` to `localhost:8080`. A 401 sends the user to
  the login page, which returns them afterwards.
- Filters with several values repeat the key: `?status=active&status=draft`.
- Errors with a `location` such as `body.title` show next to that form field.
- Amounts are whole numbers of the currency's smallest unit: 1250 is $12.50, or 1.250 ₫.
  `parseMoney` reads what people type and paste, whichever country writes it that way: "1,234.50"
  and "1.234,50" are the same. "1.500" isn't clear where the currency has cents and the country
  writes 1.50, so forms refuse it and show an example.
- Phone numbers and addresses come the way they're stored: `+6581234567`, the state `CA`. Show them
  with `formatPhone` and `addressLines`, and take them with `phoneFormSchema`, `addressFormSchema` and
  `AddressFields`, which know what each country has.

Every response is validated with a Zod schema. When the backend sends something
else, the request fails with a readable message and the details are logged to
the console, instead of breaking somewhere deep in a component.

## Adding a section

1. **Model**, `src/features/<name>/model.ts`: the schema of the item, the schema of
   the form (with user-facing messages), the sort keys, and labels for any enums.
2. **API**, `src/features/<name>/api.ts`: a `createResource({ key, path, schema })`. Add
   `row` when the rows of the list have other fields than the item. Endpoints that
   aren't CRUD get a `queryOptions` written by hand, or `resource.action(id, name)`.
3. **Pages**: copy `routes/_app/customers*`, the simplest complete example. The form goes in
   `routes/_app/<name>_/-components/`.
4. **Navigation**: add it to a group in `src/config/navigation.ts`. The first page of a group is
   always in the sidebar; the others show under it while one of them is open.

Hide what someone's role doesn't allow with `useCan('products.edit')`, give the page `needs` in
`navigation.ts`, and link to other parts of the shop with `AreaLink`. The API refuses it either
way. A new permission goes in `src/lib/auth/permissions.ts` and in
`api/internal/auth/permission.go`. Run
`pnpm typecheck` as you go. Links, params and search params are all checked against
the route tree, so a wrong path or a missing param is a compile error.

## How it fits together

**Type-safe links and navigation.** `src/router.tsx` registers the router type,
so every `<Link>`, `navigate()`, `redirect()` and `useSearch()` is checked
against the route tree. Styled links are made with `createLink`
(`src/components/links.tsx`) and keep the same checking; the sidebar and the
home link use `linkOptions`. A list's main column is a `RowLink`: `DataTable` follows it
from anywhere in the row. Generic components that render links (`DataTable`
sort headers, `Pagination`, `ListFooter`) take a `render...Link` callback, so
the page writes the link with its own route and the checking still applies. The
one untyped navigation is the post-login `?redirect=`, which is checked to be a
same-origin path first (`src/lib/routing.ts`).

**URL state.** Search, filters, sort, page, page size, the dashboard range and
the active tab all live in the URL, so any screen can be bookmarked, shared, or
restored with Back. `createListSearch` gives every field a `.default()` and a
`.catch()`, so links only pass what they change and a hand-edited URL falls back
to defaults. `stripSearchParams` keeps default values out of the URL.

**Filters of a list.** `ListToolbar` keeps them in one row. Few filters are its children and
stay in view, without labels, so their empty option says of what ("Tất cả danh mục").
Many go in `more`: behind a button, with the ones that are on next to it. `tabs` puts
tabs above the list for what people work from, as on the orders page. Their numbers come
from `GET /orders/counts`.

**Saved tabs and columns.** Give `ListToolbar` and `ListResults` the same `list` name and
`columns` (in the route's `-components/columns.tsx`), and people can save the filters that are
on as a tab of their own, and choose which columns they see. Both are kept per person by the
API (`src/lib/list-settings.ts`), under the name of the list and the `id` of the columns, so
don't change those. A column with `startsHidden` waits until someone asks for it.

**Exporting.** Give `ListToolbar` a `file` and it gets an "Xuất file" button. The Excel file has every
page of the list (up to 10,000 rows), with the filters, order and columns on screen. What a cell
gets is the column's `value`: a number or a `Date` where it is one, so that people can sum and sort.

**Importing.** "Nhập từ Excel" on the products page adds new products (`features/products/sheet.ts`)
or fills in specs (`features/specs/sheet.ts`). Each makes its own file to fill in, and reads it back
into text. The API decides what the text means: it answers the same with `preview`, and the dialog
shows that before anything is saved.

**Selecting rows.** `useListSelection` (`src/lib/use-list-selection.ts`) holds what is selected
in a list, with Shift for a range and "Chọn tất cả" for every row that matches the filters, up
to 500. Ask first (`ConfirmManyDialog`) when a press changes rows of other pages at once.

**A quick look at a row.** Pass `peek` to `ListResults` and render a panel beside the list, as
`routes/_app/orders/-components/peek.tsx` does. Space opens it for the row under the mouse or with
the focus, and an eye button shows in the row.

**Data loading.** The router coordinates and TanStack Query caches, following
[the router's TanStack Query guide](https://tanstack.com/router/latest/docs/integrations/query)
and [Reliable Query Prefetching with TanStack Router](https://tkdodo.eu/blog/reliable-query-prefetching-with-tanstack-router):

- Each route builds the query options it needs in its `context` function from
  `params` and `loaderDeps`; child routes inherit them.
- Loaders call `loadQuery(queryClient, options)` (`src/lib/route-loading.ts`, which
  says why): cached data returns at once however old it is, and the component
  refreshes it in the background; data that is missing, or that a write
  invalidated, is fetched before the route renders.
- Components read the same options with `Route.useRouteContext()` and
  `useSuspenseQuery`, so they can't ask for different data than was prefetched.
- `defaultPreload: 'intent'` loads a route's code and data on hover or focus.

**After a write.** Pages pass `resource.mutations.create()`, `.update(id)` or
`.remove(id)` to `useMutation`. Each one keeps the cache correct in its own
`onSuccess`, as `src/lib/crud/resource.ts` explains: the saved item is cached, and
every other query is invalidated, so nothing opens with outdated values. After a
delete, `DeleteButton` leaves the page and then removes the record from the cache,
so Back shows the not-found panel.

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
retry, so a route's error panel shows at once. When a fetch fails but the page
still shows cached data, a toast says it may be out of date, as described in
[React Query Error Handling](https://tkdodo.eu/blog/react-query-error-handling).
Both are set up in `src/router.tsx`.

**Forms.** Forms use [React Hook Form](https://react-hook-form.com) through
`useZodForm` (`src/lib/use-zod-form.ts`), which returns everything `useForm` does
plus `submit` for the `<form>`:

- It validates with a Zod schema, whose output goes to the API. Messages appear on
  submit and update as the user corrects a field; focus moves to the first one.
- `.max(100)` and `z.email()` need no message: `use-zod-form.ts` has one for all forms. Give any
  other check its own, such as `.min(1, m.enter_name())`, because Zod's are for developers.
- Server `fieldErrors` show next to their fields the same way.
- Fields the user hasn't edited follow the record, also when a background refresh
  changes it. `onSubmit(values, changes)` gets every field and only the edited
  ones. Creates send `values`; updates send `changes`, so saving a form that was
  open for a while doesn't undo what someone else saved to another field. `changes` works per top-level field: editing one line of an
  array sends the whole array.
- A record's page has the record's id as its `key`: another record is another form, so nothing
  typed for one stays for the next.

Spread `register('name')` onto `TextField` and `TextareaField`. Selects, checkboxes,
dates and numbers take the form's `control` and a `name`: `FormSelectField`, `FormChoiceField`,
`FormCheckboxField`, `FormDateField` and `FormNumberField` (`kind="money"` for amounts).
Never use a browser's own date or number input. A date's schema is `dateText()`
(`lib/date-text.ts`), which refuses a date that's only partly typed. Wrap components with their own value and change props, like
`RecordField`, in `Controller`
(`routes/_app/users_/-components/user-form.tsx` shows how). Rows that can be added
and removed use `useFieldArray` with the form's `control`.

A `RecordPicker` (one of a short list) and a `SearchPicker` (searched on the server) can
offer to create what wasn't found: pass `create`, such as `createCategory` from
`features/categories/category-dialog.tsx`. It opens the record's dialog with the text
filled in, and the saved record is chosen right away.

`UnsavedChangesGuard` asks before leaving an edited form, both for in-app
navigation and for closing the tab.

**Components.** Buttons, fields, selects, pickers, dialogs, toasts and pagination
are [ui-sdk](https://ui-sdk.dev) parts, wrapped once in `src/components`: use the
wrapper, and add to it before using a part directly. Every control needs a name, for
screen readers and for AI agents, and `needsPerson` or `danger` on a `FormDialog`
keeps an agent from submitting it alone (`src/test/agent.test.tsx`).

**Theme.** Colors and corners are set in one block, at the top of `src/styles.css`:

- For another brand color, change `--ui-primary`. Links, focus rings, selections and
  the chart are mixed from it. White text on it needs a contrast of 4.5:1; for a
  light brand color, change `--ui-primary-foreground` too.
- For rounder or squarer corners, change `--ui-radius`.
- Every color has its light and dark value side by side, in `light-dark()`.

Components name what a color is for, such as `bg-surface`, `text-muted-foreground`,
`text-link` or `text-danger`, never a palette color (`bg-gray-100`) or a `dark:`
variant: `src/styles.test.ts` fails on those.

**Spacing.** Every page uses the same few steps, so that things on one line, and pages one after
the other, match. The ones below are variables at the top of `src/styles.css`, each with a name to
use in classes. Change a step there, and it changes everywhere.

| Variable              | In classes                  | For                                                     |
| --------------------- | --------------------------- | ------------------------------------------------------- |
| `--control-height`    | `h-control`, `size-control` | everything with a border: buttons, inputs, chips (32px) |
| `--control-height-sm` | `h-control-sm`              | `sm` buttons, which are always `ghost` (28px)           |
| `--touch-height`      | `h-touch`, `size-touch`     | all controls on a touchscreen (44px)                    |
| `--page-gap`          | `space-y-page`, `gap-page`  | between the parts of a page, and between cards (24px)   |
| `--card-inset`        | `px-card`, `p-card`         | the edge of a card, and of a table's outer cells (20px) |
| `--label-height`      | `mt-label`                  | a button beside a field with a label (26px)             |
| `--page-width`        | none: every page has it     | the most a list or the overview grows to (1600px)       |
| `--record-width`      | `max-w-record`              | a page about one record (1200px)                        |
| `--short-width`       | `max-w-short`               | the short tables and forms of the settings (1000px)     |
| `--aside-width`       | `grid-cols-aside`           | the column beside a record (320px)                      |

- `h-control` is the touch height on a touchscreen by itself, so it needs no `pointer-coarse:`.
- Pages stop growing at a width and are centered beyond it. One that needs less than a list does
  sets its `max-w-*` on the whole page, heading included.
- Beside a record goes what is about it (customer, status, history). What people work on, such as
  the products and payment of an order, goes in the main column.
- Inside a card, `gap-4` between fields, `gap-2` between checkboxes and between buttons.
- A `ghost` button at the edge of a page or card gets `flush-l` or `flush-r`, so that its text, not
  its invisible box, lines up.

**Session.** `src/router.tsx` reacts to the signed-in user changing, whichever
way it happens (signing in or out, a 401, another tab): it clears the query and
router caches and re-runs the route guards. Sign out by navigating to `/logout`,
not by calling `auth.logout()`, so a form with unsaved changes can ask first.

**App shell.** `src/routes/_app.tsx` puts `Sidebar` beside every page: the menu, the search box and
the account. People can collapse it to icons, which the browser remembers. A phone has a header
with a drawer instead, which lists every page. Only one of the two is rendered, because the search
box also listens for its shortcut.

## Language

Everything that people read is in Vietnamese and in English. Comments and logs are in English only. Dates, numbers
and amounts always go through `src/lib/format.ts` and `src/lib/money.ts`, never through a format of
their own: they follow the shop, whatever language they're read in.

**Staff** choose their own language in the menu of their account (`users.language`), and get the
shop's until they do.

- The panel's texts are in `messages`, one file for each language, as on the website.
  [Paraglide](https://paraglidejs.com) turns them into the functions in `src/paraglide`, which isn't
  committed. Get them from `src/lib/text.ts`, which finds the language first: `m.saved_name({ name })`.
- A message that only one part of the panel shows starts with its name, such as `orders_`. Before
  adding one, search `messages/vi.json` for the words.
- `pnpm build` runs `inlang check`, which fails if a language lacks a message, one of its values or a
  plural. A test finds texts that aren't in a message, and messages that nothing shows.
- Write whole sentences. One made of parts can't be translated, because the order of the words differs.
- Two texts can be the same in Vietnamese and not in English. Those are two messages:
  `transfers_cancelled` and `cancel` are both "Hủy".
- A number goes in as `counted(n)` of `src/lib/format.ts`, which picks "order" or "orders" and writes
  1.200 as the shop does. For a plural, copy the form of `exported_rows` in `messages/en.json`.
- A noun that other sentences take in is a message that starts with `noun_`. Pass it on as it is,
  `noun={m.noun_order}`, and the sentence says how many: `noun({ count: total })`.
- Changing the language loads the page again, so a text can be a constant of a module.
- What a new shop starts with, such as its roles and colors, is renamed when the shop's language
  changes, unless staff changed it (`api/internal/regional/start.go`).

**Customers** read the language that the shop chose (`regional_setting.language`), and can switch to
another one on the website:

- The website's texts are in `storefront/messages`, one file for each language. Pages read them as
  `m.cart_title()`. The build fails if one of the files lacks a text: see Languages in
  `storefront/README.md`.
- The emails, the payment pages and the answers to the website are the API's. The website sends the
  language of the page as `Accept-Language`, and the order remembers it (`orders.language`) for its
  emails and payment links. Staff can change it there, and choose it for an order that they enter.
- The packing slip goes into the parcel, so it's in the shop's language and not in that of whoever
  prints it: `packing-slips.tsx` asks for each message in that one. Packers and couriers read it too.
- **What staff typed** is translated by them, under "Bản dịch" (`features/translations`). A product
  has its own title and description in each language. The names of categories, collections, options,
  specs and ways to deliver go by their words: "Đen" is translated once for all products, and a new
  name after a rename has to be translated again. Something new that customers read needs a kind in
  `api/internal/catalog/translation.go`, and `internal/translation` puts it on the page or in the email.

**The API** has its texts in `api/internal/text/messages`, in the same format, and says them itself:
emails and Excel files are made there, and the panel and the website show its errors as they are.

- To add one, write it in `vi.json` and in `en.json`, and run `make generate` in `api`. That makes a
  function of it in package `msg`, with its values in alphabetical order:
  `rest.Invalid("options", msg.OptionValueTwice(option.Name))`. The compiler finds a wrong name or a
  missing value. Templates write `{{.Say "email_total"}}`.
- An error reaches the screen as it is: write it for whoever reads it and say what to do next.
- Its name is the error's `code`, such as `sku_taken`, for a program that has to know which error it
  is. Don't translate it again in the panel or on the website. A renamed message is another code.
- `pnpm build` in the root runs `inlang check` for these files too. Go's tests find a text that isn't
  in a message, and messages that nothing says.
- The panel's schemas repeat the limits that the API checks, such as the length of a name, so that a
  form answers at once. The API has the last word: change both.

For another language, such as `fr`:

1. Add it to `locales` in the three `project.inlang/settings.json`: here, in `storefront` and in `api`.
2. Translate `en.json` to `fr.json` in `messages`, `storefront/messages` and
   `api/internal/text/messages`, and run `make generate` in `api`.
3. Give it words for the website's addresses in `storefront/src/lib/addresses.ts`.

Nothing else lists the languages: their names come from the browser and from Go, and what the API
takes comes from its files. The compiler, `inlang check` and the tests find what is missing, except for
one text: `send_exchange`, a function in the database, writes "Exchange discount" on an order, and takes
the Vietnamese for a language that it doesn't know. That needs a migration.

The website can go first. Customers can read it then, but products and what the API says stay in the
shop's language until the other two have it.

## Tests

Vitest runs the `*.test.ts(x)` files in jsdom. Unit tests sit next to the code
they cover. The tests in `src/test/` start the real router with a stubbed `fetch`
(`src/test/app.tsx`), for behaviour that spans routes, session, cache and forms.
Inside `src/routes/`, keep tests in a `-components/` folder: any other file there becomes a
route. The CI
workflow (`.github/workflows/ci.yml`; `api.yml` is for the backend) runs lint, the format check, the tests, the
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
