import { expect, it } from 'vitest'

import {
  formatChange,
  formatDate,
  formatDateTime,
  formatDayShort,
  formatPhone,
  parseCount,
  tidyCount,
} from './format'

it('writes dates, times and changes as Vietnamese does', () => {
  // Without a zone, these are read as local time.
  expect(formatDate('2026-12-05T21:07:00')).toBe('05/12/2026')
  expect(formatDateTime('2026-12-05T21:07:00')).toBe('21:07 05/12/2026')
  expect(formatDayShort('2026-12-05')).toBe('5/12')
  expect(formatChange(1125, 1000)).toBe('+12,5%')
  expect(formatChange(0, 0)).toBe('Không đổi')
})

it('reads whole numbers as people and spreadsheets write them', () => {
  for (const text of ['1200', '1,200', '1.200', '1 200', '1200.00', '1.200,0']) {
    expect(tidyCount(text)).toBe('1.200')
  }
  expect(parseCount('1.200')).toBe(1200)
  for (const text of ['-3', '1,5', 'abc', '']) {
    expect(tidyCount(text)).toBe(text)
    expect(parseCount(text)).toBeNaN()
  }
})

it('writes only Vietnamese phone numbers without the country code', () => {
  expect(formatPhone('+84901234567')).toBe('0901234567')
  expect(formatPhone('+14155550100')).toBe('+14155550100')
  expect(formatPhone('0901234567')).toBe('0901234567')
})
