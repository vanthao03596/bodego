import { useSuspenseQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { createResource } from '../../lib/crud/resource'
import { m } from '../../lib/text'

const paintSchema = z.object({
  hex: z.string(),
  /** The other half of a two-colored one. */
  hex2: z.string().nullable(),
})
/** What a color looks like. */
export type Paint = z.infer<typeof paintSchema>
export const variantColorSchema = paintSchema.nullable()

const colorSchema = paintSchema.extend({ id: z.number().int(), name: z.string() })
export type Color = z.infer<typeof colorSchema>

export const colorFormSchema = z
  .object({
    name: z.string().trim().min(1, m.enter_name()).max(100, m.enter_up_to_100_characters()),
    hex: z.string(),
    two: z.boolean(),
    hex2: z.string(),
  })
  .transform(({ two, hex2, ...color }) => ({ ...color, hex2: two ? hex2 : null }))
type ColorInput = z.output<typeof colorFormSchema>

export const colorsResource = createResource<Color, ColorInput, Partial<ColorInput>>({
  key: 'colors',
  path: '/colors',
  schema: colorSchema,
})

/** All of them, whatever the page size. */
export const allColorsQuery = colorsResource.queries.list({ pageSize: 100 })

/** The same as `color_key` in the database: how a value finds its color. */
const colorKey = (name: string) => name.trim().normalize('NFC').toLowerCase()

/** Finds the color that the shop has for an option value. The route loads `allColorsQuery`. */
export function useColorOf() {
  const { data } = useSuspenseQuery(allColorsQuery)
  const colors = new Map(data.items.map((color) => [colorKey(color.name), color]))
  return (name: string) => colors.get(colorKey(name)) ?? null
}
