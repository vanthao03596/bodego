import { language, m } from '../messages'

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
  return all.length > 0 ? m.days(all) : undefined
}

/** "24 giờ", "1 giờ 30 phút". */
export const formatMinutes = (minutes: number) =>
  [minutes >= 60 && m.hours(Math.floor(minutes / 60)), minutes % 60 > 0 && m.minutes(minutes % 60)]
    .filter(Boolean)
    .join(' ')

/** "Singapore", from SG. */
export const formatCountry = (code: string) =>
  new Intl.DisplayNames(language, { type: 'region' }).of(code) ?? code

/**
 * What's wrong with a phone number, or undefined if it could be one. Without a country code it's from
 * the shop's country. Only Vietnamese numbers are checked here: the API knows the others.
 */
export function phoneProblem(text: string, country: string) {
  const say = m.phoneProblems
  const number = text.replaceAll(/[\s.()-]/g, '').replace(/^(\+|00)84/, '0')
  if (!number) return say.missing
  if (country !== 'VN') return undefined
  if (/^\+[1-9]\d{7,14}$/.test(number)) return undefined // From abroad.
  if (!/^\d+$/.test(number)) return say.notDigits
  if (!number.startsWith('0')) return say.noZero
  // Landlines, such as 024 3825 1234, have one digit more than mobile numbers.
  const length = number.startsWith('02') ? 11 : 10
  if (number.length < length) return say.tooShort(length - number.length)
  if (number.length > length) return say.tooLong(number.length - length)
  if (!/^0[235789]/.test(number)) return say.unknown
  return undefined
}

/** What's wrong with an email address, or undefined if it could be one. Nobody has to leave one. */
export function emailProblem(text: string) {
  const address = text.trim()
  if (!address || /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(address)) return undefined
  return address.includes('@') ? m.emailProblems.wrong : m.emailProblems.noAt
}
