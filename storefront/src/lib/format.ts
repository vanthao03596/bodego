const digits = new Intl.NumberFormat('vi-VN')

export const formatMoney = (amount: number) => `${digits.format(amount)}đ`

/** For what may cost nothing. */
export const formatFee = (amount: number) => (amount === 0 ? 'Miễn phí' : formatMoney(amount))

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
  return all.length > 0 ? `${all.join('–')} ngày` : undefined
}

/** "24 giờ", "1 giờ 30 phút". */
export const formatMinutes = (minutes: number) =>
  [
    minutes >= 60 && `${digits.format(Math.floor(minutes / 60))} giờ`,
    minutes % 60 > 0 && `${minutes % 60} phút`,
  ]
    .filter(Boolean)
    .join(' ')

/** 0901 234 567 */
export const formatPhone = (phone: string) =>
  phone.replace(/^\+84/, '0').replace(/^(\d{4})(\d{3})(\d{3})$/, '$1 $2 $3')

/** What's wrong with a phone number, or undefined if it could be one. */
export function phoneProblem(text: string) {
  const number = text.replaceAll(/[\s.()-]/g, '').replace(/^(\+|00)84/, '0')
  if (!number) return 'Nhập số điện thoại để shop gọi khi giao.'
  if (/^\+[1-9]\d{7,14}$/.test(number)) return undefined // From abroad.
  if (!/^\d+$/.test(number)) return 'Số điện thoại chỉ có chữ số.'
  if (!number.startsWith('0')) return 'Số điện thoại bắt đầu bằng số 0.'
  // Landlines, such as 024 3825 1234, have one digit more than mobile numbers.
  const length = number.startsWith('02') ? 11 : 10
  if (number.length < length) return `Số điện thoại còn thiếu ${length - number.length} số.`
  if (number.length > length) return `Số điện thoại thừa ${number.length - length} số.`
  if (!/^0[235789]/.test(number)) return 'Không có đầu số này. Kiểm tra lại số điện thoại.'
  return undefined
}

/** What's wrong with an email address, or undefined if it could be one. Nobody has to leave one. */
export function emailProblem(text: string) {
  const address = text.trim()
  if (!address || /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(address)) return undefined
  return address.includes('@')
    ? 'Email này chưa đúng. Sửa lại hoặc để trống.'
    : 'Email còn thiếu @. Sửa lại hoặc để trống.'
}
