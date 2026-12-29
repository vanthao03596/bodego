import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { z } from 'zod'

import { appConfig } from '../../config/app'
import { http } from '../../lib/api/http'
import { isOutdated } from '../../lib/crud/seen'
import { formatCountry, formatCurrency, lowerFirst } from '../../lib/format'
import { loadPhoneNumbers } from '../../lib/phone'
import { applyRegion, dateFormats, timeFormats } from '../../lib/region'
import type { DateFormat, Region, TimeFormat } from '../../lib/region'
import { language as own, languages, t } from '../../lib/text'
import type { Language } from '../../lib/text'

/** What the form asks for. */
export const regionFormSchema = z.object({
  country: z.string(),
  currency: z.string(),
  language: z.enum(languages),
  timezone: z.string(),
  dateFormat: z.enum(dateFormats),
  timeFormat: z.enum(timeFormats),
})

const regionSchema = regionFormSchema.extend({
  currencyDigits: z.number(),
  locale: z.string(),
  /** There are orders, so another currency would change what customers paid. */
  currencyFixed: z.boolean(),
  /** Changed on the page of the taxes. */
  taxName: z.string(),
}) satisfies z.ZodType<Region>

/** What a page needs before it can write phone numbers the way people in the country do. */
async function withPhoneNumbers(region: z.output<typeof regionSchema>) {
  if (region.country !== 'VN') await loadPhoneNumbers()
  return region
}

/** What a shop in each country starts with. */
const countrySchema = z.object({
  code: z.string(),
  currency: z.string(),
  currencyDigits: z.number(),
  locale: z.string(),
  language: z.enum(languages),
  timezone: z.string(),
  dateFormat: z.enum(dateFormats),
  timeFormat: z.enum(timeFormats),
  /** Empty where shops charge no tax, or it isn't that simple. */
  taxName: z.string(),
  /** Of most goods. Null where it differs from place to place. */
  taxRateBps: z.number().nullable(),
  /** Shops there show prices with the tax in them. */
  taxIncluded: z.boolean(),
})
export type Country = z.infer<typeof countrySchema>

export const countriesQuery = queryOptions({
  queryKey: ['countries'],
  queryFn: ({ signal }) => http.get('/countries', z.array(countrySchema), { signal }),
  staleTime: Infinity,
})

const byLabel = (one: { label: string }, other: { label: string }) =>
  one.label.localeCompare(other.label, appConfig.locale)

/** Vietnam first, as the API sends it, and the others by name. */
export const countryOptions = (countries: ReadonlyArray<Country>) => {
  const [first, ...others] = countries.map(({ code }) => ({
    value: code,
    label: formatCountry(code),
  }))
  return [first, ...others.sort(byLabel)]
}

export const currencyOptions = (countries: ReadonlyArray<Country>) =>
  [...new Set(countries.map(({ currency }) => currency))]
    .map((value) => ({ value, label: formatCurrency(value) }))
    .sort(byLabel)

export const languageLabels: Record<Language, string> = {
  vi: t('Tiếng Việt'),
  en: t('Tiếng Anh'),
}
export const languageOptions = languages.map((value) => ({ value, label: languageLabels[value] }))
/** Inside a sentence: "tiếng Anh", but "English". */
export const languageInText = (language: Language) =>
  own === 'vi' ? lowerFirst(languageLabels[language]) : languageLabels[language]
export const dateFormatLabels: Record<DateFormat, string> = {
  'dd/MM/yyyy': '28/12/2026',
  'MM/dd/yyyy': '12/28/2026',
  'dd.MM.yyyy': '28.12.2026',
  'dd-MM-yyyy': '28-12-2026',
  'yyyy-MM-dd': '2026-12-28',
}
export const timeFormatLabels: Record<TimeFormat, string> = {
  '24h': '14:30',
  '12h': `2:30 ${t('CH')}`,
}

/** A city or two for every time that a clock can show, by names that everyone's software knows. */
const zones: Record<string, string> = {
  'Pacific/Honolulu': 'Hawaii',
  'America/Anchorage': 'Alaska',
  'America/Los_Angeles': 'Los Angeles, San Francisco, Seattle',
  'America/Phoenix': 'Arizona',
  'America/Denver': 'Denver',
  'America/Chicago': 'Chicago, Houston, Dallas',
  'America/Mexico_City': t('Thành phố Mexico'),
  'America/New_York': 'New York, Washington, Toronto',
  'America/Halifax': 'Halifax',
  'America/St_Johns': 'Newfoundland',
  'America/Sao_Paulo': t('São Paulo, Rio de Janeiro'),
  'Atlantic/Azores': 'Azores',
  UTC: t('Giờ quốc tế (UTC)'),
  'Europe/London': 'London, Dublin',
  'Europe/Paris': t('Paris, Berlin, Praha, Warszawa'),
  'Europe/Athens': 'Athens, Helsinki, Kyiv',
  'Africa/Cairo': 'Cairo',
  'Europe/Moscow': t('Moskva, Istanbul'),
  'Asia/Tehran': 'Tehran',
  'Asia/Dubai': 'Dubai, Abu Dhabi',
  'Asia/Kabul': 'Kabul',
  'Asia/Karachi': 'Karachi, Tashkent',
  'Asia/Kolkata': 'New Delhi, Mumbai',
  'Asia/Kathmandu': 'Kathmandu',
  'Asia/Dhaka': 'Dhaka',
  'Asia/Yangon': 'Yangon',
  'Asia/Ho_Chi_Minh': t('Hà Nội, TP. Hồ Chí Minh'),
  'Asia/Bangkok': t('Bangkok, Phnom Penh, Viêng Chăn'),
  'Asia/Jakarta': 'Jakarta',
  'Asia/Singapore': 'Singapore, Kuala Lumpur, Manila',
  'Asia/Shanghai': t('Bắc Kinh, Thượng Hải, Hồng Kông'),
  'Asia/Taipei': t('Đài Bắc'),
  'Australia/Perth': 'Perth',
  'Asia/Seoul': 'Seoul',
  'Asia/Tokyo': 'Tokyo, Osaka',
  'Australia/Darwin': 'Darwin',
  'Australia/Adelaide': 'Adelaide',
  'Australia/Brisbane': 'Brisbane',
  'Australia/Sydney': 'Sydney, Melbourne',
  'Pacific/Noumea': t('Nouméa'),
  'Pacific/Auckland': 'Auckland',
  'Pacific/Apia': 'Apia',
}

/** "GMT+7". It changes with the season in some places. */
const offset = (timeZone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' })
    .formatToParts(new Date())
    .find(({ type }) => type === 'timeZoneName')?.value ?? ''

/** The choices, and those in use if they came from elsewhere. */
export const zoneOptions = (...inUse: Array<string>) =>
  [...new Set([...Object.keys(zones), ...inUse])].map((value) => ({
    value,
    label: `(${offset(value)}) ${zones[value] ?? value}`,
  }))

export const regionQuery = queryOptions({
  queryKey: ['regional-settings'],
  queryFn: async ({ signal }) =>
    withPhoneNumbers(await http.get('/regional-settings', regionSchema, { signal })),
})

/** `seen` is what the settings were when the form was opened. */
export const saveRegion = mutationOptions({
  mutationFn: async (
    body: Partial<z.infer<typeof regionFormSchema>> & { seen?: Record<string, unknown> },
  ) => withPhoneNumbers(await http.patch('/regional-settings', regionSchema, { body })),
  onSuccess: async (saved, _body, _onMutateResult, { client }) => {
    await client.cancelQueries({ queryKey: regionQuery.queryKey })
    // Its own page shows no other times or amounts, so it needn't wait for the next one.
    applyRegion(saved)
    // Reports count other days with it.
    await client.invalidateQueries()
    client.setQueryData(regionQuery.queryKey, saved)
  },
  onError: (error, _body, _onMutateResult, { client }) =>
    isOutdated(error) ? client.invalidateQueries(regionQuery) : undefined,
})
