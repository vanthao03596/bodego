# Storefront

The website where customers look at products and order, without an account. It is a
[TanStack Start](https://tanstack.com/start) app with its own packages, beside the admin panel.

## Start

With the API running (see the README at the root of the repository):

```bash
cd storefront
pnpm install
cp .env.example .env # the shop's name, bank account and so on; all optional
pnpm dev             # http://localhost:3001
```

`pnpm build && pnpm start` runs it as in production. There, set the same variables in the
environment; `Dockerfile` builds an image from the root of the repository.

## What is on sale

The website is a sales channel in the admin panel, called "Website" unless `SHOP_WEB_CHANNEL` of the
API says otherwise. A product shows up when it is active and published on that channel, at that
channel's prices. Categories become the menu, and `SHOP_HERO` picks the collection at the top of the
home page. Delivery and its prices come from the shipping zones.

## How it works

- The browser only talks to this app. Server functions (`src/shop/*.functions.ts`) call the Go API's
  public routes under `/v1/store`, so the API can stay on a private network. Everything it returns is
  checked with the schemas in `src/lib/shop.ts`.
- The cart lives in the API's database. The browser has its ID in a cookie that scripts can't read,
  and `components/cart-provider.tsx` holds what is in it. Prices, discounts, shipping and stock are
  always worked out by the API; the order is refused if the total on the screen is out of date.
- `/don-hang/{cart ID}` shows an order to whoever has the address, which can't be guessed.
  `/tra-cuu-don` needs the order's number and the phone number, and leaves out the name and the street.
- Bank transfers use a VietQR code made here (`src/lib/vietqr.ts`), with `DH` and the order's number
  as the note. Nothing checks the bank account: the page changes when staff record the payment.
- What only one page uses is in that route's `-components` folder.

## Theme

The block at the top of `src/styles.css` has the colors, corners, font and height of the controls.
Change it there and nowhere else. The logo is the shop's name, in `components/header.tsx`.

## Before it opens

- Fill in `.env`: the address of the site (search engines are kept out without it), who runs the
  shop, the bank account, days to return things.
- Enter prices with VAT included. The API works out how much of each order is VAT, and the pages say
  so. Set its rate with `SHOP_TAX_RATE_BPS` in `api/.env`: 10% unless you change it, and `0` for a shop
  that doesn't charge VAT, which also takes the mentions of it off the pages.
- Read and complete `src/content/policies.tsx`.
- Put a proxy in front that limits how many requests one visitor can make.

Not there yet: size charts, reviews, emails about the order, smaller versions of photos, online
payment.
