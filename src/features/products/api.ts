import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { pageSchema } from '../../lib/api/types'
import { createResource } from '../../lib/crud/resource'
import { resizeImage } from '../../lib/resize-image'
import { productRowSchema, productSchema, variantRowSchema } from './model'
import type { Product, ProductInput, ProductRow, ProductStatus } from './model'

export const productsResource = createResource<
  Product,
  ProductInput,
  Partial<ProductInput>,
  ProductRow
>({ key: 'products', path: '/products', schema: productSchema, row: productRowSchema })

interface ProductBatch {
  productIds: Array<number>
  status?: ProductStatus
  /** Null takes them out of their category. */
  categoryId?: number | null
  addChannelId?: number
  removeChannelId?: number
}

/** The same change to several products: all of them or none. */
export const changeProducts = () =>
  mutationOptions({
    mutationFn: (body: ProductBatch) =>
      http.post('/products/batch', z.object({ changed: z.number().int() }), { body }),
    onSuccess: (_result, _body, _onMutateResult, { client }) => productsResource.invalidate(client),
  })

/** Stores an image, made smaller first. One that no saved product uses is deleted after a day. */
export async function uploadImage(file: File) {
  const body = await resizeImage(file)
  return http.post('/images', z.object({ id: z.string() }), { body })
}

const variantPageSchema = pageSchema(variantRowSchema)

/** Finds what can be sold. With a channel: only what's on sale there now. */
export const variantSearch = (q: string, channelId?: number | null) =>
  queryOptions({
    queryKey: ['variants', q, channelId ?? null],
    queryFn: ({ signal }) =>
      http.get('/variants', variantPageSchema, { query: { q, channelId, pageSize: 25 }, signal }),
  })

/** Every variant of these products, on sale or not. */
export const variantsOf = (productIds: ReadonlyArray<number>) =>
  queryOptions({
    queryKey: ['variants', { productIds }],
    queryFn: ({ signal }) =>
      http.get('/variants', variantPageSchema, { query: { productIds, pageSize: 100 }, signal }),
  })

export const productSearch = (q: string) => productsResource.queries.list({ q, pageSize: 25 })
