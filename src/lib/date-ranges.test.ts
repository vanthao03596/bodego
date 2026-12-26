import { expect, it } from 'vitest'

import { rangePresets } from './date-ranges'

it('counts both days of a range, and crosses months and years', () => {
  const ranges = Object.fromEntries(rangePresets('2027-01-03').map((p) => [p.label, p.range]))
  expect(ranges).toEqual({
    'Hôm nay': ['2027-01-03', '2027-01-03'],
    'Hôm qua': ['2027-01-02', '2027-01-02'],
    '7 ngày qua': ['2026-12-28', '2027-01-03'],
    '30 ngày qua': ['2026-12-05', '2027-01-03'],
    'Tháng này': ['2027-01-01', '2027-01-31'],
    'Tháng trước': ['2026-12-01', '2026-12-31'],
  })
})
