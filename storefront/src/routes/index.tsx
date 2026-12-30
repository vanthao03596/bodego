import { Link, createFileRoute } from '@tanstack/react-router'

import { ButtonLink } from '../components/button'
import { Photo } from '../components/photo'
import { ProductCard, cardGrid } from '../components/product-card'
import { Promises } from '../components/promises'
import { pageHead } from '../lib/head'
import type { Listing } from '../lib/shop'
import { useMoney, useShop } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { getShop } from '../shop/shop.functions'
import { getProducts } from '../shop/products.functions'

export const Route = createFileRoute('/')({
  loader: async () => {
    const { site, shop } = await getShop()
    const place = shop.collections.find((one) => one.slug === site.hero) ?? shop.collections.at(0)
    const [popular, newest, hero, cheapest] = await Promise.all([
      getProducts({ data: { pageSize: 8 } }),
      getProducts({ data: { sort: 'newest', pageSize: 3 } }),
      place && getProducts({ data: { collection: place.slug, pageSize: 2 } }),
      place && getProducts({ data: { collection: place.slug, sort: 'price', pageSize: 1 } }),
    ])
    const from = cheapest?.items.at(0)?.price
    return { popular, newest, hero: place && hero && { ...place, products: hero, from } }
  },
  head: ({ matches }) => pageHead(matches, { title: undefined, path: '/' }),
  component: Home,
})

function Home() {
  const { popular, newest, hero } = Route.useLoaderData()
  const { shop, site } = useShop()
  return (
    <main className="flex flex-col gap-9 pb-10 md:gap-14 md:pb-14">
      {hero ? (
        <Hero title={hero.title} handle={hero.slug} products={hero.products} from={hero.from} />
      ) : (
        <h1 className="sr-only">{site.name}</h1>
      )}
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
      {popular.items.length > 0 && (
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
            {popular.items.map((product) => (
              <li key={product.id}>
                <ProductCard product={product} />
              </li>
            ))}
          </ul>
        </section>
      )}
      {newest.items.length > 0 && <Newest products={newest.items} />}
      <Promises shop={shop} />
    </main>
  )
}

/** A bit wider than the rest of the page. */
const panel =
  'mx-auto w-[calc(100%-1rem)] max-w-[92rem] overflow-hidden rounded-lg md:w-[calc(100%-2rem)]'

function Newest({ products }: { products: Listing['items'] }) {
  return (
    <section
      className={`${panel} on-brand bg-(image:--band-image) bg-cover bg-center p-4 md:flex md:items-center md:gap-10 md:p-12`}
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
        {products.map((product) => (
          <li key={product.id} className="w-40 shrink-0 snap-start md:w-auto">
            <ProductCard product={product} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function Hero({
  title,
  handle,
  products,
  from,
}: {
  title: string
  handle: string
  /** The best sellers of the collection. */
  products: Listing
  /** What the cheapest of all its products costs. */
  from: number | undefined
}) {
  const { formatMoney } = useMoney()
  return (
    <section
      className={`${panel} flex flex-col bg-hero [--photo:clamp(16rem,32vw,33.5rem)] md:min-h-[calc(var(--photo)*5/4)] md:flex-row-reverse`}
    >
      <div className="flex shrink-0">
        {products.items.map((product, index) => (
          <div
            key={product.id}
            // A phone has room for one.
            className={`aspect-5/6 w-full md:aspect-auto md:w-(--photo) ${index > 0 ? 'max-md:hidden' : ''}`}
          >
            <Photo id={product.imageId} alt={product.imageAlt || product.title} first />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4 p-5 max-md:on-brand md:min-w-0 md:flex-1 md:flex-col md:flex-nowrap md:items-start md:justify-end md:gap-5 md:p-[clamp(1.5rem,3.4vw,3rem)]">
        <div className="min-w-0 flex-1 basis-40 md:flex-none md:basis-auto">
          <h1 className="text-[2.5rem] leading-[1.05] md:text-[clamp(2.25rem,5vw,4.25rem)]">
            {title}
          </h1>
          {from !== undefined && (
            <p className="mt-2 text-[0.9375rem] md:mt-4 md:text-lg">
              {m.home_range({
                products: m.products({ count: products.total }),
                from: formatMoney(from),
              })}
            </p>
          )}
        </div>
        <ButtonLink
          to="/bo-suu-tap/$handle"
          params={{ handle }}
          className="max-md:bg-background max-md:text-ink"
        >
          {m.home_see_collection({ title })}
        </ButtonLink>
      </div>
    </section>
  )
}
