import { createFileRoute } from '@tanstack/react-router'

import { Listing } from '../components/listing'
import { pageHead } from '../lib/head'
import { listInput, listingSearch } from '../lib/listing-search'
import { useShop } from '../lib/use-shop'
import { getProducts } from '../shop/products.functions'

export const Route = createFileRoute('/danh-muc/$slug')({
  validateSearch: listingSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, params }) =>
    getProducts({ data: { ...listInput(deps), category: params.slug } }),
  head: ({ matches, loaderData, params }) =>
    pageHead(matches, { title: loaderData?.title, path: `/danh-muc/${params.slug}` }),
  component: CategoryPage,
})

function CategoryPage() {
  const products = Route.useLoaderData()
  return (
    <Listing
      title={products.title}
      products={products}
      search={Route.useSearch()}
      places={useShop().shop.categories}
    />
  )
}
