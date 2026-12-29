import { mutationOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { createResource } from '../../lib/crud/resource'
import { m } from '../../lib/text'

export const specTypes = ['choice', 'choices', 'text', 'number', 'boolean'] as const
export type SpecType = (typeof specTypes)[number]
export const specTypeLabels: Record<SpecType, string> = {
  choice: m.specs_choose_one_value(),
  choices: m.specs_choose_several_values(),
  text: m.specs_free_text(),
  number: m.number(),
  boolean: m.yes_or_no(),
}
export const hasValues = (type: SpecType) => type === 'choice' || type === 'choices'

/** Whether customers can filter by such a spec: by a text there would be too many ways to write it. */
export const canFilter = (type: SpecType) => hasValues(type) || type === 'boolean'

const specSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  type: z.enum(specTypes),
  /** Of a number, such as GB. */
  unit: z.string().nullable(),
  /** Whether customers can filter products by it. */
  filter: z.boolean(),
  /** What there is to choose from, in order. */
  values: z.array(z.object({ id: z.number().int(), name: z.string() })),
  productCount: z.number().int(),
})
export type Spec = z.infer<typeof specSchema>

/** "Cotton; Linen" as separate values. Not at commas: an address is one value. */
const splitValues = (text: string) => [
  ...new Set(
    text
      .split(/[;\n\t]/)
      .map((value) => value.trim())
      .filter(Boolean),
  ),
]

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** The values with the new ones in `text` after them. */
export const addValues = <T extends { id: number; name: string }>(
  values: ReadonlyArray<T>,
  text: string,
): Array<T | { id: number; name: string }> => [
  ...values,
  ...splitValues(text)
    .filter((name) => !values.some((value) => sameName(value.name, name)))
    .map((name) => ({ id: 0, name })),
]

export const specFormSchema = z
  .object({
    name: z.string().trim().min(1, m.enter_name()).max(100, m.enter_up_to_100_characters()),
    type: z.enum(specTypes),
    unit: z.string().trim().max(20, m.specs_enter_up_to_20_characters()),
    filter: z.boolean(),
    values: z.array(z.object({ id: z.number(), name: z.string() })),
    /** What's in the box for new values. It counts even if nobody pressed Enter. */
    more: z.string(),
  })
  .transform(({ name, type, unit, filter, values, more }) => ({
    name,
    type,
    unit: type === 'number' && unit ? unit : null,
    filter: canFilter(type) && filter,
    values: hasValues(type) ? addValues(values, more) : [],
  }))
type SpecInput = z.output<typeof specFormSchema>

export const specsResource = createResource<Spec, SpecInput, Partial<SpecInput>>({
  key: 'specs',
  path: '/specs',
  schema: specSchema,
})

/** All of them, whatever the page size. */
export const allSpecsQuery = specsResource.queries.list({ pageSize: 100 })

/** What a column or box for it is called. */
export const specLabel = ({ name, unit }: Pick<Spec, 'name' | 'unit'>) =>
  unit ? `${name} (${unit})` : name

const sheetRowsSchema = z.object({
  items: z.array(
    z.object({
      id: z.number().int(),
      title: z.string(),
      category: z.string().nullable(),
      specs: z.array(
        z.object({
          id: z.number().int(),
          values: z.array(z.object({ name: z.string() })),
          text: z.string().nullable(),
          number: z.number().nullable(),
          yes: z.boolean().nullable(),
        }),
      ),
    }),
  ),
})
export type SheetRow = z.infer<typeof sheetRowsSchema>['items'][number]

/** The products with their specs, for a file. Needs the permission to export, and is logged. */
export const getSheetRows = (categoryId: number | null) =>
  http.get('/products/specs', sheetRowsSchema, { query: { categoryId } })

const sheetResultSchema = z.object({
  /** How many products have something different, and how many cells of them. */
  products: z.number().int(),
  cells: z.number().int(),
  /** The first of them. */
  changes: z.array(
    z.object({
      line: z.number().int(),
      title: z.string(),
      spec: z.string(),
      from: z.string(),
      to: z.string(),
    }),
  ),
  /** How many rows and cells can't be used. Not the ones with new values. */
  skipped: z.number().int(),
  problems: z.array(z.object({ line: z.number().int(), spec: z.string(), message: z.string() })),
  newValues: z.array(z.object({ spec: z.string(), names: z.array(z.string()) })),
})
export type SheetResult = z.infer<typeof sheetResultSchema>

/** What staff filled in: a text for each spec of each product. */
export interface FilledSheet {
  specIds: Array<number>
  rows: Array<{ line: number; productId: number; title: string; cells: Array<string> }>
}
interface SheetOptions {
  /** Adds the values that a spec doesn't have yet. Without it, their cells are left out. */
  addValues: boolean
  /** An empty cell takes the spec away. */
  clear: boolean
}

const sendSheet = (body: FilledSheet & SheetOptions & { preview: boolean }) =>
  http.post('/products/specs', sheetResultSchema, { body })

export const previewSheet = () =>
  mutationOptions({
    mutationFn: (sheet: FilledSheet & SheetOptions) => sendSheet({ ...sheet, preview: true }),
  })

export const saveSheet = () =>
  mutationOptions({
    mutationFn: (sheet: FilledSheet & SheetOptions) => sendSheet({ ...sheet, preview: false }),
    onSuccess: (_result, _sheet, _onMutateResult, { client }) => specsResource.invalidate(client),
  })
