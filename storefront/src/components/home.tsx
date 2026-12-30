import { Link } from '@tanstack/react-router'
import type { ReactElement } from 'react'

import { NEWEST, POPULAR, heroOf } from '../lib/home'
import type { HomeData } from '../lib/home'
import type { Listing, Place } from '../lib/shop'
import { useMoney, useShop } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { Banners, panel } from './banners'
import { Bar } from './bar'
import { ButtonLink } from './button'
import { Photo } from './photo'
import { CardSkeleton, ProductCard, cardGrid } from './product-card'
import { Promises } from './promises'

/** Until its data has arrived, it's the same page with bars in their place. */
export function Home({ data }: { data?: HomeData }) {
  const { shop, site } = useShop()
  const place = data ? data.hero?.place : heroOf({ shop, site })
  const { banners } = data ?? shop.look
  return (
    <main className="flex flex-col gap-9 pb-10 md:gap-14 md:pb-14">
      {place ? <Hero place={place} data={data?.hero} /> : <h1 className="sr-only">{site.name}</h1>}
      {banners.length > 0 && <Banners banners={banners} />}
      {shop.categories.length > 0 && (
        <nav aria-label={m.home_categories()} className="shell">
          <ul className="grid grid-cols-2 gap-x-3 gap-y-5 md:grid-cols-4 md:gap-x-4">
            {shop.categories.map((place) => (
              <li key={place.slug}>
                <Link
                  to="/danh-muc/$slug"
                  params={{ slug: place.slug }}
                  className="group flex flex-col gap-2.5 rounded-md"
                >
                  <span className="block aspect-square overflow-hidden rounded-md bg-tile transition-[scale] duration-150 ease-out *:object-top motion-safe:group-active:scale-[0.985]">
                    <Photo id={place.imageId} alt="" />
                  </span>
                  <span className="heading text-xl group-hover:underline md:text-[1.375rem]">
                    {place.title}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {data?.popular.items.length !== 0 && (
        <section className="shell">
          <div className="mb-3 flex items-baseline justify-between gap-3 md:mb-5">
            <h2 className="heading text-[1.75rem] md:text-[2.125rem]">{m.home_popular()}</h2>
            <Link
              to="/san-pham"
              className="flex min-h-11 pressable items-center text-[0.9375rem] font-medium whitespace-nowrap underline underline-offset-4"
            >
              {m.home_see_all()}
            </Link>
          </div>
          <ul className={cardGrid}>
            {cards(data?.popular.items, POPULAR).map((card) => (
              <li key={card.key}>{card}</li>
            ))}
          </ul>
        </section>
      )}
      {data?.newest.items.length !== 0 && <Newest products={data?.newest.items} />}
      <Promises shop={shop} />
    </main>
  )
}

/** The products, or as many places for them. */
const cards = (products: Listing['items'] | undefined, count: number) =>
  products
    ? products.map((product) => <ProductCard key={product.id} product={product} />)
    : Array.from({ length: count }, (_, index) => <CardSkeleton key={index} />)

function Newest({ products }: { products?: Listing['items'] }) {
  return (
    <section
      className={`${panel} overflow-hidden rounded-lg on-brand bg-(image:--band-image) bg-cover bg-center p-4 md:flex md:items-center md:gap-10 md:p-12`}
    >
      <div className="mb-4 flex items-center justify-between gap-4 md:mb-0 md:flex-1 md:flex-col md:items-start md:gap-5">
        <h2 className="heading text-[1.75rem] md:text-[clamp(2rem,3.8vw,3.25rem)]">
          {m.home_newest()}
        </h2>
        <ButtonLink look="light" to="/san-pham" search={{ sap: 'moi' }}>
          {m.home_see_all()}
        </ButtonLink>
      </div>
      {/* On a phone the next one looks around the corner. */}
      <ul className="strip snap-x gap-3 md:mx-0 md:grid md:flex-[2.2] md:grid-cols-3 md:gap-4 md:overflow-visible md:px-0">
        {cards(products, NEWEST).map((card) => (
          <li key={card.key} className="w-40 shrink-0 snap-start md:w-auto">
            {card}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Hero({ place, data }: { place: Place; data?: HomeData['hero'] }) {
  const { currencyDigits } = useShop().shop
  const { formatMoney } = useMoney()
  const range = (count: number, price: number) =>
    m.home_range({ products: m.products({ count }), from: formatMoney(price) })
  // Until it's known, 100.000đ or $100.00, which take as much room as most prices.
  const from = data ? data.from : currencyDigits > 0 ? 100 * 10 ** currencyDigits : 100_000
  const photos: Array<ReactElement | undefined> = data
    ? data.products.items.map((product) => (
        <Photo
          key={product.id}
          id={product.imageId}
          alt={product.imageAlt || product.title}
          first
        />
      ))
    : [undefined, undefined]
  return (
    <section
      className={`${panel} flex flex-col overflow-hidden rounded-lg bg-hero [--photo:clamp(16rem,32vw,33.5rem)] md:min-h-[calc(var(--photo)*5/4)] md:flex-row-reverse`}
    >
      <div className="flex shrink-0">
        {photos.map((photo, index) => (
          <div
            key={photo?.key ?? index}
            // A phone has room for one.
            className={`aspect-5/6 w-full md:aspect-auto md:w-(--photo) ${index > 0 ? 'max-md:hidden' : ''}`}
          >
            {photo}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4 p-5 max-md:on-brand md:min-w-0 md:flex-1 md:flex-col md:flex-nowrap md:items-start md:justify-end md:gap-5 md:p-[clamp(1.5rem,3.4vw,3rem)]">
        <div className="min-w-0 flex-1 basis-40 md:flex-none md:basis-auto">
          <h1 className="text-[2.5rem] leading-[1.05] md:text-[clamp(2.25rem,5vw,4.25rem)]">
            {place.title}
          </h1>
          {from !== undefined && (
            <p className="mt-2 text-[0.9375rem] md:mt-4 md:text-lg">
              {data ? range(data.products.total, from) : <Bar like={range(10, from)} />}
            </p>
          )}
        </div>
        <ButtonLink
          to="/bo-suu-tap/$handle"
          params={{ handle: place.slug }}
          className="max-md:bg-background max-md:text-ink"
        >
          {m.home_see_collection({ title: place.title })}
        </ButtonLink>
      </div>
    </section>
  )
}
