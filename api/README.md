# Shop API

The backend of the admin panel: `net/http` and [Huma](https://huma.rocks) for
routes and OpenAPI, Postgres for everything the shop knows, [River](https://riverqueue.com)
for background jobs, OpenID Connect for login, and OpenTelemetry for traces.

## Start

You need Go 1.27, Docker and make.

```bash
make demo   # once: fills the empty database with an example shop
make run    # http://localhost:8080
```

Both start Postgres and a local login provider, and update the database. Use the
panel through its own dev server (`pnpm dev` in the folder above, then
<http://localhost:3000>) and sign in as `dev@example.com` with the password
`password`. The API's documentation is at <http://localhost:8080/docs>.

Run `make` to list the other commands, such as `make test` and `make lint`.

## Layout

```text
cmd/api/             start-up, wiring and shutdown; end-to-end tests
cmd/migrate/         updates the database schema
cmd/demo/            fills an empty database with an example shop
db/migrations/       schema and SQL functions: edit these by adding files
internal/store/      the shop's rules that need the database: carts, placing orders,
                     payments, shipping, returns, refunds, stock
internal/pricing/    discounts, tax and shipping prices; no database
internal/order/      orders and draft orders over HTTP
internal/catalog/    products, variants and collections
internal/inventory/  stock and locations
internal/customer/   customers and groups
internal/discount/   discounts and codes
internal/shipping/   shipping zones and prices
internal/dashboard/  the numbers on the first page
internal/staff/      who may sign in, and their roles
internal/rest/       lists with search, sorting and pages; partial updates
internal/auth/       login, sessions, the current user and role checks
internal/httpapi/    errors, middleware, the built frontend and shutdown
internal/postgres/   connection pool, migrations and test databases
```

## Good to know

- **Amounts are whole numbers** of the currency's smallest unit. `SHOP_CURRENCY` is VND by default, which has no smaller one. Percentages are in hundredths of a percent.
- **Money and stock move in SQL functions** (`db/migrations/00003_shop_functions.sql`), each in one transaction. `internal/store` calls them, and nothing else should write those tables.
- **Actions that move money or stock take a `key`.** Sending the same one again changes nothing, so a client can safely retry.
- **Roles are checked for every route**, by method: viewers read, editors also write, and only admins reach `/v1/users`. `internal/store` itself doesn't check anything.
- **Payments and refunds are records.** No payment provider is connected, so staff write down what they received or gave back.
- **Handlers can return any error.** Unexpected ones are logged and the client gets a plain 500.
- **Jobs must be safe to repeat.** River retries failed jobs. Queue them with `InsertTx` in the same transaction as your data.
- **Every operation has 10 seconds** (`requestTimeout`). Move longer work to a job.
- **The frontend has to be on the same origin.** The dev server proxies `/v1` and `/auth`, and the Docker image contains the built panel. Writes from other origins are blocked.

Tests need Postgres (`make up`). Each test gets its own database.

## Deploy

One image holds the panel, the API and the migrations. Build it with `make image`.
For each release, run the migration first, then the API:

```bash
docker run --rm --env-file prod.env --entrypoint /app/migrate shop-admin
```

```bash
docker run --env-file prod.env -p 8080:8080 shop-admin
```

- Settings are listed in `.env.example`. Leave out the quotes in a Docker env file.
- Register `BASE_URL/auth/callback` at your login provider (Google, Microsoft Entra, Auth0, Keycloak...). Use an `https://` `BASE_URL`; it turns on secure cookies.
- `FIRST_ADMIN_EMAIL` becomes admin at the very first login. Add everyone else on the Staff page.
- Use `/healthz` for liveness and `/readyz` for readiness checks.
- Old and new versions overlap during a release, so keep migrations compatible with the previous version.
- Shutdown takes up to 27 seconds. Kubernetes allows 30 by default, but `docker stop` allows only 10, so use `docker stop -t 30`.

Not included: rate limiting, metrics and backups. Handle these in your gateway or platform, or add them when you need them.
