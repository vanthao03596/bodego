import { appConfig } from '../config/app'

const { locale } = appConfig

const count = new Intl.NumberFormat(locale)
const countCompact = new Intl.NumberFormat(locale, {
  notation: 'compact',
  maximumFractionDigits: 1,
})
const percent = new Intl.NumberFormat(locale, {
  style: 'percent',
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
})
const decimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
const share = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })
const date = new Intl.DateTimeFormat(locale, {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
const month = new Intl.DateTimeFormat(locale, { month: 'numeric', year: 'numeric' })
const shortDate = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'numeric' })
const weekdayDate = new Intl.DateTimeFormat(locale, {
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
})
const dateTime = new Intl.DateTimeFormat(locale, {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const list = new Intl.ListFormat(locale)
const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })

export const formatCount = (value: number) => count.format(value)
export const formatCountCompact = (value: number) => countCompact.format(value)
/** 0.4 is "40%". */
export const formatShare = (value: number) => share.format(value)
export const formatList = (items: ReadonlyArray<string>) => list.format(items)
/** The way people in Vietnam write their numbers. Others keep the country code. */
export const formatPhone = (phone: string) => phone.replace(/^\+84(?=\d{9,10}$)/, '0')
export const formatDate = (iso: string) => date.format(new Date(iso))
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))

/** A `YYYY-MM-DD` key as a local date (parsing it directly would read it as UTC). */
export function fromDateKey(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}
export const formatDayShort = (key: string) => shortDate.format(fromDateKey(key))
/** "27/12/2026" */
export const formatDay = (key: string) => date.format(fromDateKey(key))
/** "12/2026" */
export const formatMonth = (key: string) => month.format(fromDateKey(key))
export const formatDayLong = (key: string) => weekdayDate.format(fromDateKey(key))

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
  return 'vừa xong'
}

export function formatChange(current: number, previous: number) {
  if (previous === 0) return current === 0 ? 'Không đổi' : 'Mới'
  return percent.format((current - previous) / previous)
}

/** The change between two shares, in percentage points: from 0.4 to 0.37 is "-3 điểm". */
export function formatPoints(current: number, previous: number) {
  const points = Math.round((current - previous) * 1000) / 10
  return points === 0 ? 'Không đổi' : `${points > 0 ? '+' : ''}${decimal.format(points)} điểm`
}

/** What a `DateField` with a time works with: local time, without a zone. */
export function toLocalInput(iso: string | null) {
  if (!iso) return ''
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/**
 * The digits of a whole number, or null if it's none. Separators have to be where
 * thousands are: "1.5" is no 15, and "0.500" no 500.
 */
export function wholeDigits(text: string) {
  const clean = text.trim()
  return /^(\d+|[1-9]\d{0,2}([.,\s]\d{3})+)$/.test(clean) ? clean.replaceAll(/\D/g, '') : null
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
