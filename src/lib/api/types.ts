import { z } from 'zod'

export type Id = string | number

export const sortDirections = ['asc', 'desc'] as const
export type SortDirection = (typeof sortDirections)[number]

export type QueryValue = string | number | boolean | null | undefined

/** Query string parameters. Empty values are left out; arrays repeat the key. */
export type QueryParams = { readonly [key: string]: QueryValue | ReadonlyArray<string | number> }

/** One page of a list endpoint. Adapt `pageSchema` if your backend uses another shape. */
export interface Page<T> {
  items: Array<T>
  total: number
  page: number
  pageSize: number
  pageCount: number
}

export function pageSchema<T>(item: z.ZodType<T>): z.ZodType<Page<T>> {
  return z.object({
    items: z.array(item),
    total: z.number().int().min(0),
    page: z.number().int().min(1),
    pageSize: z.number().int().min(1),
    pageCount: z.number().int().min(0),
  })
}
