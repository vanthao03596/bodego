import { z } from 'zod'

import { formatCountry, lowerFirst } from '../../lib/format'
import {
  formatMoney,
  moneyText,
  optionalMoney,
  optionalWhole,
  parseMoney,
  wholeText,
} from '../../lib/money'
import { shopRegion } from '../../lib/region'
import { findState, partLabel, placeName, statesOf } from '../customers/address'
import { t } from '../../lib/text'

export const rateBases = ['flat', 'weight', 'subtotal'] as const
export type RateBasis = (typeof rateBases)[number]
export const rateBasisLabels: Record<RateBasis, string> = {
  flat: t('Một giá'),
  weight: t('Theo cân nặng'),
  subtotal: t('Theo giá trị hàng'),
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

/** "California", or "Seoul (Hàn Quốc)" outside the shop's country. */
function describeRegion({ country, city }: Zone['regions'][number]) {
  if (country === '*') return t('Mọi nơi khác')
  if (city === '*') return formatCountry(country)
  const place = placeName(city, country)
  return country === shopRegion().region.country ? place : `${place} (${formatCountry(country)})`
}

export const describeRegions = (zone: Zone) =>
  zone.regions.map(describeRegion).join(', ') || t('Chưa có nơi nào')

export function describeMethod(method: Zone['methods'][number]) {
  const prices = method.rates.flatMap(({ price }) => (price === null ? [] : [price]))
  const low = Math.min(...prices)
  const high = Math.max(...prices)
  const price =
    prices.length === 0
      ? t('chưa có giá')
      : low === high
        ? formatMoney(low)
        : t('{from} đến {to}', { from: formatMoney(low), to: formatMoney(high) })
  return `${method.name}: ${price}${method.active ? '' : ` ${t('(tắt)')}`}`
}

const methodFormSchema = z
  .object({
    /** 0 for one that isn't saved yet. */
    id: z.number(),
    name: z.string().trim().min(1, t('Nhập tên.')).max(100, t('Nhập tối đa 100 ký tự.')),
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
        message: t('Nhập không ít hơn thời gian nhanh nhất.'),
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
            message: t('Nhập giá, hoặc 0 nếu miễn phí.'),
          })
        }
        return { fromValue: 0, price }
      }
      const from = rateBasis === 'subtotal' ? parseMoney(fromValue) : Number(fromValue || NaN)
      if (!Number.isInteger(from) || from <= 0) {
        context.addIssue({
          code: 'custom',
          path: ['rates', index, 'fromValue'],
          message: t('Nhập mức bắt đầu của giá này.'),
        })
      }
      return { fromValue: from, price }
    })
    return { ...method, rates }
  })

export const zoneFormSchema = z.object({
  name: z.string().trim().min(1, t('Nhập tên.')).max(100, t('Nhập tối đa 100 ký tự.')),
  regions: z.array(
    z
      .object({
        country: z.string(),
        /** A state by any of its names: the box has "California (CA)". */
        city: z.string().trim().max(100, t('Nhập tối đa 100 ký tự.')),
      })
      .transform(({ country, city }, context) => {
        if (country === '*' || !city) return { country, city: '*' }
        const state = findState(country, city)
        if (!state && statesOf(country).length > 0) {
          const name = lowerFirst(partLabel(country, 'state'))
          context.addIssue({
            code: 'custom',
            path: ['city'],
            message: t('Chọn {name} có trong danh sách.', { name }),
          })
        }
        return { country, city: state?.value ?? city }
      }),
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
  regions: zone.regions.map(({ country, city }) => ({
    country,
    city: city === '*' ? '' : (findState(country, city)?.label ?? city),
  })),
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
