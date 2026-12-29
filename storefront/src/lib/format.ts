import { m } from '../paraglide/messages'
import { getLocale } from '../paraglide/runtime'

/** How much less than before, in percent, rounded down so that it never promises too much. */
export const percentOff = (price: number, before: number) =>
  Math.floor(((before - price) / before) * 100)

interface Days {
  minDays: number | null
  maxDays: number | null
}

/** "3–5 ngày". */
export function howLong({ minDays, maxDays }: Days) {
  const all = [...new Set([minDays, maxDays].filter((days) => days !== null))]
  return all.length > 0 ? m.days({ range: all.join('–'), most: all[all.length - 1] }) : undefined
}

/** "24 giờ", "1 giờ 30 phút". */
export const formatMinutes = (minutes: number) =>
  [
    minutes >= 60 && m.hours({ count: Math.floor(minutes / 60) }),
    minutes % 60 > 0 && m.minutes({ count: minutes % 60 }),
  ]
    .filter(Boolean)
    .join(' ')

/** How a name such as "Mã ZIP" or "Postcode" is written inside of a sentence. "ZIP code" stays. */
export const withinSentence = (name: string) =>
  name.replace(/^\p{Lu}(?=\p{Ll}|\s|$)/u, (letter) => letter.toLowerCase())

/** "Singapore", from SG. */
export const formatCountry = (code: string) =>
  new Intl.DisplayNames(getLocale(), { type: 'region' }).of(code) ?? code

/**
 * What's wrong with a phone number, or undefined if it could be one. Without a country code it's from
 * the shop's country. Only Vietnamese numbers are checked here: the API knows the others.
 */
export function phoneProblem(text: string, country: string) {
  const number = text.replaceAll(/[\s.()-]/g, '').replace(/^(\+|00)84/, '0')
  if (!number) return m.phone_problems_missing()
  if (country !== 'VN') return undefined
  if (/^\+[1-9]\d{7,14}$/.test(number)) return undefined // From abroad.
  if (!/^\d+$/.test(number)) return m.phone_problems_not_digits()
  if (!number.startsWith('0')) return m.phone_problems_no_zero()
  // Landlines, such as 024 3825 1234, have one digit more than mobile numbers.
  const length = number.startsWith('02') ? 11 : 10
  if (number.length < length) return m.phone_problems_too_short({ count: length - number.length })
  if (number.length > length) return m.phone_problems_too_long({ count: number.length - length })
  if (!/^0[235789]/.test(number)) return m.phone_problems_unknown()
  return undefined
}

/** What's wrong with an email address, or undefined if it could be one. Nobody has to leave one. */
export function emailProblem(text: string) {
  const address = text.trim()
  if (!address || /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(address)) return undefined
  return address.includes('@') ? m.email_problems_wrong() : m.email_problems_no_at()
}
