import { appConfig } from '../config/app'
import { shopRegion } from './region'
import { forEachLanguage, language, m } from './text'
import type { Language } from './text'

const { locale } = appConfig

const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' })
const list = new Intl.ListFormat(locale)
const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
const countries = forEachLanguage(
  (one) => new Intl.DisplayNames(one, { type: 'region', style: 'short' }),
)
const currencyNames = new Intl.DisplayNames(locale, { type: 'currency' })

export const formatCount = (value: number) => shopRegion().numbers.count.format(value)
/**
 * A number for a message, which goes by it for "1 order" and "2 orders" and shows it as `formatCount`
 * does. The text alone won't do: "1.000", as a shop in Vietnam writes a thousand, reads as 1.
 */
export const counted = (value: number, shown = formatCount(value)) => ({
  valueOf: () => value,
  toString: () => shown,
})
export const formatCountCompact = (value: number) => shopRegion().numbers.countCompact.format(value)
/** 0.4 is "40%". */
export const formatShare = (value: number) => shopRegion().numbers.share.format(value)
export const formatList = (items: ReadonlyArray<string>) => list.format(items)
export const upperFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
/** A code of the API that this app has no words for: "In transit" is better than nothing. */
export const readable = (value: string) => upperFirst(value.replaceAll('_', ' '))
/** A label inside a sentence. Leaves "ZIP code" and "SKU" as they are. */
export const lowerFirst = (text: string) =>
  /^\p{Lu}{2}/u.test(text) ? text : text[0].toLowerCase() + text.slice(1)
/** "Mỹ" for US. */
export const formatCountry = (code: string, inLanguage: Language = language) =>
  countries[inLanguage].of(code) ?? code
/** "Tiếng Anh" for en. */
export const formatLanguage = (code: Language, inLanguage: Language = language) =>
  upperFirst(new Intl.DisplayNames(inLanguage, { type: 'language' }).of(code) ?? code)
/** Inside a sentence, where English says "the US". */
export const countryInText = (code: string) =>
  language === 'en' && ['AE', 'GB', 'NL', 'PH', 'US'].includes(code)
    ? `the ${formatCountry(code)}`
    : formatCountry(code)
/** What the shop calls the tax on its sales: "VAT". */
export const taxName = () => shopRegion().region.taxName
/** "Đô la Singapore (SGD)" */
export const formatCurrency = (code: string) => `${currencyNames.of(code)} (${code})`
export function formatDate(iso: string) {
  const { clock, write } = shopRegion()
  return write.date(clock.at(new Date(iso)))
}
export function formatDateTime(iso: string) {
  const { clock, write } = shopRegion()
  return write.dateTime(clock.at(new Date(iso)))
}

/** A day of the calendar, `YYYY-MM-DD`. It has no zone, so it's the same day everywhere. */
const calendarDay = (key: string) => new Date(`${key}T00:00Z`)
export const formatDayShort = (key: string) => shopRegion().write.short(calendarDay(key))
/** "27/12/2026" */
export const formatDay = (key: string) => shopRegion().write.date(calendarDay(key))
/** "12/2026" */
export const formatMonth = (key: string) => shopRegion().write.month(calendarDay(key))
/** "Chủ Nhật, 27/12" */
export function formatDayLong(key: string) {
  const day = calendarDay(key)
  return `${weekday.format(day)}, ${shopRegion().write.dayMonth(day)}`
}

const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ['year', 365 * 86_400],
  ['month', 30 * 86_400],
  ['week', 7 * 86_400],
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
]

export function formatRelative(iso: string) {
  const seconds = (Date.parse(iso) - Date.now()) / 1000
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit)
  }
  return m.just_now()
}

export function formatChange(current: number, previous: number) {
  if (previous === 0) return current === 0 ? m.no_change() : m.new()
  // From a loss to a profit goes up.
  return shopRegion().numbers.change.format((current - previous) / Math.abs(previous))
}

/** The change between two shares, in percentage points: from 0.4 to 0.37 is "-3 điểm". */
export function formatPoints(current: number, previous: number) {
  const points = Math.round((current - previous) * 1000) / 10
  return points === 0
    ? m.no_change()
    : (points > 0 ? '+' : '') +
        m.points({ count: counted(points, shopRegion().numbers.decimal.format(points)) })
}

/** What a `DateField` with a time works with: the time in the shop, without a zone. */
export const toLocalInput = (iso: string | null) =>
  iso ? shopRegion().clock.at(new Date(iso)).toISOString().slice(0, 16) : ''

/** The moment that such a text means. A day alone is its midnight. */
export const fromLocalInput = (text: string) =>
  shopRegion().clock.when(text.includes('T') ? text : `${text}T00:00`)

/** Today in the shop, `YYYY-MM-DD`. The computer's own day may be another one. */
export const today = () => toLocalInput(new Date().toISOString()).slice(0, 10)

/**
 * The digits of a whole number, or null if it's none. Separators have to be where
 * thousands are: "1.5" is no 15, and "0.500" no 500.
 */
export function wholeDigits(text: string) {
  const clean = text.trim()
  return /^(\d+|[1-9]\d{0,2}([.,'’\s]\d{3})+)$/.test(clean) ? clean.replaceAll(/\D/g, '') : null
}

/** Tidies up a whole number as people type it and as Excel copies it: "1,200", "12.00". */
export function tidyCount(text: string) {
  const digits = wholeDigits(text.replace(/[.,]00?$/, ''))
  return digits !== null && digits.length <= 15 ? formatCount(Number(digits)) : text
}

/** Reads what `tidyCount` returns. NaN if it's no whole number. */
export const parseCount = (text: string) => Number(wholeDigits(text) ?? NaN)

/** `tidyCount` for a form that reads numbers without separators. */
export function plainCount(text: string) {
  const value = parseCount(tidyCount(text))
  return Number.isNaN(value) ? text : String(value)
}
