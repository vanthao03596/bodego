import { expect, test } from 'vitest'

import { createDates } from './dates'
import type { Shop } from './shop'

const late = new Date('2026-12-27T18:30:00Z') // 28/12, 01:30 in Vietnam.

test('days are those of the shop', () => {
  const { arrival, formatMoment } = createDates({
    timezone: 'Asia/Ho_Chi_Minh',
    dateFormat: 'dd/MM/yyyy',
    timeFormat: '24h',
  })
  expect(arrival({ minDays: 3, maxDays: 5 }, late)).toBe('31/12 – 2/1')
  expect(arrival({ minDays: 1, maxDays: null }, late)).toBe('29/12')
  expect(arrival({ minDays: null, maxDays: null }, late)).toBeUndefined()
  expect(formatMoment(late.toISOString())).toBe('28/12, 01:30')
})

test('days and times are written the way the shop chose', () => {
  const paris = { timezone: 'Europe/Paris', timeFormat: '12h' } as const
  const moment = (dateFormat: Shop['dateFormat']) =>
    createDates({ ...paris, dateFormat }).formatMoment(late.toISOString())
  expect(moment('MM/dd/yyyy')).toBe('12/27, 7:30 CH')
  expect(moment('dd.MM.yyyy')).toBe('27.12., 7:30 CH')
  expect(moment('dd-MM-yyyy')).toBe('27-12, 7:30 CH')
  expect(moment('yyyy-MM-dd')).toBe('12-27, 7:30 CH')
})
