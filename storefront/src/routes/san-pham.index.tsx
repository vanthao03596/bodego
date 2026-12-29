import { createFileRoute } from '@tanstack/react-router'

import { Listing } from '../components/listing'
import { pageHead } from '../lib/head'
import { listInput, listingSearch } from '../lib/listing-search'
import { useShop } from '../lib/use-shop'
import { m } from '../paraglide/messages'
import { getProducts } from '../shop/products.functions'

export const Route = createFileRoute('/san-pham/')({
  validateSearch: listingSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => getProducts({ data: listInput(deps) }),
  head: ({ matches }) => pageHead(matches, { title: m.all_products(), path: '/san-pham' }),
  component: AllProductsPage,
})

function AllProductsPage() {
  return (
    <Listing
      title={m.all_products()}
      products={Route.useLoaderData()}
      search={Route.useSearch()}
      places={useShop().shop.categories}
    />
  )
}
