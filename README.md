# Bodego

**Everything a shop in Vietnam needs to sell online: a website for its customers, a panel for its
staff, and the Go API behind both.**

[![CI](https://github.com/vanthao03596/bodego/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/vanthao03596/bodego/actions/workflows/ci.yml)
[![API](https://github.com/vanthao03596/bodego/actions/workflows/api.yml/badge.svg?branch=main)](https://github.com/vanthao03596/bodego/actions/workflows/api.yml)
[![Storefront](https://github.com/vanthao03596/bodego/actions/workflows/storefront.yml/badge.svg?branch=main)](https://github.com/vanthao03596/bodego/actions/workflows/storefront.yml)

[Quick start](#quick-start) · [Features](#features) · [How it's built](#how-its-built) ·
[Deploy](#deploy) · [Contributing](CONTRIBUTING.md)

![The panel's overview page: what is waiting to be done, sales and gross profit of the last 30 days](.github/images/dashboard.webp)

| An order in the panel                                                                         | A product on the website                                                                          |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| ![An order with its parcel, payment, customer, profit and history](.github/images/order.webp) | ![A product with its colors, sizes, delivery date and return period](.github/images/website.webp) |

A bodega is the small shop on the corner, and this one runs on Go. The panel, the website and its
emails are in Vietnamese or English, and the code and its documentation in English.

> [!NOTE]
> This is still being developed and hasn't run a live shop yet. See [what's missing](#not-there-yet).

## Quick start

You need Node 24, pnpm, Go 1.27, make, and Docker running.

```sh
git clone https://github.com/vanthao03596/bodego.git
cd bodego/api
make demo       # once: a database with example products, customers and orders
make run        # the API, on http://localhost:8080
```

In a second terminal, from the root of the repository, start the panel:

```sh
pnpm install
pnpm dev        # http://localhost:3000
```

Sign in as `dev@example.com` with the password `password`. In a third terminal, start the website:

```sh
cd storefront
pnpm install
pnpm dev        # http://localhost:3001
```

Now order something on the website, and it shows up in the panel. The email that the customer would
get is at <http://localhost:8025>, and the API's documentation at <http://localhost:8080/docs>.

## Features

**For customers**

- Search, filters by size, color and specs, and up to three products compared side by side
- Checkout on one page, without an account, with discount codes
- Cash on delivery, bank transfer, or cards and digital wallets through Stripe
- A page to follow the order, and to ask for a return or an exchange
- Emails when the order is placed, on its way, or its return is approved or declined

**For staff**

- **Orders**: enter and change them, ship in parts, print packing slips, take payments, refund,
  return and exchange
- **Products**: variants, color swatches, a library of images, collections that fill themselves, specs per category,
  scheduled publishing, import from Excel
- **Prices**: discount codes and automatic discounts, buy X get Y, free shipping, price lists per
  sales channel or customer group
- **Stock**: several locations, counts, transfers, suppliers and purchase orders, average cost
- **Reports**: sales and gross profit, payments, tax, stock, returns, customers; all of them can be
  saved as Excel files
- **People**: roles with their own permissions, hidden contact details and costs, and a log of who
  changed what

**Made for Vietnam**

- The 34 provinces and their wards of today, amounts in đồng, family name first
- Bank transfers with a VietQR code that has the amount and the order in it, which confirm themselves
  once the shop connects [ApiPay](https://apipay.vn)
- Waybills of [GHN](https://ghn.vn) and [GHTK](https://ghtk.vn) right from the order page, with labels to print and
  a delivery status that follows by itself
- Search that finds "áo khoác" when someone types "ao khoac"

A shop in another country can choose it in the settings: prices, the time zone and dates follow, and
so do the parts of an address, phone numbers and the order of names. Delivery is priced by state, or
by city where addresses have no states. Tax has the name and the rate it has there, with other rates
for some categories, and is in the prices, on top of them, or not charged. The website is in
the language that the shop chooses, customers can switch to another one and get their emails in it,
and each staff member chooses the panel's. Staff translate their products, categories and options in the
panel. See [what's missing](#not-there-yet) for that.

## How it's built

```mermaid
flowchart LR
  customers([Customers]) --> storefront["Website<br/>storefront/"]
  staff([Staff]) --> panel["Panel<br/>src/"]
  storefront -- "/v1/store" --> api["API<br/>api/"]
  panel -- "/v1" --> api
  api --> db[(Postgres)]
```

| Folder                      | What it is                      | Made with                                                             |
| --------------------------- | ------------------------------- | --------------------------------------------------------------------- |
| [`src/`](CONTRIBUTING.md)   | The panel for staff             | React 19, TanStack Router and Query, React Hook Form, Zod, Tailwind 4 |
| [`storefront/`](storefront) | The website for customers       | TanStack Start, rendered on the server, Tailwind 4                    |
| [`api/`](api)               | The API, and all the shop rules | Go, Huma (REST and OpenAPI), Postgres 19, River for background jobs   |

- **Postgres holds everything**: images, background jobs and sessions too. There is no Redis, queue or
  file storage to run, and one backup has it all. A shop with many images can keep them in a folder or
  in S3 instead.
- **Money and stock move in one place**: SQL functions that do all of it or nothing. A request that is
  sent twice counts once.
- **Sign-in is any OpenID Connect provider**, such as Google, Microsoft Entra or Keycloak. No passwords
  are stored here.

### Is it for you?

This is one shop's own software: one country and one currency, and changes are made in the code. If you need
plugins, several countries or a large community, look at [Medusa](https://github.com/medusajs/medusa),
[Saleor](https://github.com/saleor/saleor) or [Vendure](https://github.com/vendurehq/vendure).

## Deploy

[`deploy/`](deploy/README.md) puts all of it on one Linux server with Docker, 2 GB of memory and two names:
https, the database, nightly backups and limits for visitors included.

```sh
cd deploy
cp .env.example .env   # fill it in
docker compose up -d --wait
```

There are two Docker images, one with the API and the panel and one with the website. Each merge into `main`
publishes them as `ghcr.io/vanthao03596/bodego-api` and `bodego-web`. To run them another way, see
[Deploy](api/README.md#deploy) in the API's README.

[Before it opens](storefront/README.md#before-it-opens) in the website's has what to fill in before customers
come. To take cards, set `PAYMENT_GATEWAY` to `stripe`. Never use `fake`, which only pretends, in a live shop.

## Not there yet

- Vietnamese ways to pay online such as MoMo and VNPay
  (Stripe doesn't open accounts for companies in Vietnam)
- Delivery companies besides GHN and GHTK: staff enter the tracking numbers
- Electronic invoices
- Shops outside Vietnam: there is one tax rate for each category, wherever the customer is, which
  isn't enough for sales tax across the US. The words are in Vietnamese and English only
- Size charts and reviews on the website

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) explains how the panel's code is organized, how to add a section, and
the checks that every pull request has to pass. The [API](api/README.md) and the
[website](storefront/README.md) have their own.

## License

[MIT](LICENSE). The agent skills in `.agents/skills` come from other projects and belong to their
authors. How addresses are written (`api/internal/address/countries.json`) was made from
[Google's address data](https://github.com/google/libaddressinput), which is under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and changed since.
