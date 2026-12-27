import { z } from 'zod'

import { createResource } from '../../lib/crud/resource'

export const specTypes = ['choice', 'choices', 'text', 'number', 'boolean'] as const
export type SpecType = (typeof specTypes)[number]
export const specTypeLabels: Record<SpecType, string> = {
  choice: 'Chọn một giá trị',
  choices: 'Chọn nhiều giá trị',
  text: 'Chữ tự nhập',
  number: 'Số',
  boolean: 'Có hoặc không',
}
export const hasValues = (type: SpecType) => type === 'choice' || type === 'choices'

const specSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  type: z.enum(specTypes),
  /** Of a number, such as GB. */
  unit: z.string().nullable(),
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
    name: z.string().trim().min(1, 'Nhập tên.').max(100, 'Nhập tối đa 100 ký tự.'),
    type: z.enum(specTypes),
    unit: z.string().trim().max(20, 'Nhập tối đa 20 ký tự.'),
    values: z.array(z.object({ id: z.number(), name: z.string() })),
    /** What's in the box for new values. It counts even if nobody pressed Enter. */
    more: z.string(),
  })
  .transform(({ name, type, unit, values, more }) => ({
    name,
    type,
    unit: type === 'number' && unit ? unit : null,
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
