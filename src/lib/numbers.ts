import { parseNumber } from '@ui-sdk/core/number'

import { parseCount, tidyCount, wholeDigits } from './format'
import { moneyAmount, moneyDigits, moneyText, moneyValue, parseMoney, tidyMoney } from './money'
import { shopRegion } from './region'

/*
 * Forms keep what's in a number box as text, which their Zod schemas read. A box shows a
 * number, so these go from one to the other.
 */

export type NumberKind = 'whole' | 'money' | 'percent'

const digitsOf = (kind: NumberKind) =>
  kind === 'money' ? moneyDigits() : kind === 'percent' ? 2 : 0

export const numberFormat = (kind: NumberKind): Intl.NumberFormatOptions => ({
  minimumFractionDigits: kind === 'money' ? moneyDigits() : 0,
  maximumFractionDigits: digitsOf(kind),
  useGrouping: kind === 'percent' ? false : 'always',
})

/** What a box shows for hundredths of a percent: 1250 is "12,5". */
export const percentText = (hundredths: number) =>
  shopRegion().numbers.percent.format(hundredths / 100)

export function numberText(kind: NumberKind, value: number | null) {
  if (value === null) return ''
  if (kind === 'money') return moneyText(moneyAmount(value))
  return kind === 'percent' ? shopRegion().numbers.percent.format(value) : String(value)
}

/** Null when it's empty or no number. */
export function numberOf(kind: NumberKind, text: string) {
  const clean = text.trim().replace('−', '-')
  if (clean === '') return null
  const value =
    kind === 'money'
      ? moneyValue(parseMoney(clean))
      : Number(
          kind === 'percent'
            ? clean.replace(/\s*%$/, '').replace(',', '.')
            : clean.replace(/^(-?)(.*)$/, (_, sign, digits) => sign + (wholeDigits(digits) ?? NaN)),
        )
  return Number.isFinite(value) ? value : null
}

/**
 * The separator that means nothing in such a box, and the one that was meant: "150,000" is an
 * amount without cents, and "12.5" a percentage, whatever the locale says.
 */
export function straySeparator(kind: NumberKind) {
  const { group, decimalPoint } = shopRegion().numbers
  if (kind === 'percent') return { stray: decimalPoint === ',' ? '.' : ',', meant: decimalPoint }
  return digitsOf(kind) === 0 ? { stray: decimalPoint, meant: group } : null
}

/** What a box makes of a text by the rules of its locale alone: "12.50" is 1250 in Germany. */
export const boxValue = (kind: NumberKind, text: string) =>
  parseNumber(text, shopRegion().region.locale, numberFormat(kind))

/**
 * Whether the box would make another number of a text than was meant: "1.5" in a box for whole
 * numbers, or "12.50" in one for amounts where a dot separates thousands. A separator at the end
 * does no harm.
 */
export function isMisplaced(kind: NumberKind, text: string) {
  const between = digitsOf(kind) === 0 ? /\d[.,'’\s]\d/ : /(^|\d)[.,'’\s]\d/ // ".5" are cents.
  if (kind === 'percent' || !between.test(text)) return false
  const number = text.replace(/[.,]\s*$/, '')
  const meant = numberOf(kind, number)
  return meant === null || meant !== boxValue(kind, number)
}

/**
 * Reads a number copied from Excel or a website, such as "1,500,000" or "150000.00", pasted
 * between what was in the box. Null if it's none.
 */
export function pastedNumber(kind: NumberKind, copied: string, before = '', after = '') {
  const { group } = shopRegion().numbers
  const ungrouped = (part: string) => (kind === 'percent' ? part : part.replaceAll(group, ''))
  const text = ungrouped(before) + copied + ungrouped(after)
  if (kind === 'percent') return numberOf(kind, text)
  const [sign, amount] = /^\s*([-−]?)(.*?)\s*$/s.exec(text)!.slice(1)
  const value =
    kind === 'money' ? moneyValue(parseMoney(tidyMoney(amount))) : parseCount(tidyCount(amount))
  if (Number.isNaN(value)) return null
  return sign ? -value : value
}
