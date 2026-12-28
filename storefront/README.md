# Storefront

The website where customers look at products and order, without an account. It is a
[TanStack Start](https://tanstack.com/start) app with its own packages, beside the admin panel.

## Start

With the API running (see the README at the root of the repository):

```bash
cd storefront
pnpm install
cp .env.example .env # the shop's name, phone number and so on; all optional
pnpm dev             # http://localhost:3001
```

`pnpm build && pnpm start` runs it as in production. There, set the same variables in the
environment; `Dockerfile` builds an image from the root of the repository.

## What is on sale

The website is a sales channel in the admin panel, called "Website" unless `SHOP_WEB_CHANNEL` of the
API says otherwise. A product shows up when it is active and published on that channel, at that
channel's prices. Categories become the menu, and `SHOP_HERO` picks the collection at the top of the
home page. The table of specs on a product's page follows the template of its category, and
staff choose under Thông số which of them customers can filter by. Delivery and its prices come from
the shipping zones.

## How it works

- The browser only talks to this app. Server functions (`src/shop/*.functions.ts`) call the Go API's
  public routes under `/v1/store`, so the API can stay on a private network. Everything it returns is
  checked with the schemas in `src/lib/shop.ts`.
- Every text is in `src/messages`, in Vietnamese and in English. The shop chooses one of the two in the
  panel; `src/start.ts` asks the API which one before each request, and the browser finds it in the
  page's `lang`. Read a text where it is shown (`m.cart.title`), not in a constant beside the imports,
  which would keep the language that the server started with.
- The routes have Vietnamese addresses. `src/lib/addresses.ts` shows them in the shop's language:
  `/san-pham?sap=gia-tang` is `/products?sort=price` in English. Links in the code always use the
  route's own address, and an address in the other language leads to the right one. What doesn't go
  through the router, such as the sitemap, uses `publicPath`. The API's emails link to
  `/don-hang/` and `/tra-cuu-don`, so those are in `api/internal/text/en.json` too.
- The menu, lists and product pages are the same for everybody, so visitors share an answer of the API
  for up to 10 seconds (`src/server/shared.server.ts`). Searches, filters, carts and orders are always
  asked for again.
- The cart lives in the API's database. The browser has its ID in a cookie that scripts can't read,
  and `components/cart-provider.tsx` holds what is in it. Prices, discounts, shipping and stock are
  always worked out by the API; the order is refused if the total on the screen is out of date.
- `/don-hang/{cart ID}` shows an order to whoever has the address, which can't be guessed.
  `/tra-cuu-don` needs the order's number and the phone number, and leaves out the name and the street.
- The checkout has the parts of an address that the shop's country has, in the order people there write
  them (`src/lib/address.ts`). In Vietnam customers choose the province and the ward from a list. The
  API checks the phone number and the postal code when a field is left, and says so in the cart's
  `problems`.
- The checkout asks for an email address, which nobody has to fill in, once the API has a mail server
  (`SMTP_HOST`). The API then sends the emails about the order; their links and photos point here.
- On both pages customers can ask to return or exchange what they got, as long as the shop's days for
  it last (`components/order-returns.tsx`). Nothing happens until staff approve it, and the answer
  shows up in the same place.
- The ways to pay are those that the shop turned on in the panel (`paymentMethods` of `/v1/store/shop`).
- Bank transfers use a VietQR code made here (`src/lib/vietqr.ts`), with `DH` and the order's number
  as the note. A shop whose prices aren't in đồng has its own instructions instead. Nothing checks the
  bank account: the page changes when staff record the payment.
- For cards and wallets the customer goes to the payment provider's page, right after ordering or later
  from the page of the order (`-components/pay-online.tsx`), and comes back to that.
- Customers can compare up to three products at `/so-sanh?sp=ao-thun~ao-polo`. What they chose is kept in
  their browser (`src/lib/use-compared.ts`), and the address has it too, so it can be shared.
- What only one page uses is in that route's `-components` folder.

## Theme

The block at the top of `src/styles.css` has the colors, corners, font and height of the controls.
Change it there and nowhere else. The logo is the shop's name, in `components/header.tsx`.

## Before it opens

- Fill in `.env`: the address of the site (search engines are kept out without it), who runs the
  shop.
- Choose under Thanh toán in the admin panel how customers can pay, and enter the bank account.
- Set under Đổi trả in the admin panel how many days customers have to return something, and whether
  they can ask for it on the page of their order.
- Choose under Thuế in the admin panel what the tax is called, its rates, and whether prices include
  it. The pages say so, or nothing if there's no tax.
- Give the API a mail server, so that customers hear about their order: see Deploy in `api/README.md`.
- Read and complete the `policies` at the end of `src/messages/vi.tsx` or `en.tsx`.
- Put a proxy in front that limits how many requests one visitor can make.

Not there yet: size charts, reviews, smaller versions of photos.
