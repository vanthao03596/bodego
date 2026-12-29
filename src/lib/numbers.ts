import { parseNumber } from '@ui-sdk/core/number'

import { parseCount, tidyCount, wholeDigits } from './format'
import { moneyAmount, moneyDigits, moneyText, moneyValue, parseMoney, tidyMoney } from './money'
import { shopRegion } from './region'

/*
 * Forms keep what's in a number box as text, which their Zod schemas read. A box shows a
 * number, so these go from one to the other.
 */

/** `rate` is a percentage too, of tax: some have more decimals, such as 8.875% in New York City. */
export type NumberKind = 'whole' | 'money' | 'percent' | 'rate'

/** The most decimals it can have. */
export const digitsOf = (kind: NumberKind) =>
  kind === 'money' ? moneyDigits() : { whole: 0, percent: 2, rate: 4 }[kind]

const isPercent = (kind: NumberKind): kind is 'percent' | 'rate' =>
  kind === 'percent' || kind === 'rate'

export const numberFormat = (kind: NumberKind): Intl.NumberFormatOptions => ({
  minimumFractionDigits: kind === 'money' ? moneyDigits() : 0,
  maximumFractionDigits: digitsOf(kind),
  useGrouping: isPercent(kind) ? false : 'always',
})

/** What a box shows for hundredths of a percent: 1250 is "12,5", and 887.5 is "8,875". */
export const percentText = (hundredths: number) => numberText('rate', hundredths / 100)

export function numberText(kind: NumberKind, value: number | null) {
  if (value === null) return ''
  if (kind === 'money') return moneyText(moneyAmount(value))
  return isPercent(kind) ? shopRegion().numbers[kind].format(value) : String(value)
}

/** Null when it's empty or no number. */
export function numberOf(kind: NumberKind, text: string) {
  const clean = text.trim().replace('−', '-')
  if (clean === '') return null
  const value =
    kind === 'money'
      ? moneyValue(parseMoney(clean))
      : Number(
          isPercent(kind)
            ? clean.replace(/\s*%$/, '').replace(',', '.')
            : clean.replace(/^(-?)(.*)$/, (_, sign, digits) => sign + (wholeDigits(digits) ?? NaN)),
        )
  return Number.isFinite(value) ? value : null
}

/** The tax rate in a box, in hundredths of a percent as the API has it: "8.875" is 887.5. */
export const rateOf = (text: string) => Math.round((numberOf('rate', text) ?? 0) * 10_000) / 100

/**
 * The separator that means nothing in such a box, and the one that was meant: "150,000" is an
 * amount without cents, and "12.5" a percentage, whatever the locale says.
 */
export function straySeparator(kind: NumberKind) {
  const { group, decimalPoint } = shopRegion().numbers
  if (isPercent(kind)) return { stray: decimalPoint === ',' ? '.' : ',', meant: decimalPoint }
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
  if (isPercent(kind) || !between.test(text)) return false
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
  const ungrouped = (part: string) => (isPercent(kind) ? part : part.replaceAll(group, ''))
  const text = ungrouped(before) + copied + ungrouped(after)
  if (isPercent(kind)) return numberOf(kind, text)
  const [sign, amount] = /^\s*([-−]?)(.*?)\s*$/s.exec(text)!.slice(1)
  const value =
    kind === 'money' ? moneyValue(parseMoney(tidyMoney(amount))) : parseCount(tidyCount(amount))
  if (Number.isNaN(value)) return null
  return sign ? -value : value
}
