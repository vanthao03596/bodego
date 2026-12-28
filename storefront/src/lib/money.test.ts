import { expect, test } from 'vitest'

import { moneyOf } from './money'

test('amounts in Vietnam', () => {
  const { formatMoney, formatFee, plainMoney } = moneyOf({
    locale: 'vi-VN',
    currency: 'VND',
    currencyDigits: 0,
  })
  expect(formatMoney(1_067_000)).toBe('1.067.000đ')
  expect(formatFee(0)).toBe('Miễn phí')
  expect(formatFee(30_000)).toBe('30.000đ')
  expect(plainMoney(1_067_000)).toBe('1067000')
})

test('amounts elsewhere', () => {
  const singapore = moneyOf({ locale: 'en-SG', currency: 'SGD', currencyDigits: 2 })
  expect(singapore.formatMoney(123_450)).toBe('$1,234.50')
  expect(singapore.formatFee(5)).toBe('$0.05')
  expect(singapore.plainMoney(123_450)).toBe('1234.50')

  const germany = moneyOf({ locale: 'de-DE', currency: 'EUR', currencyDigits: 2 })
  expect(germany.formatMoney(123_450)).toBe('1.234,50\u00a0€')
})
