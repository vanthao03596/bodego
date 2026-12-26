import { z } from 'zod'

import { appConfig } from '../config/app'
import { wholeDigits } from './format'

/*
 * The API sends every amount as a whole number of the currency's smallest unit:
 * 150000 is 150.000 ₫, but would be 1.500,00 $.
 */

const formatter = new Intl.NumberFormat(appConfig.locale, {
  style: 'currency',
  currency: appConfig.currency,
})
export const moneyDigits = formatter.resolvedOptions().maximumFractionDigits ?? 0
// With cents, `parseMoney` reads the dot as the decimal separator.
const plain = new Intl.NumberFormat(moneyDigits === 0 ? appConfig.locale : 'en-US', {
  minimumFractionDigits: moneyDigits,
  maximumFractionDigits: moneyDigits,
})
const compact = new Intl.NumberFormat(appConfig.locale, {
  style: 'currency',
  currency: appConfig.currency,
  notation: 'compact',
  maximumFractionDigits: 1,
})

export const formatMoney = (amount: number) => formatter.format(amount / 10 ** moneyDigits)
export const formatMoneyCompact = (amount: number) => compact.format(amount / 10 ** moneyDigits)

/** What a text box shows for an amount. */
export const moneyText = (amount: number | null | undefined) =>
  amount === null || amount === undefined ? '' : plain.format(amount / 10 ** moneyDigits)

/**
 * Reads "150000", "150,000" and, for currencies without cents, "150.000". NaN if
 * it's no amount, such as "1.5" or "199.99" in a currency without cents.
 */
export function parseMoney(text: string) {
  const [whole, cents = '0'] =
    moneyDigits === 0 ? [text.replace(/\s*[₫đ]\s*$/, '')] : text.split(/\.(?=\d+\s*$)/)
  const amount = Math.round(Number(`${wholeDigits(whole) ?? NaN}.${cents}`) * 10 ** moneyDigits)
  return amount <= 1e15 ? amount : NaN
}

/** Tidies up an amount as Excel copies it: "150000.00" becomes "150.000". */
export function tidyMoney(text: string) {
  const amount = parseMoney(moneyDigits === 0 ? text.replace(/[.,]00?$/, '') : text)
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
