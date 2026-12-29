import { z } from 'zod'

import { createSettings } from '../../lib/crud/settings'
import { countryInText } from '../../lib/format'
import { percentText, rateOf } from '../../lib/numbers'
import { applyRegion } from '../../lib/region'
import { regionQuery } from '../regional/api'
import type { Country } from '../regional/api'
import { m } from '../../lib/text'

const taxSettingsSchema = z.object({
  /** What customers and staff read, such as VAT. */
  taxName: z.string(),
  /** Of sales, in hundredths of a percent: 8.875% is 887.5. 0 is no tax. */
  rateBps: z.number(),
  /** Categories that are taxed at another rate than the rest. */
  categoryRates: z.array(z.object({ id: z.number().int(), name: z.string(), rateBps: z.number() })),
  /** The prices of products and delivery include it. If not, it's added to the products. */
  salesIncluded: z.boolean(),
  /** What a new purchase order starts with. */
  purchaseIncluded: z.boolean(),
  purchaseInCost: z.boolean(),
})
export type TaxSettings = z.infer<typeof taxSettingsSchema>

export const taxModes = ['included', 'added', 'none'] as const
export type TaxMode = (typeof taxModes)[number]

type TaxInput = Omit<TaxSettings, 'categoryRates'> & {
  categoryRates: Array<{ id: number; rateBps: number }>
}

export const taxFormSchema = z
  .object({
    mode: z.enum(taxModes),
    taxName: z.string().trim(),
    rate: z.string(),
    categoryRates: z.array(z.object({ category: z.number().nullable(), rate: z.string() })),
    purchaseIncluded: z.boolean(),
    purchaseInCost: z.boolean(),
  })
  .superRefine(({ mode, taxName, rate, categoryRates }, context) => {
    if (mode === 'none') return
    const wrong = (path: Array<string | number>, message: string) =>
      context.addIssue({ code: 'custom', path, message })
    if (taxName === '') wrong(['taxName'], m.taxes_enter_name_of_tax())
    if (taxName.length > 30) wrong(['taxName'], m.enter_up_to_characters({ max: 30 }))
    const bps = rateOf(rate)
    if (bps <= 0 || bps > 10_000) wrong(['rate'], m.taxes_enter_tax_rate_above_0())
    categoryRates.forEach((one, index) => {
      const at = (field: string) => ['categoryRates', index, field]
      if (one.category === null) wrong(at('category'), m.taxes_choose_category())
      else if (categoryRates.findIndex(({ category }) => category === one.category) < index) {
        wrong(at('category'), m.taxes_this_category_is_already_above())
      }
      if (one.rate === '' || rateOf(one.rate) > 10_000) {
        wrong(at('rate'), m.enter_0_to_100())
      }
    })
  })
  .transform(({ mode, taxName, rate, categoryRates, ...purchases }): TaxInput => ({
    // The boxes are gone without tax. The name stays for when there is some again.
    taxName: taxName || 'VAT',
    rateBps: mode === 'none' ? 0 : rateOf(rate),
    categoryRates:
      mode === 'none'
        ? []
        : categoryRates.flatMap(({ category, rate: own }) =>
            category === null ? [] : [{ id: category, rateBps: rateOf(own) }],
          ),
    salesIncluded: mode !== 'added',
    ...purchases,
  }))
export type TaxForm = z.input<typeof taxFormSchema>

export const toTaxForm = ({
  rateBps,
  salesIncluded,
  categoryRates,
  ...rest
}: TaxSettings): TaxForm => ({
  mode: rateBps === 0 ? 'none' : salesIncluded ? 'included' : 'added',
  rate: rateBps === 0 ? '' : percentText(rateBps),
  categoryRates: categoryRates.map((one) => ({ category: one.id, rate: percentText(one.rateBps) })),
  ...rest,
})

interface UsualTax {
  text: string
  /** For the form. */
  values: Pick<TaxForm, 'mode'> & Partial<Pick<TaxForm, 'taxName' | 'rate'>>
}

/** What shops in a country mostly charge. Undefined where it isn't that simple. */
function usualTaxIn({ code, taxName, taxRateBps, taxIncluded }: Country): UsualTax | undefined {
  const place = countryInText(code)
  const mode = taxIncluded ? 'included' : 'added'
  if (taxName !== '' && taxRateBps !== null) {
    const rate = percentText(taxRateBps)
    return {
      text: m.taxes_in_its_usually_included({ place, taxName, rate }),
      values: { mode, taxName, rate },
    }
  }
  if (taxName !== '') {
    return {
      text: m.taxes_in_its_added_when_order({ place, taxName }),
      values: { mode, taxName },
    }
  }
  if (taxRateBps === null) return undefined
  return {
    text: m.taxes_shops_in_dont_charge_tax({ place }),
    values: { mode: 'none' },
  }
}

/** The same, unless the form says so already. */
export function usualTax(country: Country, form: Pick<TaxForm, 'mode' | 'taxName' | 'rate'>) {
  const usual = usualTaxIn(country)
  if (
    !usual ||
    Object.entries({ ...form, ...usual.values }).every(
      ([field, value]) => form[field as keyof typeof form] === value,
    )
  ) {
    return undefined
  }
  // The rate of another tax says nothing about this one.
  const rate = usual.values.taxName === form.taxName ? form.rate : ''
  return { ...usual, values: { rate, ...usual.values } }
}

/** What a customer pays for something of this price, and how much of that is tax. */
export function taxOf(price: number, mode: TaxMode, rate: string) {
  const bps = mode === 'none' ? 0 : rateOf(rate)
  if (mode === 'included') {
    return { total: price, tax: Math.round((price * bps) / (10_000 + bps)) }
  }
  const tax = Math.round((price * bps) / 10_000)
  return { total: price + tax, tax }
}

export const { query: taxSettingsQuery, save: saveTaxSettings } = createSettings<
  TaxSettings,
  TaxInput
>('tax-settings', taxSettingsSchema, {
  apply: ({ taxName }, client) =>
    client.setQueryData(regionQuery.queryKey, (region) => {
      const renamed = region && { ...region, taxName }
      if (renamed) applyRegion(renamed)
      return renamed
    }),
})
