import type { AnyRouteMatch, ParsedLocation } from '@tanstack/react-router'
import type { ReactElement } from 'react'

import type { Shop } from '../lib/shop'
import { m } from '../paraglide/messages'
import { Home } from './home'
import { ProductSkeleton } from '../routes/san-pham.$handle/-components/product-skeleton'
import { Bar } from './bar'
import { SearchForm } from './header'
import { Listing } from './listing'

/**
 * The page at an address before its data has arrived: everything that is known already, and bars in
 * the place of the rest. Undefined for a page that hardly has to wait, or that would only be bars.
 */
export function pageSkeleton(
  { routeId, params, search }: AnyRouteMatch,
  { state }: ParsedLocation,
  shop: Shop,
): ReactElement | undefined {
  const titleIn = (places: Shop['categories'], slug: string) =>
    places.find((place) => place.slug === slug)?.title ?? <Bar className="w-48" />

  switch (routeId) {
    case '/':
      return <Home blocks={shop.home} />
    case '/san-pham/$handle/':
      return <ProductSkeleton handle={params.handle} known={state.product} color={search.mau} />
    case '/san-pham/':
      return <Listing title={m.all_products()} search={search} places={shop.categories} />
    case '/danh-muc/$slug':
      return (
        <Listing
          title={titleIn(shop.categories, params.slug)}
          search={search}
          places={shop.categories}
        />
      )
    case '/bo-suu-tap/$handle':
      return <Listing title={titleIn(shop.collections, params.handle)} search={search} />
    case '/tim-kiem':
      return (
        <Listing
          title={search.q ? m.listing_results({ query: search.q }) : m.layout_search()}
          search={search}
        >
          <div inert>
            <SearchForm initial={search.q} className="flex max-w-xl" />
          </div>
        </Listing>
      )
    default:
      return undefined
  }
}
