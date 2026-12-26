import { queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { pageSchema } from '../../lib/api/types'
import { createResource } from '../../lib/crud/resource'
import { resizeImage } from '../../lib/resize-image'
import { productRowSchema, productSchema, variantRowSchema } from './model'
import type { Product, ProductInput, ProductRow } from './model'

export const productsResource = createResource<
  Product,
  ProductInput,
  Partial<ProductInput>,
  ProductRow
>({ key: 'products', path: '/products', schema: productSchema, row: productRowSchema })

/** Stores an image, made smaller first. One that no saved product uses is deleted after a day. */
export async function uploadImage(file: File) {
  const body = await resizeImage(file)
  return http.post('/images', z.object({ id: z.string() }), { body })
}

const variantPageSchema = pageSchema(variantRowSchema)

export const variantSearch = (q: string) =>
  queryOptions({
    queryKey: ['variants', q],
    queryFn: ({ signal }) =>
      http.get('/variants', variantPageSchema, { query: { q, pageSize: 25 }, signal }),
  })

export const productSearch = (q: string) => productsResource.queries.list({ q, pageSize: 25 })
