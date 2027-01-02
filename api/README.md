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

Both start Postgres, a local login provider and a local mailbox, and update the database. Use the
panel through its own dev server (`pnpm dev` in the folder above, then
<http://localhost:3000>) and sign in as `dev@example.com` with the password
`password`. The API's documentation is at <http://localhost:8080/docs>, and the
emails that customers would get are at <http://localhost:8025>.

Run `make` to list the other commands, such as `make test` and `make lint`.

## Layout

```text
cmd/api/              start-up, wiring and shutdown; end-to-end tests
cmd/migrate/          updates the database schema
cmd/demo/             fills an empty database with an example shop
db/migrations/        schema and SQL functions: edit these by adding files
internal/store/       the shop's rules that need the database: carts, placing orders,
                      payments, shipping, returns, refunds, stock
internal/pricing/     discounts, tax and shipping prices; no database
internal/order/       orders and draft orders over HTTP
internal/catalog/     products, collections, categories, specs, colors, sales channels, price lists
internal/richtext/    the rules for texts that staff format
internal/media/       the media library: images, folders, small copies, and their files in Postgres, a folder or S3
internal/payment/     payment links and gateways, and the orders that bank transfers are for
internal/stripe/      a payment gateway: Stripe
internal/apipay/      watches the bank account: ApiPay
internal/carrier/     the shop's accounts at delivery companies: waybills, wards, delivery status
internal/ghn/         a delivery company: Giao Hàng Nhanh (GHN)
internal/ghtk/        a delivery company: Giao Hàng Tiết Kiệm (GHTK)
internal/secret/      encrypts the keys that admins enter in the panel
internal/inventory/   stock, locations and transfers
internal/purchasing/  suppliers and purchase orders
internal/customer/    customers and groups
internal/review/      what customers say about products, for staff to approve and reply to
internal/email/       emails that tell customers about their order
internal/discount/    discounts and codes
internal/shipping/    shipping zones and prices
internal/design/      how the website looks: logo, colors, fonts, the blocks of the home page and the shop's own pages
internal/translation/ what staff typed, in the language that a customer reads
internal/regional/    the shop's country, currency, language, time zone and date format
internal/returns/     how long customers may return something, and whether they can ask on the website
internal/clock/       reads the time zone, for whatever counts days
internal/country/     the countries a shop can be in, and how amounts are written there
internal/address/     what an address has in each country, and how it's written on a parcel
internal/phone/       phone numbers of every country
internal/text/        what people read, in their own language or in the shop's: texts, reading them, package msg
internal/dashboard/   the numbers on the first page, and the reports
internal/staff/       who may sign in, and their roles
internal/listing/     each person's saved tabs and columns
internal/rest/        lists with search, sorting and pages; partial updates
internal/activity/    the log of who changed or exported what
internal/auth/        login, sessions, the current user and role checks
internal/httpapi/     errors, middleware, the built frontend and shutdown
internal/postgres/    connection pool, migrations and test databases
```

## Good to know

- **Amounts are whole numbers** of the currency's smallest unit. VND has no smaller one; $12.50 is 1250. The shop has one currency, chosen in the panel under Cài đặt until the first order or purchase order (`internal/regional/currency.go`). A new column with an amount has to be listed there, and a test says so if it isn't. Percentages are in hundredths of a percent.
- **Money and stock move in SQL functions** (`db/migrations/00003_shop_functions.sql`, some replaced by later migrations), each in one transaction. `internal/store` calls them, and nothing else should write those tables.
- **Orders keep the cost of their products** (`order_line.unit_cost`), copied by a trigger when a product is added. The view `order_profit` says what an order earns; use it for reports too. Sales on the dashboard are its `goods`: after discounts and returns, without shipping and tax.
- **Orders made in the panel keep who made them** (`orders.staff_id` and `staff_name`), for the sales by staff: `store.CheckoutDraft` fills them in, once. They are empty when the customer ordered, and stay when the account is deleted.
- **Staff can take money off an order that they enter**, off one line or all of it, with the permission `orders.discount`. It's in the draft (`discount_type`, `discount_value`, `discount_reason`, `discount_staff_id` of `cart` and `cart_line`; an amount for a line is for each unit), comes after every code and automatic discount, and never touches the delivery. On the order it's a row of `discount_application` with a `staff_id` and `staff_name`, which stay when the account is deleted, and the reason as its `title`. That is for staff: customers only get the sum of all discounts, so don't show them titles.
- **Whether prices include tax, its name and its rate are up to the shop** (`tax_setting`, one row). A category can have a rate of its own (`tax_category_rate`); `tax_rate()` says what a product has. An order keeps whether its prices had the tax in them (`orders.tax_included`), and each line its rate: `tax_total` is then the part of `total` that is tax, on delivery too, which has the rates of the products in proportion. For sales without tax, use the view `order_line_sales`, and `refund_line.amount` for what a customer gets back.
- **Times are moments, stored in UTC** (`timestamptz`). Which day one belongs to depends on the shop's time zone (`regional_setting`, one row, Vietnam by default), so read it with `clock.Zone` on every request instead of using the server's or the database's own day. The panel and the website show times in it too, wherever they are opened. A day without a time, such as `expected_on`, is a `date` and never shifts.
- **An address goes by its own country**, not by the shop's: which parts it has and needs, what they are called, the states to choose from, the postal code and the order of the names. All of that is in `internal/address/countries.json`, which the panel reads too and the website gets from `/v1/store/address-form`; other countries have a plain form. `address.Address.Tidy` writes an address the way it's stored: a state as it's printed on a parcel (`CA`), a phone number with its country code. Anything that takes an address has to call it.
- **What customers read is in the shop's language** (`regional_setting.language`), or in the `Accept-Language` that the website sends, the language of the page. A cart takes that over at every change, and its order keeps it (`orders.language`, NULL for the shop's) for what they get later: emails and the page behind a payment link. Staff can correct it. **What staff read is in their own** (`users.language`, the shop's until they choose). Every text has a name in `internal/text/messages`, and a function in package `msg` that `make generate` makes: `msg.OnlyLeft(3)` is a `text.Message`, which `In(language)` says. Errors carry the message and are put into words on their way out (`httpapi/errors.go`), with its name as `code`; for other words, such as those in an Excel file, `text.Of(ctx)` is the language of who asks. How to add one is in [CONTRIBUTING.md](../CONTRIBUTING.md#language).
- **What staff typed has translations for the website** (`product_translation`, `article_translation`, `word_translation`). A product has its own, and so has an article on the website; every other name goes by its words, so there is one translation of "Đen" for all products. `internal/translation` puts them into an answer or an email at the end, with one query for all names and one for the products, and leaves the original where one is missing. Options, specs and filters keep the shop's own `name` in every language, for addresses and requests, beside the `label` that customers read. A translation keeps the MD5 of its original, so that the panel can say which ones to look at again; customers go on reading it. That of an article waits while the article is away, such as during a scheduled version without it, until no version or draft has the article anymore. What staff see of an order stays in the shop's language, and so does the packing slip.
- **Shipping zones and reports go by `address_place`**, an SQL function: the state or, where addresses have none, the city, which in Vietnam is the province. `shipping_zone_region.city` has the same.
- **A purchase order moves no stock.** Placing it (`place_purchase_order`) makes one transfer from the supplier, and `receive_transfer` takes in what arrives, in as many parts as it takes. Units that are refused go into no stock, and only a supplier can send more than the transfer says.
- **Receiving from a purchase order changes what a product costs** (`inventory_item.unit_cost`): the average of what was in stock and what arrived, by quantity. What arrived counts without VAT, whether the unit costs were entered with it (`purchase_order.tax_included`) or not, unless the order has `tax_in_cost`, and with its share of the order's charges, by value. `transfer_receipt_line` keeps the cost before and after.
- **Running out** means that the stock lasts less than 14 days at the speed of the last 30, **idle** that nobody bought it for 60 days (`internal/inventory/health.go`).
- **What hasn't shipped can ship from another location** (`move_items`). Its lines move to the order's fulfillment order there, and so does the stock that is kept for them, with the reason `order_moved`, which isn't a sale. When the location lacks some of them, a stock transfer from the old one brings those (`stock_transfer.order_id`); until it arrives, the location has promised more than it has. So a line of an order can be in several fulfillment orders: what ships from where is in `fulfillment_order_line`. What customers collect themselves stays where it is.
- **A shipment can be cancelled while the parcel is still in the shop** (`cancel_fulfillment`). Its products go back to what the order waits to ship and stay reserved for it, with the reason `order_unfulfilled`. The `fulfillment` stays, with `delivery_status = 'cancelled'` and without lines, so that its name isn't given again: whatever asks whether an order has shipped has to leave those out. With a waybill, the carrier has to cancel that first, and refuses once it has the parcel. Customers get no email about it. An order whose only parcel was cancelled can be cancelled itself.
- **Each parcel of an order has its own money to collect** (`order_parcels`): the price of what is in it, and delivery with the first one. What was paid before is taken off the first ones, a waybill says what its courier really collects, and what that leaves open goes to the next parcel, so together they never ask for more than `order_balance` says. Packing slips, waybills, the email about a parcel and the customer's page of the order all go by it. An order can have a parcel that arrived and one that didn't, so `arrived_due` says what the customer should have paid by now. Payments aren't recorded for a parcel: the ones that arrived first count as paid first.
- **Actions that move money or stock take a `key`.** Sending the same one again changes nothing, so a client can safely retry.
- **An exchange is part of a return** (`exchange_line`). What the customer gets instead is held for them (`hold_exchange`) and becomes lines of the order once the old products are back, or earlier when staff say so (`send_exchange`). As many of the same product as come back keep the price and discount they were bought at, plus or minus what the two variants differ in price today; anything else has today's price. Until the old products are back, `order_balance.expected` is what they will settle, so nobody asks the customer for it. The previews of a return do it for real and roll back, so they never show another amount than what happens.
- **What a customer asks for is a requested return** (`order_return.online`). It holds no stock and changes no amount until staff approve it, so the website offers only what still can be returned (`return_until`), and swaps only for another variant of the same product. The deadline binds the website alone: staff can make a return at any time.
- **Every route says who may use it**: `auth.Needs(auth.OrdersRefund)`, `auth.AdminOnly`, or `auth.Everyone` for what is only theirs and for lists that forms choose from. The API doesn't start when one doesn't. Roles are rows in `staff_role` with a list of permissions; a change counts from the next request on. `internal/store` itself doesn't check anything.
- **Sensitive data is left out by the API**, not just hidden in the panel. Without `contacts.view`, `customer.HidePhone` and its siblings mask contact details, and the search only finds complete numbers and addresses; without `costs.view` products come without `unitCost` and orders without their cost and profit. A new response with a customer's contact details has to call them too.
- **Changes leave an entry in the `activity` table**: write with `activity.Save` and `activity.Delete` instead of `rest.Save`, and what differs before and after is found by itself. Orders and stock have their own history. The names of new fields go in `src/features/activity/model.ts`, for the panel's Nhật ký page. A customer's contact details are never copied into the log.
- **Lists that can be saved as a file** are registered with `activity.List`, which adds `/export`: all rows at once, for people with the `export` permission, with an entry in the `activity` table.
- **Online payments go through a `payment.Gateway`**, chosen with `PAYMENT_GATEWAY`: `stripe` (`internal/stripe`), or `fake`, whose page only pretends, so that anyone with a payment link can mark that order as paid. Customers pay on the provider's page, and no card number gets here. Each time someone goes to pay is a `payment_attempt`: an order that has an open one isn't cancelled, and a job asks the provider about those that it never reported. How to connect another provider is [below](#adding-another-company). A refund of such a payment goes back through the gateway before it's recorded, unless staff say that they gave it back themselves; make refunds in the panel, since one made at Stripe isn't recorded here. Payments made another way, and their refunds, are records that staff enter.
- **GHN and GHTK deliver parcels** once an admin connects the shop's accounts in the panel, under Cài đặt > Vận chuyển. A shop can have both, and staff choose for each parcel. `internal/carrier` has all that they share, and each company is a package of its own that describes it (`carrier.Company`) and talks to it (`carrier.Account`): how to add one is [below](#adding-another-company). A waybill is made at the company first and recorded with the parcel after that, because a request to another server must not hold locks on the stock. Both know a waybill by our own code for it, and return the first one when asked again, so pressing again is safe, and one that can't be recorded is cancelled.
- **Each company reads addresses in its own way.** Customers choose one from our own list of wards. GHTK takes the names as they are. GHN wants those of its list (`carrier_ward`, which has one for each company that needs it, read again every day). A name has to be the same, accents included: Xã Tân Thành and Xã Tân Thạnh are both in Tây Ninh. For any other, staff choose the ward when they ship, and `carrier_ward_choice` remembers it.
- **Parcels are followed until they have arrived or come back.** A job asks the companies about each one every half hour. Their reports to `/carriers/ghn` and `/carriers/ghtk` aren't signed, so they only make it ask sooner. The answer also says what the courier collects, which shops can change on the company's own page. Nobody tells a company that an order changed, so the order page warns about it: `waybill.ship_to` keeps where the parcel goes, to compare with the order. The status is always a word of GHN's: `internal/ghtk` turns GHTK's numbers into them. A parcel that is brought back opens a return, as when staff say that it was refused. The money that couriers collect isn't recorded by itself yet.
- **Bank transfers can confirm themselves** through a `payment.Watcher`, which admins connect in the panel under Cài đặt > Thanh toán. So far there is one: [ApiPay](https://docs.apipay.vn) (`internal/apipay`). It watches the shop's bank account and reports what arrives to `/payments/apipay`; the money goes straight to the bank. `internal/payment` does the rest, and how to add another watcher is [below](#adding-another-company). Each `bank_transfer` is recorded once by the watcher's number for it. One that names exactly one order (`DH1042` or `Order 1042`, what `transfer_reference` on the website tells customers to write) pays for that, whatever the amount: too little leaves the rest to pay, too much is owed to the customer. Others wait under Đơn hàng > Tiền chuyển khoản until staff choose the order or say that it isn't for one. A transfer that staff recorded by hand first isn't counted twice. Reports can get lost, so a job asks the watcher every ten minutes, or every minute when it can't reach this server, and unpaid orders are only cancelled after asking. What arrived while it was off is left to staff.
- **Keys that admins enter are encrypted** with `SECRETS_KEY` (`internal/secret`) and never leave the API again: the panel gets their last four characters. A copy of the database alone isn't enough to use them.
- **How customers can pay is up to the shop** (`payment_setting`, one row, with a permission of its own: it says where the money goes). `Service.Methods` leaves out what can't be used now, such as a bank transfer without an account. VietQR codes are for shops with prices in đồng; any other writes down where to send a transfer.
- **The website sells on the sales channel that has `website` set.** Every shop starts with it. Staff can give it another name, but not delete it.
- **Carts and drafts are the same thing.** An order that staff are entering is a cart with `draft` set. Ones nobody touched for 90 days are dropped.
- **Orders to be paid in advance are cancelled** when no payment is recorded within `SHOP_CANCEL_UNPAID_MINUTES` (a day by default, 0 for never), and their stock is freed. A job looks every minute. With a watcher connected, transfers get up to a day more while it doesn't answer, or while money of exactly that amount waits for staff. The website shows customers the deadline. Cash orders are left alone.
- **Customers get an email** when their order is placed, when a parcel is on its way, when the order is cancelled, when they get money back, and when staff approve or decline a return or exchange, if the order has an address and `SMTP_HOST` is set. The SQL functions record these moments in `order_event`; `store.Store.Tell` queues a job for each in the same transaction, so one that is rolled back or repeated sends nothing. The email is written when it's sent, from what the database says then. The one about a cancelled order says why, unless staff suspect fraud or chose "our mistake" or "other"; what they write about a refund stays with them. Someone who chose to pay online and never did gets none, not even when the order is cancelled for that. A mail server that doesn't answer is tried again for about eleven hours. `order_event` then has `order_email_sent` or `order_email_failed`, which staff see on the order. To tell customers about something else, add its event to `internal/email`; a new function of `internal/store` has to call `tell`.
- **An order finds its customer by email address, then by phone number** (`find_customer`), and adds a new one when there is none. What someone types at the checkout never changes a customer who is there already.
- **Many products at once come from an Excel file** that the panel reads: `POST /v1/products/import` takes its rows as text, one per variant, and rows with the same title are one product. A product with a problem is left out whole and the others are added, in one transaction. One whose title is in the shop already is left out too, so the same file can be sent again after fixing it. `preview` says what would happen. It writes through `writeVariants`, as the product form does, in a few trips to the database: 5,000 rows have to fit in the request timeout.
- **Specs are what customers read about a product but don't choose** (material, origin). The shop has one list of them (`spec`, `spec_value`), each category has a template (`category_spec`: groups, order, which ones staff are reminded of, which ones customers see first), and `product_spec` has what they are. A product keeps its specs when its category or the template changes. `product.attributes` is for specs that only one product has. Collections can choose by both. Customers can filter by the ones with `spec.filter` that are chosen or yes and no; the facets of `/v1/store/products` have them after the options. Products can write an option or a value each in its way: "Xám" and "xám" are one in the filters (`color_key`), in the spelling that most products have. Staff can fill them in for many products at once from an Excel file: the panel makes and reads the file, and `POST /v1/products/specs` says what it would change (`preview`) before it does.
- **The website's lists find products in `website_card`** and then read the products themselves (`internal/storefront/cards.go`). The table has one row per product with what lists sort and choose by: the price, whether there is stock, what it sold in 60 days, the text that customers search. Working that out for a whole catalog on every visit took seconds, so a job does it every minute, for all products. The price, the name and whether it's sold out are worked out for the products on the page right then, by the same query, so customers never read an old one. Only what a list has, and in what order, can be a minute late, such as a new product. Something else to sort or choose by is a column more, in the migration and in `recount`; nothing has to tell the table about changes.
- **Texts that staff format are HTML that the API has cleaned** (`internal/richtext`): descriptions of products, and articles on the website. Only simple formatting, tables, links and images of the library are left, so everyone may show them as they are. Which images a text shows is kept beside it (`description_image`, `article_image`), so that the library knows. The website's menu goes without the articles, questions and reviews of the home page (`html` and `items` are null there), because every page would carry them.
- **The media library has all images** (`image`), for products and the website alike, and serves them at `/images/{id}`. `IMAGES_STORE` says where their files are: in Postgres, so a database backup has them too, in a folder, or in S3. After a change of that setting, a job moves them (`MoveWorker`), and the addresses stay the same. The browser never talks to S3 itself. Folders are only rows in the database. The panel makes images smaller before it uploads them.
- **Every image has copies for each size of screen**, WebP of 160, 480, 800 and 1200 pixels (`copyWidths` in `internal/media/preview.go`), so that phones don't load more than they can show. `?width=480` gives the smallest that is at least this wide, or the image itself. `?size=thumb` gives a small square as a JPEG, because some mail programs can't show WebP. A job makes them right after the upload, in one to two seconds for each image, and goes on with older images when it has no new ones. Until then, and for images that can't be read, the address gives the image itself. The files of the copies are where the image is (`image_copy` in Postgres), and take a bit less room than the images do.
- **What is at an address never changes**, because browsers keep it for a year. So an image that takes the place of another gets an ID of its own, everything that showed the old one shows it, and the old address leads to the new one (`image_link`). Something new that shows images has to be added to `replace`, `uses` and `unused` in `internal/media`: an image that is shown somewhere can't be deleted.
- **Customers review what they bought** (`product_review`, one for each product of an order), once it has been delivered, from the page of their order or after looking it up (`internal/storefront/reviews.go`). Whoever can open the order can write, so there is no account and nobody else can. Nothing shows until staff publish it (`internal/review`, permission `reviews.edit`), and one that the customer changes waits again. Declining needs one of five reasons, and few stars isn't one: consumer law in Vietnam only lets a shop leave out what breaks the law or is indecent. The stars of a product are counted from its published reviews each time they're read. Staff without `contacts.view` get the phone numbers in a text masked until it's published.
- **Photos of customers are images with `from_customer`**, drawn anew when they arrive, so that nothing is left of where and with what they were taken (`internal/media/customer.go`). The library doesn't have them, so no product or page can use them. A job deletes those that no review has a day after they came, which is also what happens to one that the customer takes out. The blocks of the home page with reviews (`website_item`) are something else: staff type those in.
- **How the website looks is up to the shop** (`website_setting`, one row, and `website_block`, up to twenty: the home page from top to bottom, with `website_block_category`, up to six `website_banner` and up to thirty `website_item` each: questions with their answers, or reviews that staff type in). The API keeps two colors and the name of a pair of fonts, and the website makes the rest out of them. It refuses a ground that is too dark, because texts are dark, and a brand color so close to the ground that buttons would disappear. A banner whose product, collection or category is deleted stays, without its link. A countdown (`ends_at`) isn't in the website's answer anymore once it's over, and staff still see it. Of a video, only its address is kept: the website plays the ones that it knows. The website gets the blocks with their products in one answer (`internal/storefront/home.go`), from one query however many there are. Pages of the shop's own (`website_page`, up to 100) are made of the same blocks, which have its `page_id`; those of the home page have none. An address that a page had before is kept in `website_page_address`. A page can take the place of a policy that the website writes itself (`policy`), one visible page for each. Emails don't use any of this yet.
- **Customers can see another version for a while**, such as during a sale (`website_schedule`, at most one for the home page and one for each page). It keeps what customers see next: the scheduled version, and once that is running what they saw before, which comes back at `ends_at`. `TurnWorker` (`internal/design/schedule.go`) publishes it in the name of who scheduled it. There is a job for each time, and one every minute for what failed or was due while the API was down. The website keeps its answers for ten seconds, so customers see the change a little later. If another page has taken its address meanwhile, or a product in it was deleted, it's published without that.
- **Searches ignore accents**, through the SQL function `search_text`. That takes long for a whole catalog, so product and variant titles and SKUs are also kept the way it writes them, in columns called `search`. Postgres fills them in by itself. Any other text is searched with `rest.Found`, for what was typed in one piece.
- **Products are found by their words**, in any order, over the name, the variant and the SKU (`rest.FoundByWord`): "áo đen m" finds "Áo thun cotton, Đen / M". A word counts from its beginning, so that "m" is a size and not a letter of "premium". What was typed in one piece is found too, also in the middle of a word. Where nobody chose a sort, what fits best comes first (`BestFirst`): the words themselves before longer ones, so that "đen" is a color before it's denim, and those in one piece before those apart. Each search reads all variants, which takes Postgres about 0.15 s with 87,000 of them and 0.4 s with 433,000, when thousands match. A table of its own with an index, kept up to date by a job, was measured too: it's faster when few products match, not when many do, and it would find new products late. It's the next step if a shop outgrows this.
- **Customers search by word too**, over the name, the colors and the sizes, in the language they read and in the shop's. The job that fills `website_card` puts them in one text per product and language, with the name on the first line. `sort=best` has first what fits best, then what fits with its name alone ("đồ" is "Đồ ngủ" before it's everything in "Đỏ"), then what sells most, with what is sold out last as always. The website then shows products in the color that was searched for. The SKU isn't searched, because customers don't see it there. With 100,000 products a search takes 0.03 to 0.2 s, and its filters up to 0.3 s.
- **Handlers can return any error.** Unexpected ones are logged and the client gets a plain 500.
- **Jobs must be safe to repeat.** River retries failed jobs. Queue them with `InsertTx` in the same transaction as your data.
- **Every operation has 10 seconds** (`requestTimeout`). Move longer work to a job.
- **The frontend has to be on the same origin.** The dev server proxies `/v1`, `/auth`, `/images` and `/pay`, and the Docker image contains the built panel. Writes from other origins are blocked.

`make test` starts a Postgres of its own for the tests, which keeps nothing. Each test gets a database in it. `make race` also looks for memory that is used from two places at once, as GitHub does for every pull request.

## Adding another company

A delivery company, a payment gateway or a company that watches the bank account is a package that says everything
about itself. The lists in `cmd/api/main.go` are the only ones: the database, the jobs, the panel and the website go
by them, so adding one changes none of those.

A **delivery company**, such as `internal/ghtk`:

1. Write `internal/<id>/` with a function `Company() carrier.Company`. Its `About` has what differs between
   companies: the name, whether the shop has to enter a shop code or the size of a parcel, what customers may do before
   they pay, label sizes, the page for following a parcel. The panel builds its forms from it, and customers get the link.
2. Implement `carrier.Account`, which asks for a price, makes and cancels a waybill, and so on. `Create` must
   return the same waybill when it's called again with the same `Ref`. `Follow` answers with a status of GHN's, which
   are in `src/features/carriers/model.ts`.
3. Put its full name and how to connect it in `internal/text/messages/`, in each language, and run `make generate`.
4. Add it to `carriers` in `cmd/api/main.go`.

All of it is about orders in đồng to addresses in Vietnam. To try one without an account, give the address of a
stand-in for its API: `CARRIER_API_URLS='{"ghn":"http://localhost:12113"}'`.

A **payment gateway**, such as `internal/stripe`:

1. Write `internal/<id>/` with a function that returns a `payment.Provider`. Ask the provider about a payment
   (`Look`) instead of trusting what a request says.
2. Put its keys in `internal/config` and `.env.example`.
3. Add it to `payments.Use` in `cmd/api/main.go`. `PAYMENT_GATEWAY` chooses it by its ID.

A company that **watches the bank account**, such as `internal/apipay`:

1. Write `internal/<id>/` with a function `Watcher() payment.Watcher`, which has its name and its website, and how the
   keys for trying it start.
2. Implement `payment.Watch`, which lists the shop's bank accounts and the money that arrived on one, and reads a
   report. `Reported` must check that the company sent it. `Reference` can't be the same as another company's.
3. Put what connecting needs and where to find the keys in `internal/text/messages/`, in each language, and run
   `make generate`.
4. Add it to `watchers` in `cmd/api/main.go`.

A shop has one of them at a time, for the one account in its QR code. It enters an access key and a secret key: a company
that gives it something else needs a change to the form too. A stand-in goes in
`WATCHER_API_URLS='{"apipay":"http://localhost:12112"}'`.

`cmd/api/another_carrier_test.go` and `another_watcher_test.go` have all tests run with companies that only they know, and
break when something else needs a list.

## Deploy

[`deploy/`](../deploy/README.md) runs all of it on one server, with https, backups and limits for visitors.
What follows is for running the API another way, and for the services it can work with.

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
- People get in with an email address that the provider says is verified. Microsoft Entra only says so if you ask for it: add the optional claims `email` and `xms_edov` to the ID token in your app registration, or everyone ends up at "no access".
- To take cards and digital wallets, set `PAYMENT_GATEWAY` to `stripe` and `STRIPE_SECRET_KEY` to the secret key of your Stripe account, whose test keys work too. Add a webhook endpoint there with the address `BASE_URL/payments/stripe` and the events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `refund.updated` and `refund.failed`, and put its signing secret in `STRIPE_WEBHOOK_SECRET`. Customers come back through `BASE_URL/payments/stripe/return`, so both addresses under `BASE_URL/payments` have to be reachable from the internet. Then turn online payment on in the panel, under Cài đặt > Thanh toán. The cards and wallets to offer are chosen at Stripe.
- To let bank transfers confirm themselves, set `SECRETS_KEY` to what `openssl rand -base64 32` prints, and keep a copy of it. Then connect ApiPay in the panel, under Cài đặt > Thanh toán, with a key from <https://my.apipay.vn>; one that starts with `ak_test_` is for trying it. The shop registers `BASE_URL/payments/apipay` there by itself, so that address has to be reachable from the internet over https.
- To deliver with GHN, set `SECRETS_KEY` too, the same one as for bank transfers. Then connect the account in the panel, under Cài đặt > Vận chuyển, with the API token from <https://developer.ghn.vn>. One from <https://developer.ghn.dev> is for trying it: nobody picks those parcels up. To see changes right away, enter `BASE_URL/carriers/ghn` as the webhook there; it has to be reachable from the internet. The server needs to reach `online-gateway.ghn.vn`, and `dev-online-gateway.ghn.vn` for a test account.
- GHTK works the same way, with the same `SECRETS_KEY`. The token and the shop code are in the shop's account on <https://khachhang.giaohangtietkiem.vn>, or on <https://khachhang-staging.ghtklab.com> for trying it. The webhook to enter there is `BASE_URL/carriers/ghtk`, as JSON. The server needs to reach `services.giaohangtietkiem.vn`, and `services-staging.ghtklab.com` for a test account.
- Images are in the database unless `IMAGES_STORE` says otherwise. With many of them, S3 or a service like it keeps the database small: create a private bucket, and a key that may only get, put and delete objects in it. `local` needs a folder that all copies of the API share and that outlives the container, such as a volume, writable for user 65532. To change it later, set the new place, keep the settings of the old one, and restart; the library in the panel says how many images are still to be moved. Change it after a release is done, not together with it, and keep both places in your backups until then.
- Emails to customers go through any service with SMTP. Sign up with one, prove there that the domain of `EMAIL_FROM` is yours (it says which DNS records to add), and fill in `SMTP_*`, `EMAIL_FROM` and `SHOP_WEB_URL`. Port 465 is encrypted from the start; on others the password only goes out once the connection is.
- `FIRST_ADMIN_EMAIL` becomes admin at the very first login. Add everyone else on the Staff page.
- If the live database runs in Docker too, give it `--shm-size=256m` (`shm_size` in Compose). With Docker's 64 MB, big reports fail with "could not resize shared memory segment".
- A request has to be there within ten seconds, uploading included. Let the proxy in front collect it first, as `deploy/proxy/rules.yaml` does, or photos fail on slow connections.
- Use `/healthz` for liveness and `/readyz` for readiness checks.
- Old and new versions overlap during a release, so keep migrations compatible with the previous version.
- Shutdown takes up to 27 seconds. Kubernetes allows 30 by default, but `docker stop` allows only 10, so use `docker stop -t 30`.

The API itself has no rate limiting, metrics or backups. `deploy/` has the first and the last; elsewhere, handle these in your gateway or platform.
