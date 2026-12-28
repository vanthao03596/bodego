import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, expect, test } from 'vitest'

import { emailProblem, formatCountry, formatMinutes, howLong, phoneProblem } from '../lib/format'
import { moneyOf } from '../lib/money'
import { m, speak } from '.'

afterEach(() => speak('vi'))

test('no page has a text of its own', () => {
  const found = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.'))
    .filter((name) => !name.endsWith('messages/vi.tsx'))
    .flatMap((name) => {
      const code = readFileSync(`src/${name}`, 'utf8').replaceAll(/\/\*.*?\*\/|\/\/ .*/gs, '')
      // A letter that only Vietnamese has, in a word.
      const words = code.match(/\p{L}*(?:\p{L}[À-ỹ]|[À-ỹ]\p{L})\p{L}*/gu) ?? []
      return words.map((word) => `${name}: ${word}`)
    })
  expect(found).toEqual([])
})

test('counts in English', () => {
  speak('en')
  expect(howLong({ minDays: 1, maxDays: 1 })).toBe('1 day')
  expect(howLong({ minDays: 1, maxDays: 2 })).toBe('1–2 days')
  expect(formatMinutes(90)).toBe('1 hour 30 minutes')
  expect(m.products(1)).toBe('1 product')
  expect(m.layout.cart(0)).toBe('Cart')
  expect(m.layout.cart(2)).toBe('Cart, 2 items')
  expect(m.listing.more(1)).toBe('Show 1 more product')
})

test('writes what the shop entered into English sentences', () => {
  speak('en')
  expect(m.product.choose('Size')).toBe('Choose size')
  expect(m.address.enter('Postcode')).toBe('Enter the postcode.')
  expect(m.address.enter('ZIP code')).toBe('Enter the ZIP code.')
  expect(m.returns.declined('')).toBe("We can't accept this request.")
  expect(m.returns.declined('Worn')).toBe("We can't accept this request: Worn")
  expect(formatCountry('DE')).toBe('Germany')
})

test('an English shop in Vietnam', () => {
  speak('en')
  const shop = { locale: 'vi-VN', currency: 'VND', currencyDigits: 0 }
  expect(moneyOf(shop).formatFee(0)).toBe('Free')
  expect(phoneProblem('0901 23', 'VN')).toBe('4 digits are missing from this phone number.')
  expect(phoneProblem('09012345678', 'VN')).toBe('This phone number has 1 digit too many.')
  expect(emailProblem('an.gmail.com')).toBe(
    'This email address has no @. Correct it or leave it empty.',
  )
})

test('says how to pay in one line', () => {
  expect(m.payBy(['cod', 'bank_transfer'])).toBe('Trả tiền khi nhận hàng hoặc chuyển khoản')
  expect(m.payBy(['online'])).toBe('Trả bằng thẻ')
  speak('en')
  expect(m.payBy(['cod', 'bank_transfer', 'online'])).toBe(
    'Cash on delivery, bank transfer, or card',
  )
})
