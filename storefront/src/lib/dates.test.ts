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

test('a day long ago has its year', () => {
  const past = (dateFormat: Shop['dateFormat'], now: string) =>
    createDates({ timezone: 'Asia/Ho_Chi_Minh', timeFormat: '24h', dateFormat }).formatPast(
      '2026-12-31T16:30:00Z', // Half an hour before the new year there.
      new Date(now),
    )
  expect(past('dd/MM/yyyy', '2026-12-31T16:59:00Z')).toBe('31/12')
  expect(past('dd/MM/yyyy', '2026-12-31T17:00:00Z')).toBe('31/12/2026')
  expect(past('MM/dd/yyyy', '2027-06-01T00:00:00Z')).toBe('12/31/2026')
  expect(past('dd.MM.yyyy', '2027-06-01T00:00:00Z')).toBe('31.12.2026')
  expect(past('dd-MM-yyyy', '2027-06-01T00:00:00Z')).toBe('31-12-2026')
  expect(past('yyyy-MM-dd', '2027-06-01T00:00:00Z')).toBe('2026-12-31')
})
