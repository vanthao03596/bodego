import { appConfig } from '../config/app'
import { t } from './text'
import type { Language } from './text'

/*
 * The shop's country, currency and time zone, and the way it writes dates and times. Every amount
 * and time in the panel is shown, typed and exported in them, whatever the computer is set to: see
 * the settings page `/regional`.
 */

export const dateFormats = [
  'dd/MM/yyyy',
  'MM/dd/yyyy',
  'dd.MM.yyyy',
  'dd-MM-yyyy',
  'yyyy-MM-dd',
] as const
export type DateFormat = (typeof dateFormats)[number]
export const timeFormats = ['24h', '12h'] as const
export type TimeFormat = (typeof timeFormats)[number]

export interface Region {
  /** ISO 3166-1, such as VN. */
  country: string
  /** ISO 4217, such as VND. */
  currency: string
  /** How many decimals an amount has. The API counts in the smallest unit. */
  currencyDigits: number
  /** How the country writes numbers. */
  locale: string
  /** Of the website, the emails and what goes into a parcel. Staff choose their own. */
  language: Language
  /** An IANA name. */
  timezone: string
  dateFormat: DateFormat
  timeFormat: TimeFormat
  /** What the shop calls its tax, such as VAT. */
  taxName: string
}

/** Reads and writes the clock on the wall of a time zone. */
export function wallClock(timeZone: string) {
  const reader = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  })

  /** What the clock says at this moment, as if it were UTC: read it with `getUTCHours` and so on. */
  function at(moment: Date | number) {
    const time = Number(moment)
    const read = Object.fromEntries(
      reader.formatToParts(time).map(({ type, value }) => [type, Number(value)]),
    )
    const { year, month, day, hour, minute, second } = read
    const milliseconds = ((time % 1000) + 1000) % 1000
    return new Date(Date.UTC(year, month - 1, day, hour, minute, second, milliseconds))
  }

  /**
   * The moment when the clock says this, `YYYY-MM-DDTHH:mm`. Where clocks change, a time that comes
   * twice is the first of the two, and one that is skipped is that much later.
   */
  function when(text: string) {
    const wall = Date.parse(`${text}Z`)
    const candidate = (days: number) => {
      const near = wall + days * 86_400_000
      return wall - (at(near).getTime() - near)
    }
    const [before, after] = [candidate(-1), candidate(1)]
    const isRight = (time: number) => at(time).getTime() === wall
    return new Date(!isRight(before) && isRight(after) ? after : before)
  }

  return { at, when }
}

const pad = (n: number) => String(n).padStart(2, '0')

/** Writes dates and times. Each takes a date whose UTC fields say what to write. */
export function dateWriter({ dateFormat, timeFormat }: Pick<Region, 'dateFormat' | 'timeFormat'>) {
  const separator = /[^a-z]/i.exec(dateFormat)![0]
  const order = dateFormat.split(separator)
  const yearFirst = order[0] === 'yyyy'
  const join = (parts: { yyyy?: number; MM: string | number; dd?: string | number }) =>
    order
      .map((part) => parts[part as keyof typeof parts])
      .filter((part) => part !== undefined)
      .join(separator)

  const month = (date: Date) => pad(date.getUTCMonth() + 1)
  const day = (date: Date) => pad(date.getUTCDate())
  const write = {
    /** "05/12/2026" */
    date: (date: Date) => join({ dd: day(date), MM: month(date), yyyy: date.getUTCFullYear() }),
    /** "05/12" */
    dayMonth: (date: Date) => join({ dd: day(date), MM: month(date) }),
    /** "5/12", where there is little room. */
    short: (date: Date) =>
      yearFirst
        ? write.dayMonth(date)
        : join({ dd: date.getUTCDate(), MM: date.getUTCMonth() + 1 }),
    /** "12/2026" */
    month: (date: Date) => join({ MM: month(date), yyyy: date.getUTCFullYear() }),
    /** "21:07" or "9:07 CH" */
    time(date: Date) {
      const [hours, minutes] = [date.getUTCHours(), pad(date.getUTCMinutes())]
      return timeFormat === '24h'
        ? `${pad(hours)}:${minutes}`
        : `${hours % 12 || 12}:${minutes} ${hours < 12 ? t('SA') : t('CH')}`
    },
    dateTime: (date: Date) => `${write.time(date)} ${write.date(date)}`,
  }
  return write
}

type NumberStyle = Pick<Region, 'locale' | 'currency' | 'currencyDigits'>

const withCurrency = ({ currency }: NumberStyle) =>
  ({ style: 'currency', currency, currencyDisplay: 'narrowSymbol' }) as const
// Browsers don't all agree on them.
const withCents = ({ currencyDigits: digits }: NumberStyle) => ({
  minimumFractionDigits: digits,
  maximumFractionDigits: digits,
})
// Some languages leave four digits alone, which looks like a mistake above "12.345".
const inLocale = (locale: string, options: Intl.NumberFormatOptions = {}) =>
  new Intl.NumberFormat(locale, { useGrouping: 'always', ...options })

/** Writes amounts in whole units of a currency: 12.5 dollars, not 1250 cents. */
export const moneyWriter = (style: NumberStyle) =>
  inLocale(style.locale, { ...withCurrency(style), ...withCents(style) })

/** Writes numbers, and amounts in whole units of the currency: 12.5 dollars, not 1250 cents. */
function numberWriter(style: NumberStyle) {
  const number = (options?: Intl.NumberFormatOptions) => inLocale(style.locale, options)
  const money = withCurrency(style)
  const compact = { notation: 'compact', maximumFractionDigits: 1 } as const
  const separators = number().formatToParts(1234.5)
  const separator = (type: 'group' | 'decimal') =>
    separators.find((part) => part.type === type)!.value
  return {
    count: number(),
    countCompact: number(compact),
    decimal: number({ maximumFractionDigits: 1 }),
    change: number({ style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' }),
    share: number({ style: 'percent', maximumFractionDigits: 1 }),
    /** For a box, as `rate` is: "12,5". */
    percent: number({ maximumFractionDigits: 2, useGrouping: false }),
    rate: number({ maximumFractionDigits: 4, useGrouping: false }),
    money: moneyWriter(style),
    moneyCompact: number({ ...money, ...compact, minimumFractionDigits: 0 }),
    /** Without the currency, for a box. */
    amount: number(withCents(style)),
    symbol: number(money)
      .formatToParts(0)
      .find((part) => part.type === 'currency')!.value,
    group: separator('group'),
    decimalPoint: separator('decimal'),
  }
}

const prepare = (region: Region) => ({
  region,
  clock: wallClock(region.timezone),
  write: dateWriter(region),
  numbers: numberWriter(region),
})

/** What a new shop starts with. */
let current = prepare({
  country: 'VN',
  currency: 'VND',
  currencyDigits: 0,
  locale: 'vi-VN',
  language: 'vi',
  timezone: 'Asia/Ho_Chi_Minh',
  dateFormat: 'dd/MM/yyyy',
  timeFormat: '24h',
  taxName: 'VAT',
})
let known = false

/** The settings in use now. */
export const shopRegion = () => current
export const shopCountry = () => current.region.country

/**
 * The language that puts the day, month and year of a date box in the shop's order. Where the month
 * comes first, 05/04 would otherwise be another day in the box than in the list behind it.
 */
export const dateBoxLocale = () =>
  current.region.dateFormat === 'MM/dd/yyyy' ? 'en-US' : appConfig.locale

/**
 * Uses other settings from now on. Not while a page is open: a time or an
 * amount typed there would be read as another one than was shown. `src/router.tsx` does it on the way to the next page.
 */
export function applyRegion(region: Region) {
  known = true
  if (JSON.stringify(region) !== JSON.stringify(current.region)) current = prepare(region)
}

/** For the first page, which nothing was shown before. */
export function startWithRegion(region: Region) {
  if (!known) applyRegion(region)
}
