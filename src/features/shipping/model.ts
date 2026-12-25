import { z } from 'zod'

import {
  formatMoney,
  moneyText,
  optionalMoney,
  optionalWhole,
  parseMoney,
  wholeText,
} from '../../lib/money'

export const rateBases = ['flat', 'weight', 'subtotal'] as const
export type RateBasis = (typeof rateBases)[number]
export const rateBasisLabels: Record<RateBasis, string> = {
  flat: 'One price',
  weight: 'By weight',
  subtotal: 'By value of the goods',
}

const regionSchema = z.object({ country: z.string(), city: z.string() })

export const zoneSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  regions: z.array(regionSchema),
  methods: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      active: z.boolean(),
      rateBasis: z.enum(rateBases),
      freeFrom: z.number().int().nullable(),
      minDays: z.number().int().nullable(),
      maxDays: z.number().int().nullable(),
      /** A null price means: not delivered from this value on. */
      rates: z.array(z.object({ fromValue: z.number().int(), price: z.number().int().nullable() })),
    }),
  ),
})
export type Zone = z.infer<typeof zoneSchema>

export const describeRegions = (zone: Zone) =>
  zone.regions
    .map(({ country, city }) =>
      country === '*' ? 'Everywhere else' : city === '*' ? country : `${city} (${country})`,
    )
    .join(', ') || 'Nowhere yet'

export function describeMethod(method: Zone['methods'][number]) {
  const prices = method.rates.flatMap(({ price }) => (price === null ? [] : [price]))
  const low = Math.min(...prices)
  const high = Math.max(...prices)
  const price =
    prices.length === 0
      ? 'no price'
      : low === high
        ? formatMoney(low)
        : `${formatMoney(low)} to ${formatMoney(high)}`
  return `${method.name}: ${price}${method.active ? '' : ' (off)'}`
}

const methodFormSchema = z
  .object({
    /** 0 for one that isn't saved yet. */
    id: z.number(),
    name: z.string().trim().min(1, 'Enter a name.').max(100, 'Keep it under 100 characters.'),
    active: z.boolean(),
    rateBasis: z.enum(rateBases),
    freeFrom: optionalMoney,
    minDays: optionalWhole(0),
    maxDays: optionalWhole(0),
    rates: z.array(z.object({ fromValue: z.string(), price: optionalMoney })).min(1),
  })
  .transform((method, context) => {
    const { minDays, maxDays, rateBasis } = method
    if (minDays !== null && maxDays !== null && maxDays < minDays) {
      context.addIssue({
        code: 'custom',
        path: ['maxDays'],
        message: 'Enter at least the shortest time.',
      })
    }
    // One price is one step that starts at zero.
    const rows = rateBasis === 'flat' ? method.rates.slice(0, 1) : method.rates
    const rates = rows.map(({ fromValue, price }, index) => {
      if (index === 0) {
        if (price === null) {
          context.addIssue({
            code: 'custom',
            path: ['rates', 0, 'price'],
            message: 'Enter a price, or 0 for free.',
          })
        }
        return { fromValue: 0, price }
      }
      const from = rateBasis === 'subtotal' ? parseMoney(fromValue) : Number(fromValue || NaN)
      if (!Number.isInteger(from) || from <= 0) {
        context.addIssue({
          code: 'custom',
          path: ['rates', index, 'fromValue'],
          message: 'Enter where this price starts.',
        })
      }
      return { fromValue: from, price }
    })
    return { ...method, rates }
  })

export const zoneFormSchema = z.object({
  name: z.string().trim().min(1, 'Enter a name.').max(100, 'Keep it under 100 characters.'),
  regions: z.array(
    z
      .object({
        country: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^([A-Z]{2}|\*)$/, 'Use a code such as VN, or * for everywhere else.'),
        city: z.string().trim().max(100, 'Keep it under 100 characters.'),
      })
      .transform(({ country, city }) => ({ country, city: country === '*' ? '*' : city || '*' })),
  ),
  methods: z.array(methodFormSchema),
})
export type ZoneForm = z.input<typeof zoneFormSchema>
export type ZoneInput = z.output<typeof zoneFormSchema>

export const blankMethod: ZoneForm['methods'][number] = {
  id: 0,
  name: '',
  active: true,
  rateBasis: 'flat',
  freeFrom: '',
  minDays: '',
  maxDays: '',
  rates: [{ fromValue: '0', price: '' }],
}

export const toZoneForm = (zone: Zone): ZoneForm => ({
  name: zone.name,
  regions: zone.regions.map(({ country, city }) => ({ country, city: city === '*' ? '' : city })),
  methods: zone.methods.map((method) => ({
    id: method.id,
    name: method.name,
    active: method.active,
    rateBasis: method.rateBasis,
    freeFrom: moneyText(method.freeFrom),
    minDays: wholeText(method.minDays),
    maxDays: wholeText(method.maxDays),
    rates: method.rates.map(({ fromValue, price }) => ({
      fromValue: method.rateBasis === 'subtotal' ? moneyText(fromValue) : String(fromValue),
      price: moneyText(price),
    })),
  })),
})
