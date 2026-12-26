import { appConfig } from '../config/app'
import { parseCount, tidyCount, wholeDigits } from './format'
import { moneyDigits, moneyText, parseMoney, tidyMoney } from './money'

/*
 * Forms keep what's in a number box as text, which their Zod schemas read. A box shows a
 * number, so these go from one to the other.
 */

export type NumberKind = 'whole' | 'money' | 'percent'

const digitsOf = { whole: 0, money: moneyDigits, percent: 2 }

export const numberFormat = (kind: NumberKind): Intl.NumberFormatOptions => ({
  minimumFractionDigits: kind === 'money' ? moneyDigits : 0,
  maximumFractionDigits: digitsOf[kind],
  useGrouping: kind !== 'percent',
})

const percent = new Intl.NumberFormat(appConfig.locale, numberFormat('percent'))

/** What a box shows for hundredths of a percent: 1250 is "12,5". */
export const percentText = (hundredths: number) => percent.format(hundredths / 100)

export function numberText(kind: NumberKind, value: number | null) {
  if (value === null) return ''
  if (kind === 'money') return moneyText(Math.round(value * 10 ** moneyDigits))
  return kind === 'percent' ? percent.format(value) : String(value)
}

/** Null when it's empty or no number. */
export function numberOf(kind: NumberKind, text: string) {
  const clean = text.trim().replace('−', '-')
  if (clean === '') return null
  const value =
    kind === 'money'
      ? parseMoney(clean) / 10 ** moneyDigits
      : Number(
          kind === 'percent'
            ? clean.replace(/\s*%$/, '').replace(',', '.')
            : clean.replace(/^(-?)(.*)$/, (_, sign, digits) => sign + (wholeDigits(digits) ?? NaN)),
        )
  return Number.isFinite(value) ? value : null
}

const parts = new Intl.NumberFormat(appConfig.locale).formatToParts(1234567.8)
const separator = (type: 'group' | 'decimal') =>
  parts.find((part) => part.type === type)?.value ?? ''

/**
 * The separator that means nothing in such a box, and the one that was meant: "150,000" is an
 * amount without cents, and "12.5" a percentage, whatever the locale says.
 */
export function straySeparator(kind: NumberKind) {
  const [group, decimal] = [separator('group'), separator('decimal')]
  if (kind === 'percent') return { stray: group, meant: decimal }
  return digitsOf[kind] === 0 ? { stray: decimal, meant: group } : null
}

/**
 * Whether a separator is where no thousands are, in a box for whole numbers.
 * One at the end does no harm.
 */
export const isMisplaced = (kind: NumberKind, text: string) =>
  kind !== 'percent' &&
  digitsOf[kind] === 0 &&
  /\d[.,]\d/.test(text) &&
  wholeDigits(text.replace(/^\s*[-−]/, '').replace(/[.,]\s*$/, '')) === null

/**
 * Reads a number copied from Excel or a website, such as "1,500,000" or "150000.00", pasted
 * between what was in the box. Null if it's none.
 */
export function pastedNumber(kind: NumberKind, copied: string, before = '', after = '') {
  const ungrouped = (part: string) => (digitsOf[kind] === 0 ? part.replaceAll('.', '') : part)
  const text = ungrouped(before) + copied + ungrouped(after)
  if (kind === 'percent') return numberOf(kind, text)
  const [sign, amount] = /^\s*([-−]?)(.*?)\s*$/s.exec(text)!.slice(1)
  const value =
    kind === 'money'
      ? parseMoney(tidyMoney(amount.replace(/\s*[₫đ]$/, ''))) / 10 ** moneyDigits
      : parseCount(tidyCount(amount))
  if (Number.isNaN(value)) return null
  return sign ? -value : value
}
