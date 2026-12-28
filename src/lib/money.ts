import { z } from 'zod'

import { wholeDigits } from './format'
import { shopRegion } from './region'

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
export const formatMoneyCompact = (amount: number) =>
  shopRegion().numbers.moneyCompact.format(moneyValue(amount))

/** An amount in an Excel file, where it's a number with cents that can be added up. */
export interface Amount {
  amount: number
}
export const amountCell = (amount: number | null): Amount | null =>
  amount === null ? null : { amount }

/** What a text box shows for an amount. */
export const moneyText = (amount: number | null | undefined) =>
  amount === null || amount === undefined
    ? ''
    : shopRegion().numbers.amount.format(moneyValue(amount))

/** Without the currency before or after it, by its symbol or its code. */
function bareAmount(text: string) {
  const { region, numbers } = shopRegion()
  const names = [
    numbers.symbol,
    region.currency,
    ...(region.currency === 'VND' ? ['vnđ', 'đ'] : []),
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
  // "12.50" and "12,50" are the same everywhere. Which one goes before three digits depends.
  return cents.length <= moneyDigits() || separator === shopRegion().numbers.decimalPoint
    ? [whole, cents]
    : [text]
}

/**
 * Reads "150000", "150,000", "150.000" and "$1,234.50", the way the shop's country writes them or
 * another one. NaN if it's no amount, such as "1.5" in a currency without cents.
 */
export function parseMoney(text: string) {
  const bare = bareAmount(text)
  const [whole, cents = '0'] = moneyDigits() === 0 ? [bare] : splitCents(bare)
  const amount = moneyAmount(Number(`${wholeDigits(whole) ?? NaN}.${cents}`))
  return amount <= 1e15 ? amount : NaN
}

/** Tidies up an amount as Excel copies it: "150000.00" becomes "150.000". */
export function tidyMoney(text: string) {
  const amount = parseMoney(moneyDigits() === 0 ? bareAmount(text).replace(/[.,]00?$/, '') : text)
  return Number.isNaN(amount) ? text : moneyText(amount)
}

/** Form text to a number: null when empty, NaN never gets through. */
export const optionalMoney = z.string().transform((text, context) => {
  if (text.trim() === '') return null
  const amount = parseMoney(text)
  if (Number.isNaN(amount)) context.addIssue({ code: 'custom', message: 'Nhập số tiền.' })
  return amount
})

export const requiredMoney = z.string().transform((text, context) => {
  const amount = parseMoney(text)
  if (Number.isNaN(amount)) context.addIssue({ code: 'custom', message: 'Nhập số tiền.' })
  return amount
})

/** Form text to a whole number, or null when empty. */
export const optionalWhole = (min = 1) =>
  z.string().transform((text, context) => {
    if (text.trim() === '') return null
    const value = Number(text)
    if (!Number.isInteger(value) || value < min || value > 1_000_000_000) {
      context.addIssue({ code: 'custom', message: `Nhập số nguyên từ ${min} trở lên.` })
    }
    return value
  })

export const wholeText = (value: number | null | undefined) => (value ?? '').toString()
