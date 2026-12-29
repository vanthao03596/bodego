import { z } from 'zod'

import { formatCount, wholeDigits } from './format'
import { moneyWriter, shopRegion } from './region'
import type { Region } from './region'
import { t } from './text'

/*
 * The API sends every amount as a whole number of the currency's smallest unit: 150000 is 150.000 ₫
 * in a shop that sells in Vietnamese dong, and $1,500.00 in one that sells in Singapore dollars.
 */

/** How many decimals amounts have. */
export const moneyDigits = () => shopRegion().region.currencyDigits
/** From the smallest unit to what people say: 1250 cents are 12.5 dollars. */
export const moneyValue = (amount: number) => amount / 10 ** moneyDigits()
/** And back. */
export const moneyAmount = (value: number) => Math.round(value * 10 ** moneyDigits())

export const formatMoney = (amount: number) => shopRegion().numbers.money.format(moneyValue(amount))
/** An amount from before the shop changed its currency, written as the shop's country does. */
export const formatMoneyIn = (style: Pick<Region, 'currency' | 'currencyDigits'>, amount: number) =>
  moneyWriter({ ...style, locale: shopRegion().region.locale }).format(
    amount / 10 ** style.currencyDigits,
  )
export const formatMoneyCompact = (amount: number) =>
  shopRegion().numbers.moneyCompact.format(moneyValue(amount))

/** An amount in an Excel file, where it's a number with cents that can be added up. */
export interface Amount {
  amount: number
}
export const amountCell = (amount: number | null): Amount | null =>
  amount === null ? null : { amount }

/** What a text box shows for an amount. */
export const moneyText = (amount: number | null) =>
  amount === null ? '' : shopRegion().numbers.amount.format(moneyValue(amount))

/** Without the currency before or after it, by its symbol or its code. */
function bareAmount(text: string) {
  const { region, numbers } = shopRegion()
  const names = [
    numbers.symbol,
    region.currency,
    ...(region.currency === 'VND' ? [t('vnđ'), t('đ')] : []),
  ]
  const bare = text.trim()
  const small = bare.toLowerCase()
  for (const name of names.map((one) => one.toLowerCase())) {
    if (small.endsWith(name)) return bare.slice(0, -name.length).trim()
    if (small.startsWith(name)) return bare.slice(name.length).trim()
  }
  return bare
}

/** Splits "1.234,50" before the cents. */
function splitCents(text: string) {
  const [, whole, separator, cents] = /^(.*)([.,])(\d+)$/s.exec(text) ?? []
  // Two of the same separate thousands: 1,234,567.
  if (separator === undefined || whole.includes(separator)) return [text]
  // "12.50" and "12,50" are the same everywhere.
  if (cents.length <= moneyDigits()) return [whole || '0', cents]
  if (separator !== shopRegion().numbers.decimalPoint) return [text]
  // In Singapore "1.500" would be 1.50, but someone from Vietnam means 1500. Better to ask.
  return cents.length === 3 && /^[1-9]\d{0,2}$/.test(whole) ? [] : [whole, cents]
}

/**
 * Reads "150000", "150,000", "150.000" and "$1,234.50", the way the shop's country writes them or
 * another one. NaN if it's no amount, such as "1.5" in a currency without cents, or isn't clear.
 */
export function parseMoney(text: string) {
  const bare = bareAmount(text)
  const [whole = '', cents = '0'] = moneyDigits() === 0 ? [bare] : splitCents(bare)
  const amount = moneyAmount(Number(`${wholeDigits(whole) ?? NaN}.${cents}`))
  return amount <= 1e15 ? amount : NaN
}

/** Tidies up an amount as Excel copies it: "150000.00" becomes "150.000". */
export function tidyMoney(text: string) {
  const amount = parseMoney(moneyDigits() === 0 ? bareAmount(text).replace(/[.,]00?$/, '') : text)
  return Number.isNaN(amount) ? text : moneyText(amount)
}

/** What to say about a text that is no amount. */
export const amountProblem = () =>
  moneyDigits() === 0
    ? t('Nhập số tiền.')
    : t('Nhập số tiền, ví dụ {example}.', { example: moneyText(123_450) })

/** Form text to a number: null when empty, NaN never gets through. */
export const optionalMoney = z.string().transform((text, context) => {
  if (text.trim() === '') return null
  const amount = parseMoney(text)
  if (Number.isNaN(amount)) context.addIssue({ code: 'custom', message: amountProblem() })
  return amount
})

export const requiredMoney = z.string().transform((text, context) => {
  const amount = parseMoney(text)
  if (Number.isNaN(amount)) context.addIssue({ code: 'custom', message: amountProblem() })
  return amount
})

/** Form text to a whole number, or null when empty. */
export const optionalWhole = (min = 1) =>
  z.string().transform((text, context) => {
    if (text.trim() === '') return null
    const value = Number(text)
    if (!Number.isInteger(value) || value < min || value > 1_000_000_000) {
      context.addIssue({ code: 'custom', message: t('Nhập số nguyên từ {min} trở lên.', { min }) })
    }
    return value
  })

/** Form text to a whole number. Empty is 0. */
export const wholeField = (min: number, max: number, message?: string) =>
  z.string().transform((text, context) => {
    const value = Number(text)
    if (!Number.isInteger(value) || value < min || value > max) {
      const range = { min, max: formatCount(max) }
      context.addIssue({
        code: 'custom',
        message: message ?? t('Nhập từ {min} đến {max}.', range),
      })
    }
    return value
  })

export const wholeText = (value: number | null | undefined) => (value ?? '').toString()
