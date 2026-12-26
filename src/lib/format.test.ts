import { expect, it } from 'vitest'

import { formatChange, formatDate, formatDateTime, formatDayShort } from './format'

it('writes dates, times and changes as Vietnamese does', () => {
  // Without a zone, these are read as local time.
  expect(formatDate('2026-12-05T21:07:00')).toBe('05/12/2026')
  expect(formatDateTime('2026-12-05T21:07:00')).toBe('21:07 05/12/2026')
  expect(formatDayShort('2026-12-05')).toBe('5/12')
  expect(formatChange(1125, 1000)).toBe('+12,5%')
  expect(formatChange(0, 0)).toBe('Không đổi')
})
