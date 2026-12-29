import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, expect, test } from 'vitest'

import { m } from '../paraglide/messages'
import { baseLocale, locales, overwriteGetLocale } from '../paraglide/runtime'
import {
  emailProblem,
  formatCountry,
  formatMinutes,
  howLong,
  phoneProblem,
  withinSentence,
} from './format'
import { moneyOf } from './money'
import { payBy } from './payment'

const inEnglish = () => overwriteGetLocale(() => 'en')
afterEach(() => overwriteGetLocale(() => baseLocale))

const code = readdirSync('src', { recursive: true, encoding: 'utf8' })
  .filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.'))
  .filter((name) => !name.startsWith('paraglide/'))
  .map((name) => ({ name, text: readFileSync(`src/${name}`, 'utf8') }))

// `inlang check` finds what a language lacks. These two it can't see.
test('no page has a text of its own', () => {
  const found = code.flatMap(({ name, text }) => {
    // A letter that only Vietnamese has, in a word.
    const words = text
      .replaceAll(/\/\*.*?\*\/|\/\/ .*/gs, '')
      .match(/\p{L}*(?:\p{L}[À-ỹ]|[À-ỹ]\p{L})\p{L}*/gu)
    return (words ?? []).map((word) => `${name}: ${word}`)
  })
  expect(found).toEqual([])
})

test('every message is shown somewhere', () => {
  const used = new Set(code.flatMap(({ text }) => text.match(/\bm\.\w+/g) ?? []))
  const messages = JSON.parse(readFileSync(`messages/${baseLocale}.json`, 'utf8'))
  const keys = Object.keys(messages).filter((key) => key !== '$schema')
  expect(keys.filter((key) => !used.has(`m.${key}`))).toEqual([])
})

// The API looks for this in the transfers that arrive: `orderCode` in api/internal/payment/transfers.go.
test('a transfer says which order it is for, in every language', () => {
  for (const locale of locales) {
    expect(m.transfer_reference({ number: '1042' }, { locale })).toMatch(/^(DH|Order) ?1042$/)
  }
})

test('the website has every language that a shop can choose', () => {
  const files = readdirSync('../api/internal/text/messages')
  expect(locales).toEqual(expect.arrayContaining(files.map((name) => name.slice(0, -5))))
})

test('counts in English', () => {
  inEnglish()
  expect(howLong({ minDays: 1, maxDays: 1 })).toBe('1 day')
  expect(howLong({ minDays: 1, maxDays: 2 })).toBe('1–2 days')
  expect(formatMinutes(90)).toBe('1 hour 30 minutes')
  expect(m.products({ count: 1 })).toBe('1 product')
  expect(m.layout_cart({ count: 1 })).toBe('Cart, 1 item')
  expect(m.layout_cart({ count: 2 })).toBe('Cart, 2 items')
  expect(m.listing_more({ count: 1 })).toBe('Show 1 more product')
})

test('writes names that the shop chose into English sentences', () => {
  expect(withinSentence('Size')).toBe('size')
  expect(withinSentence('Postcode')).toBe('postcode')
  expect(withinSentence('ZIP code')).toBe('ZIP code')
  inEnglish()
  expect(formatCountry('DE')).toBe('Germany')
})

test('an English page of a shop in Vietnam', () => {
  inEnglish()
  const shop = { locale: 'vi-VN', currency: 'VND', currencyDigits: 0 }
  expect(moneyOf(shop).formatFee(0)).toBe('Free')
  expect(phoneProblem('0901 23', 'VN')).toBe('4 digits are missing from this phone number.')
  expect(phoneProblem('09012345678', 'VN')).toBe('This phone number has 1 digit too many.')
  expect(emailProblem('an.gmail.com')).toBe(
    'This email address has no @. Correct it or leave it empty.',
  )
})

test('says how to pay in one line', () => {
  expect(payBy(['cod', 'bank_transfer'])).toBe('Trả tiền khi nhận hàng hoặc chuyển khoản')
  expect(payBy(['online'])).toBe('Trả bằng thẻ')
  inEnglish()
  expect(payBy(['cod', 'bank_transfer', 'online'])).toBe('Cash on delivery, bank transfer, or card')
})
