import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { isOutdated } from '../../lib/crud/seen'
import { numberOf, percentText } from '../../lib/numbers'

export const taxSettingsSchema = z.object({
  /** Of sales, in hundredths of a percent. 0 is no tax. */
  rateBps: z.number().int(),
  /** The prices of products and delivery include it. If not, it's added to the products. */
  salesIncluded: z.boolean(),
  /** What a new purchase order starts with. */
  purchaseIncluded: z.boolean(),
  purchaseInCost: z.boolean(),
})
export type TaxSettings = z.infer<typeof taxSettingsSchema>

export const taxModes = ['included', 'added', 'none'] as const
export type TaxMode = (typeof taxModes)[number]

const rateOf = (text: string) => Math.round((numberOf('percent', text) ?? 0) * 100)

export const taxFormSchema = z
  .object({
    mode: z.enum(taxModes),
    rate: z.string(),
    purchaseIncluded: z.boolean(),
    purchaseInCost: z.boolean(),
  })
  .superRefine(({ mode, rate }, context) => {
    const bps = rateOf(rate)
    if (mode !== 'none' && (bps < 1 || bps > 10_000)) {
      context.addIssue({
        code: 'custom',
        path: ['rate'],
        message: 'Nhập thuế suất lớn hơn 0 và không quá 100.',
      })
    }
  })
  .transform(({ mode, rate, ...purchases }): TaxSettings => ({
    rateBps: mode === 'none' ? 0 : rateOf(rate),
    salesIncluded: mode !== 'added',
    ...purchases,
  }))
export type TaxForm = z.input<typeof taxFormSchema>

export const toTaxForm = ({ rateBps, salesIncluded, ...purchases }: TaxSettings): TaxForm => ({
  mode: rateBps === 0 ? 'none' : salesIncluded ? 'included' : 'added',
  rate: rateBps === 0 ? '' : percentText(rateBps),
  ...purchases,
})

/** What a customer pays for something of this price, and how much of that is tax. */
export function taxOf(price: number, mode: TaxMode, rate: string) {
  const bps = mode === 'none' ? 0 : rateOf(rate)
  if (mode === 'included') {
    return { total: price, tax: Math.round((price * bps) / (10_000 + bps)) }
  }
  const tax = Math.round((price * bps) / 10_000)
  return { total: price + tax, tax }
}

export const taxSettingsQuery = queryOptions({
  queryKey: ['tax-settings'],
  queryFn: ({ signal }) => http.get('/tax-settings', taxSettingsSchema, { signal }),
})

/** `seen` is what the settings were when the form was opened. */
export const saveTaxSettings = mutationOptions({
  mutationFn: (body: TaxSettings & { seen?: TaxSettings }) =>
    http.patch('/tax-settings', taxSettingsSchema, { body }),
  onSuccess: async (saved, _body, _onMutateResult, { client }) => {
    await client.cancelQueries({ queryKey: taxSettingsQuery.queryKey })
    // Drafts are worked out again with it.
    await client.invalidateQueries()
    client.setQueryData(taxSettingsQuery.queryKey, saved)
  },
  onError: (error, _body, _onMutateResult, { client }) =>
    isOutdated(error) ? client.invalidateQueries(taxSettingsQuery) : undefined,
})
