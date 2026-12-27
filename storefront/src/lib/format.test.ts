import { expect, test } from 'vitest'

import {
  arrival,
  formatFee,
  formatMinutes,
  formatMoment,
  formatMoney,
  formatPhone,
  howLong,
  percentOff,
  phoneProblem,
} from './format'
import { listInput, listingSearch, readChoices, writeChoices } from './listing-search'

test('money and percentages', () => {
  expect(formatMoney(1_067_000)).toBe('1.067.000đ')
  expect(formatFee(0)).toBe('Miễn phí')
  expect(percentOff(459_000, 549_000)).toBe(16)
})

test('days are those in Vietnam', () => {
  const late = new Date('2026-12-27T18:30:00Z') // 28/12, 01:30 there.
  expect(arrival({ minDays: 3, maxDays: 5 }, late)).toBe('31/12 – 2/1')
  expect(arrival({ minDays: 1, maxDays: null }, late)).toBe('29/12')
  expect(arrival({ minDays: null, maxDays: null }, late)).toBeUndefined()
  expect(howLong({ minDays: 3, maxDays: 5 })).toBe('3–5 ngày')
  expect(formatMoment('2026-12-27T18:30:00Z')).toBe('28/12, 01:30')
})

test('how long there is to pay', () => {
  expect(formatMinutes(1440)).toBe('24 giờ')
  expect(formatMinutes(90)).toBe('1 giờ 30 phút')
  expect(formatMinutes(45)).toBe('45 phút')
})

test('phone numbers', () => {
  expect(phoneProblem('0901 234 567')).toBeUndefined()
  expect(phoneProblem('+84 901.234.567')).toBeUndefined()
  expect(phoneProblem('0901 23')).toBe('Số điện thoại còn thiếu 4 số.')
  expect(phoneProblem('09012345678')).toBe('Số điện thoại thừa 1 số.')
  expect(phoneProblem('024 3825 1234')).toBeUndefined()
  expect(phoneProblem('024 3825 123')).toBe('Số điện thoại còn thiếu 1 số.')
  expect(phoneProblem('0123456789')).toBe('Không có đầu số này. Kiểm tra lại số điện thoại.')
  expect(phoneProblem('090a234567')).toBe('Số điện thoại chỉ có chữ số.')
  expect(formatPhone('+84901234567')).toBe('0901 234 567')
})

test('filters survive the trip through the address', () => {
  const choices = [
    { name: 'Size', value: 'M' },
    { name: 'Tỉ lệ', value: '1:2' },
  ]
  expect(readChoices(writeChoices(choices))).toEqual(choices)
  expect(writeChoices([])).toBeUndefined()
  expect(readChoices('~:~Size')).toEqual([])
  const search = listingSearch.parse({ loc: 'Size:M', sap: 'nope', trang: 3 })
  expect(listInput(search)).toEqual({ values: ['Size:M'], sort: 'popular', pageSize: 72 })
})
