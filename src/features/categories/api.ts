import { z } from 'zod'

import { createResource } from '../../lib/crud/resource'

const categorySchema = z.object({
  id: z.number().int(),
  name: z.string(),
  productCount: z.number().int(),
})
export type Category = z.infer<typeof categorySchema>

export const categoryFormSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(100, 'Keep it under 100 characters.'),
})
type CategoryInput = z.output<typeof categoryFormSchema>

export const categoriesResource = createResource<Category, CategoryInput, Partial<CategoryInput>>({
  key: 'categories',
  path: '/categories',
  schema: categorySchema,
})

export const allCategoriesQuery = categoriesResource.queries.list({ pageSize: 100 })
