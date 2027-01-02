import { isNotFound } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { MOST } from '../lib/compare'
import type { Compared } from '../lib/compare'
import { PAGE_SIZE } from '../lib/listing-search'
import {
  facetsSchema,
  listingSchema,
  productSchema,
  reviewFilters,
  reviewPageSchema,
} from '../lib/shop'
import { api, orNotFound } from '../server/api.server'
import { shared } from '../server/shared.server'

const listInput = z.object({
  q: z.string().max(100).optional(),
  category: z.string().max(200).optional(),
  collection: z.string().max(200).optional(),
  values: z.array(z.string().max(200)).max(50).optional(),
  sort: z.enum(['popular', 'best', 'newest', 'price', 'price-desc']).optional(),
  pageSize: z.number().int().min(1).max(960).optional(),
})
export type ListInput = z.infer<typeof listInput>

type Value = string | number | boolean | undefined
const queryOf = (input: Record<string, Value | Array<string>>) => {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(input)) {
    for (const one of [value].flat()) if (one !== undefined) query.append(key, String(one))
  }
  return query
}

export const getProducts = createServerFn()
  .validator(listInput)
  .handler(async ({ data }) => {
    const { q, category, collection, values, pageSize = 0 } = data
    // Only what many visitors open: anyone can make up endless searches, filters and page sizes.
    const ask = q || values?.length || pageSize > PAGE_SIZE ? api : shared
    // What a list can be filtered by stays the same with every filter, order and length, so that is shared more often.
    const [list, facets] = await orNotFound(
      Promise.all([
        ask(`/products?${queryOf({ ...data, noFacets: true })}`, listingSchema),
        (q ? api : shared)(`/facets?${queryOf({ q, category, collection })}`, facetsSchema),
      ]),
    )
    return { ...list, facets }
  })

const handle = z.string().min(1).max(200)
const readProduct = (one: string) =>
  orNotFound(shared(`/products/${encodeURIComponent(one)}`, productSchema))

export const getProduct = createServerFn()
  .validator(z.object({ handle }))
  .handler(({ data }) => readProduct(data.handle))

/** More of what customers say about a product. Its page has the first of them. */
export const getReviews = createServerFn()
  .validator(z.object({ handle, only: reviewFilters, page: z.number().int().min(1).max(1000) }))
  .handler(({ data: { handle: one, ...asked } }) =>
    api(`/products/${encodeURIComponent(one)}/reviews?${queryOf(asked)}`, reviewPageSchema),
  )

/** The products to compare. Leaves out the ones that aren't on sale any more. */
export const getCompared = createServerFn()
  .validator(z.object({ handles: z.array(handle).max(MOST) }))
  .handler(async ({ data }) => {
    const found = await Promise.all(
      data.handles.map(async (one) => {
        try {
          return await readProduct(one)
        } catch (error) {
          if (isNotFound(error)) return null
          throw error
        }
      }),
    )
    return found.flatMap((product): Array<Compared> => {
      if (!product) return []
      const { id, title, images, options, variants, specs, categorySlug } = product
      return [
        {
          id,
          handle: product.handle,
          title,
          images: images.slice(0, 1),
          options,
          variants,
          specs,
          categorySlug,
        },
      ]
    })
  })
