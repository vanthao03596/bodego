import { Link, createFileRoute } from '@tanstack/react-router'
import type { ReactNode } from 'react'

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
      getProducts({ data: { sort: 'newest', pageSize: 8 } }),
      place && getProducts({ data: { collection: place.slug, pageSize: 3 } }),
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
    <main className="flex flex-col gap-9 pb-10 md:gap-14 md:pb-16">
      {hero ? (
        <Hero title={hero.title} handle={hero.slug} products={hero.products} from={hero.from} />
      ) : (
        <h1 className="sr-only">{site.name}</h1>
      )}
      {shop.categories.length > 0 && (
        <nav aria-label={m.home_categories()} className="shell">
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {shop.categories.map((place) => (
              <li key={place.slug}>
                <Link
                  to="/danh-muc/$slug"
                  params={{ slug: place.slug }}
                  className="group relative block aspect-square overflow-hidden rounded-md bg-tile"
                >
                  <Photo id={place.imageId} alt="" />
                  <span className="absolute top-2.5 left-2.5 rounded-sm bg-white px-2.5 py-1 text-base font-semibold group-hover:underline">
                    {place.title}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {popular.items.length > 0 && (
        <Section title={m.home_popular()} more={<MoreLink sap={undefined} />}>
          <ul className={cardGrid}>
            {popular.items.map((product) => (
              <li key={product.id}>
                <ProductCard product={product} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {newest.items.length > 0 && (
        <Section title={m.home_newest()} more={<MoreLink sap="moi" />}>
          <ul className="strip snap-x gap-3 md:gap-5">
            {newest.items.map((product) => (
              <li key={product.id} className="w-38 shrink-0 snap-start md:w-56">
                <ProductCard product={product} />
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Promises shop={shop} />
    </main>
  )
}

const MoreLink = ({ sap }: { sap: 'moi' | undefined }) => (
  <Link
    to="/san-pham"
    search={{ sap }}
    className="flex min-h-11 items-center text-sm font-semibold text-primary hover:underline"
  >
    {m.home_see_all()}
  </Link>
)

function Section({
  title,
  more,
  children,
}: {
  title: string
  more: ReactNode
  children: ReactNode
}) {
  return (
    <section className="shell">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-xl font-extrabold md:text-2xl">{title}</h2>
        {more}
      </div>
      {children}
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
    <section className="bg-hero">
      <div className="shell flex flex-col gap-5 py-5 md:flex-row-reverse md:items-center md:gap-12 md:py-10">
        <div className="flex gap-2 md:flex-[1.6] md:justify-end md:gap-4">
          {products.items.map((product) => (
            <div
              key={product.id}
              className="aspect-[5/6] max-w-[45%] flex-1 overflow-hidden rounded-md bg-white/50"
            >
              <Photo id={product.imageId} alt={product.imageAlt || product.title} first />
            </div>
          ))}
        </div>
        <div className="flex flex-col items-start gap-2 md:flex-1 md:gap-3">
          <h1 className="text-4xl leading-tight font-extrabold tracking-tight md:text-6xl">
            {title}
          </h1>
          {from !== undefined && (
            <p className="md:text-lg">
              {m.home_range({
                products: m.products({ count: products.total }),
                from: formatMoney(from),
              })}
            </p>
          )}
          <ButtonLink to="/bo-suu-tap/$handle" params={{ handle }} className="mt-2">
            {m.home_see_collection({ title })}
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}
