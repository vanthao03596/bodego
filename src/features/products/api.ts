import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { pageSchema } from '../../lib/api/types'
import { createResource } from '../../lib/crud/resource'
import { productRowSchema, productSchema, variantRowSchema } from './model'
import type { Product, ProductInput, ProductRow } from './model'

export const productsResource = createResource<
  Product,
  ProductInput,
  Partial<ProductInput>,
  ProductRow
>({ key: 'products', path: '/products', schema: productSchema, row: productRowSchema })

const channelSchema = z.object({ id: z.number().int(), name: z.string() })

export const channelsQuery = queryOptions({
  queryKey: ['channels'],
  queryFn: ({ signal }) => http.get('/channels', z.array(channelSchema), { signal }),
})

const variantPageSchema = pageSchema(variantRowSchema)

export const variantSearch = (q: string) =>
  queryOptions({
    queryKey: ['variants', q],
    queryFn: ({ signal }) =>
      http.get('/variants', variantPageSchema, { query: { q, pageSize: 25 }, signal }),
  })

export const productSearch = (q: string) => productsResource.queries.list({ q, pageSize: 25 })
