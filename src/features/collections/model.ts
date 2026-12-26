import { z } from 'zod'

import { moneyText, parseMoney } from '../../lib/money'
import { handleField, productStatuses } from '../products/model'

export const collectionSortKeys = ['title', 'productCount'] as const
export type CollectionSortKey = (typeof collectionSortKeys)[number]

export const collectionRowSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  handle: z.string(),
  conditionCount: z.number().int(),
  productCount: z.number().int(),
})
export type CollectionRow = z.infer<typeof collectionRowSchema>

export const matchTypes = ['all', 'any'] as const
export const matchTypeLabels = {
  all: 'All conditions are true',
  any: 'At least one condition is true',
}

const productRefSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  status: z.enum(productStatuses),
})
export type ProductRef = z.infer<typeof productRefSchema>

const conditionSchema = z.object({
  field: z.enum(['price', 'title', 'category', 'attribute']),
  attributeKey: z.string().nullable(),
  relation: z.enum(['gt', 'lt', 'eq', 'contains']),
  value: z.string(),
})

export const collectionSchema = z.object({
  id: z.number().int(),
  title: z.string(),
  handle: z.string(),
  matchType: z.enum(matchTypes),
  rebuiltAt: z.string().nullable(),
  conditions: z.array(conditionSchema),
  included: z.array(productRefSchema),
  excluded: z.array(productRefSchema),
  /** The result, at most 200 products; `total` counts all of them. */
  products: z.array(productRefSchema),
  total: z.number().int(),
})
export type Collection = z.infer<typeof collectionSchema>

export const conditionFields = ['title', 'price', 'attribute', 'category'] as const
export type ConditionField = (typeof conditionFields)[number]
export const conditionFieldLabels: Record<ConditionField, string> = {
  title: 'Title',
  price: 'Price',
  attribute: 'Detail',
  category: 'Category',
}

/** Which comparisons make sense for each field. */
export const relationsOf = {
  title: ['contains', 'eq'],
  price: ['gt', 'lt', 'eq'],
  attribute: ['eq', 'contains'],
  category: ['eq'],
} as const satisfies Record<ConditionField, ReadonlyArray<string>>

export const relationLabels = {
  contains: 'contains',
  eq: 'is',
  gt: 'is more than',
  lt: 'is less than',
}

const conditionFormSchema = conditionSchema
  .extend({ attributeKey: z.string().trim(), value: z.string().trim().min(1, 'Enter a value.') })
  .transform((condition, context) => {
    let { value } = condition
    if (condition.field === 'attribute' && condition.attributeKey === '') {
      context.addIssue({ code: 'custom', path: ['attributeKey'], message: 'Enter a name.' })
    }
    if (condition.field === 'price') {
      const amount = parseMoney(value)
      if (Number.isNaN(amount)) {
        context.addIssue({ code: 'custom', path: ['value'], message: 'Enter an amount.' })
      }
      value = String(amount)
    }
    return {
      ...condition,
      value,
      attributeKey: condition.field === 'attribute' ? condition.attributeKey : null,
    }
  })

export const collectionFormSchema = z.object({
  title: z.string().trim().min(1, 'Enter a title.').max(200, 'Keep it under 200 characters.'),
  handle: handleField,
  matchType: z.enum(matchTypes),
  conditions: z.array(conditionFormSchema),
  included: z.array(productRefSchema),
  excluded: z.array(productRefSchema),
  /** The products it had when it was opened, to put in order. */
  products: z.array(productRefSchema),
})
export type CollectionForm = z.input<typeof collectionFormSchema>
type CollectionOutput = z.output<typeof collectionFormSchema>

/** What the API takes: ids instead of products. */
export type CollectionInput = Omit<CollectionOutput, 'included' | 'excluded' | 'products'> & {
  includedIds: Array<number>
  excludedIds: Array<number>
  order: Array<number>
}

export function toCollectionInput(output: CollectionOutput): CollectionInput
export function toCollectionInput(output: Partial<CollectionOutput>): Partial<CollectionInput>
export function toCollectionInput({
  included,
  excluded,
  products,
  ...rest
}: Partial<CollectionOutput>) {
  return {
    ...rest,
    ...(included && { includedIds: included.map(({ id }) => id) }),
    ...(excluded && { excludedIds: excluded.map(({ id }) => id) }),
    ...(products && { order: products.map(({ id }) => id) }),
  }
}

export function toCollectionForm(collection: Collection): CollectionForm {
  return {
    title: collection.title,
    handle: collection.handle,
    matchType: collection.matchType,
    conditions: collection.conditions.map((condition) => ({
      ...condition,
      attributeKey: condition.attributeKey ?? '',
      value: condition.field === 'price' ? moneyText(Number(condition.value)) : condition.value,
    })),
    included: collection.included,
    excluded: collection.excluded,
    products: collection.products,
  }
}
