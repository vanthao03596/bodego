import { z } from 'zod'

import type { BadgeTone } from '../../components/ui'
import { dateText } from '../../lib/date-text'
import { fromLocalInput, toLocalInput } from '../../lib/format'
import { variantColorSchema } from '../colors/api'
import { numberOf, numberText } from '../../lib/numbers'
import { moneyText, optionalMoney, requiredMoney } from '../../lib/money'
import { t } from '../../lib/text'

export const productStatuses = ['draft', 'active', 'archived'] as const
export type ProductStatus = (typeof productStatuses)[number]
export const productStatusLabels: Record<ProductStatus, string> = {
  draft: t('Bản nháp'),
  active: t('Đang bán'),
  archived: t('Đã lưu trữ'),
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

export const optionDisplays = ['buttons', 'dropdown', 'color', 'image'] as const
export type OptionDisplay = (typeof optionDisplays)[number]
export const optionDisplayLabels: Record<OptionDisplay, string> = {
  buttons: t('Nút chữ'),
  dropdown: t('Danh sách thả xuống'),
  color: t('Ô màu'),
  image: t('Ô ảnh'),
}

const optionSchema = z.object({
  name: z.string(),
  display: z.enum(optionDisplays),
  values: z.array(z.string()),
})

export const productSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  handle: z.string(),
  status: z.enum(productStatuses),
  /** HTML, cleaned by the API. */
  description: z.string(),
  images: z.array(imageSchema),
  categoryId: z.number().int().nullable(),
  /** What the shop has in its list of specs. Which field is filled in depends on the type. */
  specs: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      values: z.array(z.object({ id: z.number().int(), name: z.string() })),
      text: z.string().nullable(),
      number: z.number().nullable(),
      yes: z.boolean().nullable(),
    }),
  ),
  /** Specs that only this product has. */
  attributes: z.record(z.string(), z.string()),
  options: z.array(optionSchema),
  variants: z.array(
    z.object({
      id: z.number().int(),
      title: z.string(),
      /** One of the product's images. */
      imageId: z.string().nullable(),
      optionValues: z.array(z.string()),
      price: z.number().int(),
      compareAtPrice: z.number().int().nullable(),
      sku: z.string(),
      /** Left out for people who may not see costs. */
      unitCost: z.number().int().nullable().optional(),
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
  /** Its own image, or else the product's first. */
  imageId: z.string().nullable(),
  /** Of the option that shows as colors, if any. */
  color: variantColorSchema,
})
export type VariantRow = z.infer<typeof variantRowSchema>

/** Products without options have one variant, which the API calls "Default Title". */
export const variantName = (product: string, variant: string | null) =>
  variant && variant !== 'Default Title' ? `${product}, ${variant}` : product

export const variantFormSchema = z.object({
  /** 0 for one that isn't saved yet. */
  id: z.number(),
  imageId: z.string().nullable(),
  optionValues: z.array(z.string()),
  price: requiredMoney,
  compareAtPrice: optionalMoney,
  sku: z.string().trim().max(64, t('Nhập tối đa 64 ký tự.')),
  unitCost: optionalMoney,
  /** The cost was left out when this page loaded, so an empty box doesn't mean that there is none. */
  costHidden: z.boolean(),
  weightG: z.string().transform((text, context) => {
    const grams = Number(text || '0')
    if (!Number.isInteger(grams) || grams < 0 || grams > 10_000_000) {
      context.addIssue({ code: 'custom', message: t('Nhập số gam nguyên.') })
    }
    return grams
  }),
  /** Only for one that isn't saved yet. After that, stock changes on its own page. */
  initialStock: z.string().transform((text, context) => {
    const units = Number(text || '0')
    if (!Number.isInteger(units) || units < 0 || units > 1_000_000) {
      context.addIssue({ code: 'custom', message: t('Nhập số lượng.') })
    }
    return units
  }),
  tracked: z.boolean(),
  requiresShipping: z.boolean(),
  taxable: z.boolean(),
  oversell: z.boolean(),
})
export type VariantForm = z.input<typeof variantFormSchema>

/** What is left out stays as it is. */
const withoutHiddenCost = ({
  costHidden,
  unitCost,
  ...variant
}: z.output<typeof variantFormSchema>): Omit<
  z.output<typeof variantFormSchema>,
  'costHidden' | 'unitCost'
> & { unitCost?: number | null } =>
  costHidden && unitCost === null ? variant : { ...variant, unitCost }

const specFormSchema = z
  .object({
    /** Of the spec. */
    id: z.number(),
    valueIds: z.array(z.number()),
    text: z.string().trim().max(2000, t('Nhập tối đa 2.000 ký tự.')),
    number: z.string(),
    yes: z.enum(['', 'yes', 'no']),
  })
  .transform(({ number: typed, yes, ...spec }, context) => {
    const number = numberOf('percent', typed)
    if (number === null && typed.trim()) {
      context.addIssue({ code: 'custom', path: ['number'], message: t('Nhập một số.') })
    }
    return {
      ...spec,
      ...(number !== null && { number }),
      ...(yes && { yes: yes === 'yes' }),
    }
  })
/** One that is filled in. */
export type SpecForm = z.input<typeof specFormSchema>

export const blankSpec = (id: number): SpecForm => ({
  id,
  valueIds: [],
  text: '',
  number: '',
  yes: '',
})
export const isBlankSpec = ({ valueIds, text, number, yes }: SpecForm) =>
  valueIds.length === 0 && !text.trim() && !number && !yes

export const handlePattern = /^[a-z0-9]+(-[a-z0-9]+)*$/
export const handleField = z
  .string()
  .trim()
  .max(200, t('Nhập tối đa 200 ký tự.'))
  .regex(handlePattern, t('Chỉ dùng chữ thường không dấu, số và dấu gạch ngang đơn.'))

export const productFormSchema = z.object({
  title: z.string().trim().min(1, t('Nhập tên.')).max(200, t('Nhập tối đa 200 ký tự.')),
  handle: handleField,
  status: z.enum(productStatuses),
  description: z.string().max(50_000, t('Nội dung quá dài.')),
  images: z.array(imageSchema),
  specs: z.array(specFormSchema),
  attributes: z
    .array(z.object({ name: z.string().trim(), value: z.string().trim() }))
    .transform((rows, context) => {
      const filled = rows.filter(({ name, value }) => name || value)
      const names = filled.map(({ name }) => name)
      if (names.includes('') || new Set(names).size < names.length) {
        context.addIssue({ code: 'custom', message: t('Mỗi thông số cần một tên riêng.') })
      }
      return Object.fromEntries(filled.map(({ name, value }) => [name, value]))
    }),
  categoryId: z.number().nullable(),
  channels: z.array(
    z.object({
      channelId: z.number(),
      /** In the shop's time; empty means now, or since whenever it was. */
      publishAt: dateText().transform((text) => (text ? fromLocalInput(text).toISOString() : null)),
    }),
  ),
  options: z.array(
    z.object({
      name: z.string().trim().min(1, t('Nhập tên.')).max(50, t('Nhập tối đa 50 ký tự.')),
      display: z.enum(optionDisplays),
      values: z.array(z.string().trim().min(1, t('Nhập giá trị.'))),
    }),
  ),
  variants: z
    .array(variantFormSchema.transform(withoutHiddenCost))
    .min(1, t('Sản phẩm cần ít nhất một biến thể.')),
})
export type ProductForm = z.input<typeof productFormSchema>
export type ProductInput = z.output<typeof productFormSchema>

export const blankVariant: VariantForm = {
  id: 0,
  imageId: null,
  optionValues: [],
  price: '',
  compareAtPrice: '',
  sku: '',
  unitCost: '',
  costHidden: false,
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
    specs: product.specs
      .map(({ id, values, text, number, yes }) => ({
        id,
        valueIds: values.map((value) => value.id),
        text: text ?? '',
        number: numberText('percent', number),
        yes: yes === null ? ('' as const) : yes ? ('yes' as const) : ('no' as const),
      }))
      .toSorted((a, b) => a.id - b.id),
    attributes: Object.entries(product.attributes).map(([name, value]) => ({ name, value })),
    categoryId: product.categoryId,
    channels: product.channels.map(({ channelId, publishAt }) => ({
      channelId,
      publishAt: Date.parse(publishAt) > Date.now() ? toLocalInput(publishAt) : '',
    })),
    options: product.options,
    variants: product.variants.map((variant) => ({
      id: variant.id,
      imageId: variant.imageId,
      optionValues: variant.optionValues,
      price: moneyText(variant.price),
      compareAtPrice: moneyText(variant.compareAtPrice),
      sku: variant.sku,
      unitCost: moneyText(variant.unitCost ?? null),
      costHidden: variant.unitCost === undefined,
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
