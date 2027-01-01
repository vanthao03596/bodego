import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { SearchForm } from '../components/header'
import { Listing } from '../components/listing'
import { pageHead } from '../lib/head'
import { listInput, listingSearch } from '../lib/listing-search'
import { m } from '../paraglide/messages'
import { getProducts } from '../shop/products.functions'

export const Route = createFileRoute('/tim-kiem')({
  validateSearch: listingSearch.extend({
    // A search for 501 arrives as a number.
    q: z.coerce.string().trim().max(100).optional().catch(undefined),
  }),
  loaderDeps: ({ search }) => search,
  loader: ({ deps: { q, ...rest } }) => getProducts({ data: listInput(rest, q) }),
  head: ({ matches }) =>
    pageHead(matches, { title: m.layout_search(), path: '/tim-kiem', hidden: true }),
  component: SearchPage,
})

function SearchPage() {
  const { q, ...search } = Route.useSearch()
  return (
    <Listing
      title={q ? m.listing_results({ query: q }) : m.layout_search()}
      products={Route.useLoaderData()}
      search={search}
      query={q}
    >
      <SearchForm initial={q} focus={!q} className="flex max-w-xl" />
    </Listing>
  )
}
