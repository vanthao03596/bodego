import type { Site } from '../server/env.server'
import type { Banner, Listing, Place, Shop } from './shop'

/** What the home page shows besides the shop's menu. */
export interface HomeData {
  /** As they are now: the menu's `shop` is as old as the tab. */
  banners: Array<Banner>
  popular: Listing
  newest: Listing
  hero?: {
    place: Place
    /** The best sellers of the collection. */
    products: Listing
    /** What the cheapest of all its products costs. */
    from?: number
  }
}

/** How many of each. */
export const POPULAR = 8
export const NEWEST = 3

/** The collection at the top, if there are no banners: the one that the shop named, or else its first. */
export const heroOf = ({ site, shop }: { site: Site; shop: Shop }) =>
  shop.look.banners.length > 0
    ? undefined
    : (shop.collections.find((one) => one.slug === site.hero) ?? shop.collections.at(0))
