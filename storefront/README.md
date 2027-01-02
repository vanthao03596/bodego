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

The website is a sales channel in the admin panel. Every shop starts with it: staff can rename it, but
not delete it. A product shows up when it is active and published on that channel, at that
channel's prices. Categories become the menu. Staff put the home page together from blocks
under Trang bán hàng. The table of specs on a product's page follows the template of its category, and
staff choose under Thông số which of them customers can filter by. Delivery and its prices come from
the shipping zones.

## How it works

- The browser only talks to this app. Server functions (`src/shop/*.functions.ts`) call the Go API's
  public routes under `/v1/store`, so the API can stay on a private network. Everything it returns is
  checked with the schemas in `src/lib/shop.ts`.
- The routes have Vietnamese addresses. `src/lib/addresses.ts` shows them in the language of the page:
  `/san-pham?sap=gia-tang` is `/products?sort=price` in English. Links in the code always use the
  route's own address, and an address in the words of another language leads to the right one. What
  doesn't go through the router, such as the sitemap, uses `publicPath`.
- The menu, lists and product pages are the same for everybody who reads one language, so they share an answer of the API
  for up to 10 seconds (`src/server/shared.server.ts`). Searches, filters, carts and orders are always
  asked for again. What a list can be filtered by is a request of its own (`/v1/store/facets`), because it's
  the same whatever is chosen, so that too is shared.
- `/sitemap.xml` has the pages of the shop and every product. With more than 5,000 products it's a list of files
  with 5,000 each, `/sitemap.xml?file=2` (`src/lib/sitemap.ts`).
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
- There they can also review what has arrived (`components/order-reviews.tsx`): stars, and if they like a text,
  photos and whether it fits. The browser makes the photos smaller before it sends them (`src/lib/shrink.ts`).
  Once staff have published a review it's on the product's page, and its stars are on the cards and in
  what search engines read. A product without any shows nothing about reviews.
- The ways to pay are those that the shop turned on in the panel (`paymentMethods` of `/v1/store/shop`).
- Bank transfers use a VietQR code made here (`src/lib/vietqr.ts`), with `DH` and the order's number
  as the note. A shop whose prices aren't in đồng has its own instructions instead. The page
  changes when ApiPay reports the money to the API, or when staff record the payment.
- For cards and wallets the customer goes to the payment provider's page, right after ordering or later
  from the page of the order (`-components/pay-online.tsx`), and comes back to that.
- An option is shown the way staff chose in the admin panel: buttons, a list, colors or photos. A color that isn't
  in the panel's list of colors and a value without a photo show their name instead.
- A card in a list shows the colors of the product's first option that is a color, or else the small photos of
  the first that is shown as photos. A color has the photo of its first variant with one. A color changes the photo and asks for the size at the foot of it, one option
  after the other, and the last answer goes into the cart (`components/quick-add.tsx`). The plus asks the same
  where there are no colors, and adds a product that comes in one variant only. The sizes and their stock are
  asked for with the first tap. A list that is filtered by a color opens its cards on it, and
  `/san-pham/ao-thun?mau=Đen` opens the product's page on one.
- Under a mouse, the photo of a card makes way for the second one that staff chose for the variants of that
  color. Without colors it's the product's second photo, unless that is of some variants only. It's loaded
  when the mouse first gets there, so phones never do.
- A product's page shows the photos of the chosen color, in the order that staff chose, and then the ones that
  belong to no variant, such as a size chart (`photosOf` in `src/lib/variants.ts`). For a color without photos
  it shows them all, and says so.
- Customers can compare up to three products at `/so-sanh?sp=ao-thun~ao-polo`. What they chose is kept in
  their browser (`src/lib/use-compared.ts`), and the address has it too, so it can be shared.
- What only one page uses is in that route's `-components` folder.

## Languages

Customers can read the website in every language of `project.inlang/settings.json`: Vietnamese and
English for now. [Paraglide](https://paraglidejs.com) turns `messages/*.json` into the functions in
`src/paraglide`, which isn't committed: `pnpm dev`, `pnpm build` and `pnpm test` write it.

- The address says which language a page is in. The one that the shop chose in the panel has nothing
  in front, and the others have their code: `/san-pham` and `/en/products`. When the shop chooses
  English, those become `/vi/san-pham` and `/products`, and the old addresses lead there. Nobody is
  sent to another language by themselves: customers choose it in the header, the menu or the footer.
- Show a text with `m.cart_title()`, or `m.products({ count })`. Call it where the text is shown: a
  constant beside the imports would keep the language that the server started with.
- For bold words or a link inside of a sentence, the message has `{#strong}…{/strong}`, and
  `ParaglideMessage` gets what that is.
- Write whole sentences. For a plural, copy the form of `products` in `messages/en.json`.
- `pnpm build` ends with `inlang check`. It fails if a language lacks a message, one of its values or
  a plural. A test finds messages that nothing shows, and texts that aren't in a message.
- `src/server.ts` finds the language of each request, for `getLocale()` and every message.
  `src/lib/language.ts` does it in the browser and says why Paraglide's own `url` strategy isn't used.
- The Go API answers in the same language: the server sends it `Accept-Language`. The emails about an
  order are in the one that it was placed in. They link to `/don-hang/` and `/tra-cuu-don`, so those
  are in `api/internal/text/messages` too.

For another language, add its code to `project.inlang/settings.json`, translate `messages/en.json`,
and give it words in `src/lib/addresses.ts`. Then teach it to the API and the panel, as Language in
the root's `CONTRIBUTING.md` says: until then, nobody can translate products into it.

What staff typed, such as the names of products, is translated in the panel, under "Bản dịch", and
the API sends it in the language of the page. Where a translation is missing, customers read the
original. Options, specs and filters have two names: `name` is the shop's, is the same in every
language and goes into addresses and requests, and `label` is the one to show.

## Home page

It's a list of blocks (`website_block` in the database): banners, a collection, categories, products,
an image with texts, texts alone, articles, videos, questions, reviews, a countdown and what the shop promises. `GET /v1/store/home` has all of them with
their products in one answer, and `components/home.tsx` draws each. A block with nothing to show, such
as a collection without products on sale, is left out, and so is a kind that only a newer website has.

Staff see the real page while they edit it: the panel shows `/xem-truoc` in a frame and sends it the
whole page at every change (`postMessage`), before anything is saved. `../src/features/website/preview.ts`
has what the two tell each other. The page only listens to the panel, whose address comes from the API
(`BASE_URL`), and only the panel can put it in a frame. All other pages can't be in a frame at all.

What customers see is in the tables, and only publishing writes there. The draft (one for the whole shop)
and the last 100 pages that customers saw are kept as JSON, the way the API answers them, and only the
panel reads those: see `api/internal/design/versions.go`. They can be older than the code, so a new field
of a block needs a value for them in `renew` there.

To add a kind of block:

1. Allow its name and add its columns in a migration, then teach it to `api/internal/design/blocks.go`,
   and to `api/internal/storefront/home.go` if it needs more than what staff chose. If it leads
   somewhere or shows an image, add it to `links` and `images` in `versions.go`.
2. Add it to `blockTypes` in `preview.ts`. The compiler then shows what is missing in the panel: its
   name, its picture, its settings and its line in the list.
   One that is a list of its own, such as questions, keeps them in `website_item`: see `website-items.tsx`.
3. Add it to `blockSchema` in `src/lib/shop.ts`, draw it in `components/home.tsx`, and say in
   `src/lib/home.ts` when it's empty.
4. If staff write texts in it, translate them: `words` in `api/internal/catalog/translation.go` and
   `translateBlocks` in `api/internal/storefront/translate.go`.

If it shows images, the media library has to know as well: see `api/README.md`.

An article is HTML that the API has cleaned. `lib/article.ts` adds the size and the copies of its images, and makes links
to this website (`SHOP_URL`) lead to the page in the language of the reader. Its look is `prose-article` in
`src/styles.css`. It's written in the panel's rich text field, the same as descriptions of products.

Of a video, the API only keeps its address. `../src/features/website/video.ts` finds out what plays it, for the
panel and the website: another site is one more function there. That site gets no word of the customer
before they press play, except for YouTube, which has the picture if staff chose none.

A countdown starts with the seconds that the API answered, so that the server and the browser draw the
same, and then goes by the clock of the customer's device. Once it's over it's gone from the page, and the
API leaves it out from then on.

### Pages of the shop's own

Staff put pages such as about us together from the same blocks: `/trang/$handle`. Their name, address and
description are in `website_page`, their blocks in `website_block` with its `page_id`, and each has a
draft and older versions like the home page. A new page, or one that staff have hidden, isn't found.
An address that a page had before leads to it, until another page that customers can open gets it. The
handle is the same in every language. Links to a page and buttons that lead there come and go with it.

`/chinh-sach/$page` writes the policies out of the shop's settings. A page of the shop's own can take
the place of one (`policy` in `website_page`): the footer, the product pages and the checkout then link
to that page (`policy-link.tsx`), and the policy's address leads there.

A new page can start with a template: `../src/features/website/templates.ts` in the panel writes its
texts from the shop's settings, in the shop's language. What staff have to add is in [square brackets],
and the editor counts it until the page is published for the first time.

## Theme

Staff choose the logo, two colors and the fonts under Trang bán hàng in the admin panel,
and customers see it within 10 seconds of publishing. Until they do, the website looks the way the block at the
top of `src/styles.css` says, which also has the corners and the height of the controls.

- `../src/features/website/look.ts` makes all other colors out of those two, so that texts stay easy to
  read on them, and has the pairs of fonts. The panel uses it too. `src/lib/look.ts` puts the
  result into the page, over the tokens in `src/styles.css`. A new token with a color has to be added
  to both.
- To add a pair of fonts, add it to `look.ts`, import its weights in `src/styles.css` and in the
  panel's `website.tsx`, and allow its name in a migration. It needs Vietnamese letters. Browsers only
  load the fonts that a page uses.
- With several banners, customers swipe or click through them (`components/banners.tsx`). They don't
  move by themselves.
- The shop's name in place of a logo is `SHOP_NAME`.

What stays the same with every choice:

- A light ground (`--ui-background`, linen at first), a darker tile behind photos, and one brand color,
  indigo at first. The brand color is for the bar at the top, buttons, what is chosen, the newest
  products and the footer. As a text or a line on the ground it is `--primary-text`, which is darker
  where the brand color is too light to read.
- A part of the page in the brand's color gets `on-brand`. What is inside keeps its usual classes:
  `on-brand` turns their colors around.
- Titles of pages and of their big parts are `h1` or have the class `heading`, which is in the first
  font of the pair. Everything else is in the second.
- Photos are 4:5, so upload them like that. The home page's categories show the upper part of one.
- Every image goes through `imageOf` in `src/lib/images.ts`, also one that isn't a `Photo`. It offers the browser the
  copies that the API makes, and says how wide the image is on the screen (`card`, `half`, `large`), so that a phone
  takes a file of about 30 KB for a card instead of 300. An image in a new place takes the name that fits its width best.
- `src/assets/fabric.webp` is behind the newest products. `--band-image: none` takes it away.
- A product or a category without a photo shows a small sign of one on the tile.

## Touch and motion

Most customers are on a phone, some on a slow connection. What moves is in `src/styles.css`, except for
the drawers, which ui-sdk moves itself.

- What is tapped gets `pressable`: it gives way under the finger. Something small needs a smaller
  `--pressed` to show it. Photos that are links do the same with `group-active`.
- Nothing may move away from a finger. What appears after a tap goes where there is room already: the
  reminder to choose a size is beside the word "Size", a refusal is next to the button, and an error of
  one line fits between two fields that are in `fields`.
- While the next page is on its way, a line moves along the bottom of the header
  (`components/progress.tsx`). After 0.3 s its skeleton takes over (`components/next-page.tsx`), and the
  page before waits underneath for who goes back.
- A skeleton is the page itself with its values missing, never a drawing of it. The home page and the
  lists are the same components without their data, and the page of a product shares its frame
  (`-components/frame.tsx`). What is known shows at once: headings, categories, what the shop promises,
  and of a product all that its card said, which the link passes on as `state`. Only what is on its way
  is a `Bar`, in the line where the text comes. What isn't known is never made up, such as a count of 0.
- After a change to one of those pages, hold back its data in the browser and compare: nothing but bars
  may differ from the page that arrives. A new page gets a skeleton in `components/page-skeleton.tsx`,
  unless it hardly has to wait.
- Filters, sorting and more products keep the old products on the screen, a bit paler.
- Lists and menus grow out of what opened them, in 150 ms, and folds open in 200 ms. Fields to type in
  open their list at once.
- For people who asked their device for less motion, things fade or change at once. Scroll with
  `gently()` from `src/lib/motion.ts`.
- On a wide screen the header shows the categories that fit, and "Thêm" opens the menu with all of them.

## Before it opens

- Fill in `.env`: the address of the site (search engines are kept out without it), who runs the
  shop. In `deploy/`, also set `SEARCH_ENGINES`.
- Put the home page together and choose the logo, colors and fonts under Trang bán hàng in the admin
  panel.
- Choose under Thanh toán in the admin panel how customers can pay, and enter the bank account.
- Set under Đổi trả in the admin panel how many days customers have to return something, and whether
  they can ask for it on the page of their order.
- Choose under Thuế in the admin panel what the tax is called, its rates, and whether prices include
  it. The pages say so, or nothing if there's no tax.
- Give the API a mail server, so that customers hear about their order: see Deploy in `api/README.md`.
- Read and complete the shop's terms: the messages that start with `policy_`, in every language, or
  pages of the shop's own that take their place.
- Put a proxy in front that limits how many requests one visitor can make and says who they are in
  `X-Forwarded-For`, as [`deploy/`](../deploy/README.md) does. Without that header, ten wrong tries to
  look up an order lock it for everyone for 15 minutes.
