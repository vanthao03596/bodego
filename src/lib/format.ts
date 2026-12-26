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
const date = new Intl.DateTimeFormat(locale, {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
})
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
export const formatList = (items: ReadonlyArray<string>) => list.format(items)
/** The way people in Vietnam write their numbers. Others keep the country code. */
export const formatPhone = (phone: string) => phone.replace(/^\+84(?=\d{9,10}$)/, '0')
export const formatDate = (iso: string) => date.format(new Date(iso))
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))

/** Formats a `YYYY-MM-DD` key as a local date (parsing it directly would read it as UTC). */
function fromDateKey(key: string) {
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}
export const formatDayShort = (key: string) => shortDate.format(fromDateKey(key))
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

/** What a `DateField` with a time works with: local time, without a zone. */
export function toLocalInput(iso: string | null) {
  if (!iso) return ''
  const date = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Tidies up a whole number as people type it and as Excel copies it: "1,200", "12.00". */
export function tidyCount(text: string) {
  const digits = text.replace(/[.,]00?$/, '').replaceAll(/(?<=\d)[.,\s](?=\d{3}(\D|$))/g, '')
  return /^\d{1,15}$/.test(digits) ? formatCount(Number(digits)) : text
}

/** Reads what `tidyCount` returns. NaN if it's no whole number. */
export const parseCount = (text: string) =>
  /^\d+$/.test(text.replaceAll('.', '')) ? Number(text.replaceAll('.', '')) : NaN
