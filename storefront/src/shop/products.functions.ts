import { createServerFn } from '@tanstack/react-start'
import { z } from 'zod'

import { PAGE_SIZE } from '../lib/listing-search'
import { listingSchema, productSchema } from '../lib/shop'
import { api, orNotFound } from '../server/api.server'
import { shared } from '../server/shared.server'

const listInput = z.object({
  q: z.string().max(100).optional(),
  category: z.string().max(200).optional(),
  collection: z.string().max(200).optional(),
  values: z.array(z.string().max(200)).max(50).optional(),
  sort: z.enum(['popular', 'newest', 'price', 'price-desc']).optional(),
  pageSize: z.number().int().min(1).max(960).optional(),
})
export type ListInput = z.infer<typeof listInput>

export const getProducts = createServerFn()
  .validator(listInput)
  .handler(({ data }) => {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(data)) {
      for (const one of [value].flat()) if (one !== undefined) query.append(key, String(one))
    }
    // Only what many visitors open: anyone can make up endless searches, filters and page sizes.
    const ask = data.q || data.values?.length || (data.pageSize ?? 0) > PAGE_SIZE ? api : shared
    return orNotFound(ask(`/products?${query}`, listingSchema))
  })

export const getProduct = createServerFn()
  .validator(z.object({ handle: z.string().min(1).max(200) }))
  .handler(({ data }) =>
    orNotFound(shared(`/products/${encodeURIComponent(data.handle)}`, productSchema)),
  )
