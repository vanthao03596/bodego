import { afterEach, expect, it } from 'vitest'

import {
  formatDateTime,
  formatDay,
  formatDayLong,
  formatDayShort,
  formatMonth,
  fromLocalInput,
  toLocalInput,
} from './format'
import { applyRegion, shopRegion, wallClock } from './region'
import type { DateFormat } from './region'

const vietnam = shopRegion().region
afterEach(() => applyRegion(vietnam))

// 01:30 on the 28th in Vietnam, still the 27th in Paris.
const late = '2026-12-27T18:30:00.000Z'

it('shows and reads times in the zone of the shop, not of the computer', () => {
  expect(formatDateTime(late)).toBe('01:30 28/12/2026')
  expect(toLocalInput(late)).toBe('2026-12-28T01:30')
  expect(fromLocalInput('2026-12-28T01:30').toISOString()).toBe(late)

  applyRegion({ ...vietnam, timezone: 'Europe/Paris', dateFormat: 'yyyy-MM-dd', timeFormat: '12h' })
  expect(formatDateTime(late)).toBe('7:30 CH 2026-12-27')
  expect(fromLocalInput('2026-12-27T19:30').toISOString()).toBe(late)
  // Noon and midnight are 12 on such a clock.
  expect(formatDateTime('2026-12-27T11:05:00Z')).toBe('12:05 CH 2026-12-27')
  expect(formatDateTime('2026-12-26T23:05:00Z')).toBe('12:05 SA 2026-12-27')
})

it('leaves a day without a time on that day in every zone', () => {
  expect(formatDayLong('2026-12-28')).toBe('Thứ Hai, 28/12')
  applyRegion({ ...vietnam, timezone: 'America/Los_Angeles', dateFormat: 'dd-MM-yyyy' })
  expect(formatDay('2026-12-28')).toBe('28-12-2026')
  expect(formatDayLong('2026-12-28')).toBe('Thứ Hai, 28-12')
  expect(formatDayShort('2026-12-05')).toBe('5-12')
  expect(formatMonth('2026-12-01')).toBe('12-2026')
})

it('writes the parts of a date in the order that was chosen', () => {
  const days = (dateFormat: DateFormat) => {
    applyRegion({ ...vietnam, dateFormat })
    return [formatDay, formatDayShort, formatMonth].map((write) => write('2026-12-05'))
  }
  expect(days('dd/MM/yyyy')).toEqual(['05/12/2026', '5/12', '12/2026'])
  expect(days('MM/dd/yyyy')).toEqual(['12/05/2026', '12/5', '12/2026'])
  expect(days('dd.MM.yyyy')).toEqual(['05.12.2026', '5.12', '12.2026'])
  expect(days('yyyy-MM-dd')).toEqual(['2026-12-05', '12-05', '2026-12'])
})

it('finds the moment also where clocks change', () => {
  const { at, when } = wallClock('Europe/Paris')
  expect(when('2026-03-28T12:00').toISOString()).toBe('2026-03-28T11:00:00.000Z')
  expect(when('2026-03-29T12:00').toISOString()).toBe('2026-03-29T10:00:00.000Z')
  // From 2 to 3 in the morning there is no such time, and in October it comes twice.
  expect(when('2026-03-29T02:30').toISOString()).toBe('2026-03-29T01:30:00.000Z')
  expect(when('2026-10-25T02:30').toISOString()).toBe('2026-10-25T00:30:00.000Z')
  expect(at(new Date('2026-10-25T01:30:00Z')).toISOString()).toBe('2026-10-25T02:30:00.000Z')
})
