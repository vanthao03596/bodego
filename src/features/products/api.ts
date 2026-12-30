import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { pageSchema } from '../../lib/api/types'
import { fetchAll } from '../../lib/crud/fetch-all'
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

export const sheetColumns = [
  'title',
  'category',
  'option1',
  'value1',
  'option2',
  'value2',
  'option3',
  'value3',
  'sku',
  'price',
  'compareAtPrice',
  'unitCost',
  'stock',
  'weightG',
  'description',
] as const
export type SheetColumn = (typeof sheetColumns)[number]

/** A line of a file with new products: one variant. Everything is text, and what's empty is left out. */
export type SheetRow = { line: number } & Partial<Record<SheetColumn, string>>

const importResultSchema = z.object({
  products: z.number().int(),
  variants: z.number().int(),
  /** Units, of all variants. */
  stock: z.number().int(),
  /** The first of them. */
  items: z.array(
    z.object({
      line: z.number().int(),
      title: z.string(),
      category: z.string(),
      options: z.array(z.object({ name: z.string(), values: z.array(z.string()) })),
      variants: z.number().int(),
      minPrice: z.number().int(),
      maxPrice: z.number().int(),
      stock: z.number().int(),
    }),
  ),
  /** Left out because the shop has a product with that name, and the first of those names. */
  existing: z.number().int(),
  existingTitles: z.array(z.string()),
  /** How many products are left out because of a problem. */
  skipped: z.number().int(),
  /** The first of them. */
  problems: z.array(
    z.object({ line: z.number().int(), column: z.enum(sheetColumns), message: z.string() }),
  ),
  problemCount: z.number().int(),
  newCategories: z.array(z.string()),
})
export type ImportResult = z.infer<typeof importResultSchema>

interface ProductSheet {
  rows: Array<SheetRow>
  status: 'draft' | 'active'
  channelIds: Array<number>
  /** Where the stock is. */
  locationId?: number
  /** Adds the categories that the shop doesn't have yet. Without it, their products have none. */
  addCategories: boolean
}

const sendProducts = (body: ProductSheet & { preview: boolean }) =>
  http.post('/products/import', importResultSchema, { body })

export const previewImport = () =>
  mutationOptions({
    mutationFn: (sheet: ProductSheet) => sendProducts({ ...sheet, preview: true }),
  })

/** Adds the products that have no problem. */
export const importProducts = () =>
  mutationOptions({
    mutationFn: (sheet: ProductSheet) => sendProducts({ ...sheet, preview: false }),
    onSuccess: (_result, _sheet, _onMutateResult, { client }) =>
      productsResource.invalidate(client),
  })

/** Stores an image, made smaller first. One that nothing saved uses is deleted after a day. */
export async function uploadImage(file: File, path = '/images') {
  const body = await resizeImage(file)
  return http.post(path, z.object({ id: z.string() }), { body })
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
      fetchAll((query) => http.get('/variants', variantPageSchema, { query, signal }), {
        productIds,
      }),
  })

export const productSearch = (q: string) => productsResource.queries.list({ q, pageSize: 25 })
