import { createFileRoute } from '@tanstack/react-router'

import { Listing } from '../components/listing'
import { pageHead } from '../lib/head'
import { listInput, listingSearch } from '../lib/listing-search'
import { getProducts } from '../shop/products.functions'

export const Route = createFileRoute('/bo-suu-tap/$handle')({
  validateSearch: listingSearch,
  loaderDeps: ({ search }) => search,
  loader: ({ deps, params }) =>
    getProducts({ data: { ...listInput(deps), collection: params.handle } }),
  head: ({ matches, loaderData, params }) =>
    pageHead(matches, { title: loaderData?.title, path: `/bo-suu-tap/${params.handle}` }),
  component: CollectionPage,
})

function CollectionPage() {
  const products = Route.useLoaderData()
  return <Listing title={products.title} products={products} search={Route.useSearch()} />
}
