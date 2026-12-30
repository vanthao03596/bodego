import { createFileRoute } from '@tanstack/react-router'

import { Home } from '../components/home'
import { pageHead } from '../lib/head'
import { NEWEST, POPULAR, heroOf } from '../lib/home'
import type { HomeData } from '../lib/home'
import { getShop } from '../shop/shop.functions'
import { getProducts } from '../shop/products.functions'

export const Route = createFileRoute('/')({
  loader: async (): Promise<HomeData> => {
    const about = await getShop()
    const place = heroOf(about)
    const [popular, newest, hero, cheapest] = await Promise.all([
      getProducts({ data: { pageSize: POPULAR } }),
      getProducts({ data: { sort: 'newest', pageSize: NEWEST } }),
      place && getProducts({ data: { collection: place.slug, pageSize: 2 } }),
      place && getProducts({ data: { collection: place.slug, sort: 'price', pageSize: 1 } }),
    ])
    const from = cheapest?.items.at(0)?.price
    return {
      banners: about.shop.look.banners,
      popular,
      newest,
      hero: place && hero && { place, products: hero, from },
    }
  },
  head: ({ matches }) => pageHead(matches, { title: undefined, path: '/' }),
  component: HomePage,
})

function HomePage() {
  return <Home data={Route.useLoaderData()} />
}
