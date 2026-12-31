# The shop on one server

`compose.yaml` runs the website, the panel with the API, the database and a proxy that gets the certificates
for https, on any Linux server with Docker. Only the proxy can be reached from the internet. All of it uses
about 300 MB of memory, so a server with 2 GB is enough. Building the images there would need 4 GB, but
GitHub does that: each merge into `main` publishes `bodego-api` and `bodego-web`.

You need:

- a server with ports 80 and 443 open,
- two names, one for the website and one for the panel, such as `example.com` and `admin.example.com`, each
  with an A record that leads to the server. Leave out AAAA records: over IPv6, Docker hides who a visitor is,
  and all of them would share the limits in `proxy/rules.yaml`,
- an account to sign in with. For Google: in the [Cloud Console](https://console.cloud.google.com/auth/clients),
  create a client of the type "Web application" with the redirect URI `https://<PANEL_DOMAIN>/auth/callback`,
- for emails to customers, an account at a service with SMTP, such as Resend or Brevo. It can come later.

## Start

```bash
curl -fsSL https://get.docker.com | sh
git clone https://github.com/vanthao03596/bodego.git
cd bodego/deploy
cp .env.example .env
sed -i "s|^DB_PASSWORD=.*|DB_PASSWORD='$(openssl rand -hex 24)'|; s|^SECRETS_KEY=.*|SECRETS_KEY='$(openssl rand -base64 32)'|" .env
nano .env                       # the two names, the sign-in, who the first admin is
docker compose up -d --wait
```

It ends without an error once everything answers. To look around in an example shop first, fill the empty
database before entering anything:

```bash
docker compose run --rm --entrypoint /app/demo api
```

Then sign in at `https://<PANEL_DOMAIN>` as `FIRST_ADMIN_EMAIL`.

## Update

```bash
git pull
docker compose run --rm backup now
docker compose pull
docker compose up -d --wait
docker image prune -f
```

The website is away for a few seconds. To go back to the version before, put the commit it was built from in
`.env`, all 40 characters of it (`VERSION='4b0d455…'`), and run `docker compose up -d --wait`. The database
keeps its newer structure, which the version before understands.

## Backups

The database has everything, images too. `backups/` gets a copy of it every night at 2:00 in Vietnam and keeps
two weeks. They are on the same server, so fetch them to your own computer now and then:

```bash
scp -r <server>:bodego/deploy/backups <server>:bodego/deploy/.env .
```

`.env` belongs to it: without its `SECRETS_KEY`, the keys of ApiPay, GHN and GHTK have to be entered again.

To put a copy back, which undoes everything that happened since:

```bash
docker compose stop api web
docker compose run --rm backup restore bodego-2026-12-31-1900.dump
docker compose up -d --wait
```

## When something is wrong

| What happens                            | Where to look                                                                                                                                                                |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api` is unhealthy                      | `docker compose logs api --tail 20`: the last line names the wrong setting                                                                                                   |
| The browser warns about the certificate | `docker compose logs proxy`. The names have to lead here before the proxy starts, and port 80 has to be open. Then `docker compose restart proxy`                            |
| "No access" after signing in            | The first person has to be `FIRST_ADMIN_EMAIL`. Add everybody else in the panel, under Nhân viên                                                                             |
| `redirect_uri_mismatch` at Google       | The address in the client there has to be exactly `https://<PANEL_DOMAIN>/auth/callback`                                                                                     |
| No emails                               | The log of the order in the panel says whether they went out. Some hosting companies, such as DigitalOcean, block the ports 465 and 587: try 2587 at Resend or 2525 at Brevo |
| "Too Many Requests"                     | The limits are in `proxy/rules.yaml` and change as soon as the file is saved                                                                                                 |
| `backup` is unhealthy                   | There was no copy for a day: `docker compose logs backup`                                                                                                                    |

To start over with an empty shop: `docker compose down --volumes`. That deletes all orders, products and
images, but not `backups/`.

## Before customers come

- Empty the shop if it had the example data in it, and set `SEARCH_ENGINES='true'`.
- Go through [Before it opens](../storefront/README.md#before-it-opens).
- Have the backups copied to another place every day.
