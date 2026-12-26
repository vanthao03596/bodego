import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { toLocalInput } from '../../lib/format'
import { moneyText, optionalMoney, requiredMoney } from '../../lib/money'

export const productStatuses = ['draft', 'active', 'archived'] as const
export type ProductStatus = (typeof productStatuses)[number]
export const productStatusLabels: Record<ProductStatus, string> = {
  draft: 'Draft',
  active: 'Active',
  archived: 'Archived',
}
export const productStatusTones: Record<ProductStatus, BadgeTone> = {
  draft: 'gray',
  active: 'green',
  archived: 'amber',
}

export const productSortKeys = ['title', 'price', 'available', 'id'] as const
export type ProductSortKey = (typeof productSortKeys)[number]

/** A product in the list. */
export const productRowSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  handle: z.string(),
  status: z.enum(productStatuses),
  category: z.string().nullable(),
  variantCount: z.number().int(),
  minPrice: z.number().int().nullable(),
  maxPrice: z.number().int().nullable(),
  /** Null when no variant tracks its stock. */
  available: z.number().int().nullable(),
  /** The main image. */
  imageId: z.string().nullable(),
})
export type ProductRow = z.infer<typeof productRowSchema>

const imageSchema = z.object({ id: z.string(), alt: z.string() })
export type ProductImage = z.infer<typeof imageSchema>
export const imageUrl = (id: string) => `/images/${id}`

const optionSchema = z.object({ name: z.string(), values: z.array(z.string()) })

export const productSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  handle: z.string(),
  status: z.enum(productStatuses),
  /** HTML, cleaned by the API. */
  description: z.string(),
  images: z.array(imageSchema),
  categoryId: z.number().int().nullable(),
  attributes: z.record(z.string(), z.string()),
  options: z.array(optionSchema),
  variants: z.array(
    z.object({
      id: z.number().int(),
      title: z.string(),
      optionValues: z.array(z.string()),
      price: z.number().int(),
      compareAtPrice: z.number().int().nullable(),
      sku: z.string(),
      unitCost: z.number().int().nullable(),
      weightG: z.number().int(),
      tracked: z.boolean(),
      requiresShipping: z.boolean(),
      taxable: z.boolean(),
      oversell: z.boolean(),
      inventoryItemId: z.number().int(),
      available: z.number().int(),
    }),
  ),
  /** Where it's sold, and from when. */
  channels: z.array(z.object({ channelId: z.number().int(), publishAt: z.string() })),
})
export type Product = z.infer<typeof productSchema>

/** A variant that can be sold, as the order form finds it. */
export const variantRowSchema = z.object({
  id: z.number().int(),
  productId: z.number().int(),
  productTitle: z.string(),
  title: z.string(),
  sku: z.string(),
  price: z.number().int(),
  tracked: z.boolean(),
  available: z.number().int(),
})
export type VariantRow = z.infer<typeof variantRowSchema>

/** Products without options have one variant, which the API calls "Default Title". */
export const variantName = (product: string, variant: string | null) =>
  variant && variant !== 'Default Title' ? `${product}, ${variant}` : product

const variantFormSchema = z.object({
  /** 0 for one that isn't saved yet. */
  id: z.number(),
  optionValues: z.array(z.string()),
  price: requiredMoney,
  compareAtPrice: optionalMoney,
  sku: z.string().trim().max(64, 'Keep it under 64 characters.'),
  unitCost: optionalMoney,
  weightG: z.string().transform((text, context) => {
    const grams = Number(text || '0')
    if (!Number.isInteger(grams) || grams < 0 || grams > 10_000_000) {
      context.addIssue({ code: 'custom', message: 'Enter whole grams.' })
    }
    return grams
  }),
  /** Only for one that isn't saved yet. After that, stock changes on its own page. */
  initialStock: z.string().transform((text, context) => {
    const units = Number(text || '0')
    if (!Number.isInteger(units) || units < 0 || units > 1_000_000) {
      context.addIssue({ code: 'custom', message: 'Enter how many.' })
    }
    return units
  }),
  tracked: z.boolean(),
  requiresShipping: z.boolean(),
  taxable: z.boolean(),
  oversell: z.boolean(),
})
export type VariantForm = z.input<typeof variantFormSchema>

export const handlePattern = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const handleField = z
  .string()
  .trim()
  .max(200, 'Keep it under 200 characters.')
  .regex(handlePattern, 'Use lowercase letters, numbers and single dashes.')

export const productFormSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title.').max(200, 'Keep it under 200 characters.'),
  handle: handleField,
  status: z.enum(productStatuses),
  description: z.string().max(50_000, 'This text is too long.'),
  images: z.array(imageSchema),
  attributes: z
    .array(z.object({ name: z.string().trim(), value: z.string().trim() }))
    .transform((rows, context) => {
      const filled = rows.filter(({ name, value }) => name || value)
      const names = filled.map(({ name }) => name)
      if (names.includes('') || new Set(names).size < names.length) {
        context.addIssue({ code: 'custom', message: 'Give every detail its own name.' })
      }
      return Object.fromEntries(filled.map(({ name, value }) => [name, value]))
    }),
  categoryId: z.number().nullable(),
  channels: z.array(
    z.object({
      channelId: z.number(),
      /** Local time; empty means now, or since whenever it was. */
      publishAt: z.string().transform((text) => (text ? new Date(text).toISOString() : null)),
    }),
  ),
  options: z.array(
    z.object({
      name: z.string().trim().min(1, 'Enter a name.').max(50, 'Keep it under 50 characters.'),
      values: z.array(z.string().trim().min(1, 'Enter a value.')),
    }),
  ),
  variants: z.array(variantFormSchema).min(1, 'A product needs at least one variant.'),
})
export type ProductForm = z.input<typeof productFormSchema>
export type ProductInput = z.output<typeof productFormSchema>

export const blankVariant: VariantForm = {
  id: 0,
  optionValues: [],
  price: '',
  compareAtPrice: '',
  sku: '',
  unitCost: '',
  weightG: '0',
  initialStock: '',
  tracked: true,
  requiresShipping: true,
  taxable: true,
  oversell: false,
}

export function toProductForm(product: Product): ProductForm {
  return {
    title: product.title,
    handle: product.handle,
    status: product.status,
    description: product.description,
    images: product.images,
    attributes: Object.entries(product.attributes).map(([name, value]) => ({ name, value })),
    categoryId: product.categoryId,
    channels: product.channels.map(({ channelId, publishAt }) => ({
      channelId,
      publishAt: Date.parse(publishAt) > Date.now() ? toLocalInput(publishAt) : '',
    })),
    options: product.options,
    variants: product.variants.map((variant) => ({
      id: variant.id,
      optionValues: variant.optionValues,
      price: moneyText(variant.price),
      compareAtPrice: moneyText(variant.compareAtPrice),
      sku: variant.sku,
      unitCost: moneyText(variant.unitCost),
      weightG: String(variant.weightG),
      initialStock: '',
      tracked: variant.tracked,
      requiresShipping: variant.requiresShipping,
      taxable: variant.taxable,
      oversell: variant.oversell,
    })),
  }
}

/** "Áo thun Tết" becomes "ao-thun-tet". */
export function toHandle(title: string) {
  return title
    .normalize('NFD')
    .replaceAll(/\p{Diacritic}/gu, '')
    .replaceAll(/[đĐ]/g, 'd')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 200)
}
