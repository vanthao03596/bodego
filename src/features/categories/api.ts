import { z } from 'zod'

import { createResource } from '../../lib/crud/resource'
import { m } from '../../lib/text'

const groupSchema = z.object({
  name: z.string(),
  specs: z.array(
    z.object({
      /** Of the spec. */
      id: z.number().int(),
      /** Staff are reminded to fill it in. */
      needed: z.boolean(),
      /** Customers see it first. */
      highlight: z.boolean(),
    }),
  ),
})
/** A part of the template of a category. */
export type SpecGroup = z.infer<typeof groupSchema>

const categorySchema = z.object({
  id: z.number().int(),
  name: z.string(),
  /** The specs that its products have, in the order that customers see them. */
  groups: z.array(groupSchema),
  productCount: z.number().int(),
})
export type Category = z.infer<typeof categorySchema>

export const categoryFormSchema = z.object({
  name: z.string().trim().min(1, m.enter_name()).max(100, m.enter_up_to_100_characters()),
})
type CategoryInput = z.output<typeof categoryFormSchema> & { groups?: Array<SpecGroup> }

export const categoriesResource = createResource<Category, CategoryInput, Partial<CategoryInput>>({
  key: 'categories',
  path: '/categories',
  schema: categorySchema,
})

export const allCategoriesQuery = categoriesResource.queries.list({ pageSize: 100 })
