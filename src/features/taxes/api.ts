import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { http } from '../../lib/api/http'
import { isOutdated } from '../../lib/crud/seen'
import { countryInText } from '../../lib/format'
import { percentText, rateOf } from '../../lib/numbers'
import { applyRegion } from '../../lib/region'
import { regionQuery } from '../regional/api'
import type { Country } from '../regional/api'
import { t } from '../../lib/text'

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
    if (taxName === '') wrong(['taxName'], t('Nhập tên thuế.'))
    if (taxName.length > 30) wrong(['taxName'], t('Nhập tối đa 30 ký tự.'))
    const bps = rateOf(rate)
    if (bps <= 0 || bps > 10_000) wrong(['rate'], t('Nhập thuế suất lớn hơn 0 và không quá 100.'))
    categoryRates.forEach((one, index) => {
      const at = (field: string) => ['categoryRates', index, field]
      if (one.category === null) wrong(at('category'), t('Chọn danh mục.'))
      else if (categoryRates.findIndex(({ category }) => category === one.category) < index) {
        wrong(at('category'), t('Danh mục này đã có ở trên.'))
      }
      if (one.rate === '' || rateOf(one.rate) > 10_000) {
        wrong(at('rate'), t('Nhập từ 0 đến 100.'))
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
      text: t('Ở {place} thường là {taxName} {rate}%, tính sẵn trong giá.', {
        place,
        taxName,
        rate,
      }),
      values: { mode, taxName, rate },
    }
  }
  if (taxName !== '') {
    return {
      text: t(
        'Ở {place} là {taxName}, cộng thêm khi đặt đơn. Mỗi nơi một mức, nên hãy nhập mức ở chỗ bạn.',
        { place, taxName },
      ),
      values: { mode, taxName },
    }
  }
  if (taxRateBps === null) return undefined
  return {
    text: t('Cửa hàng ở {place} không thu thuế khi bán.', { place }),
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

export const taxSettingsQuery = queryOptions({
  queryKey: ['tax-settings'],
  queryFn: ({ signal }) => http.get('/tax-settings', taxSettingsSchema, { signal }),
})

/** `seen` is what the settings were when the form was opened. */
export const saveTaxSettings = mutationOptions({
  mutationFn: (body: TaxInput & { seen?: TaxSettings }) =>
    http.patch('/tax-settings', taxSettingsSchema, { body }),
  onSuccess: async (saved, _body, _onMutateResult, { client }) => {
    await client.cancelQueries({ queryKey: taxSettingsQuery.queryKey })
    // Drafts are worked out again with it.
    await client.invalidateQueries()
    client.setQueryData(taxSettingsQuery.queryKey, saved)
    client.setQueryData(regionQuery.queryKey, (region) => {
      const renamed = region && { ...region, taxName: saved.taxName }
      if (renamed) applyRegion(renamed)
      return renamed
    })
  },
  onError: (error, _body, _onMutateResult, { client }) =>
    isOutdated(error) ? client.invalidateQueries(taxSettingsQuery) : undefined,
})
