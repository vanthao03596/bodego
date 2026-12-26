import { addDays, endOfMonth, startOfMonth } from '@ui-sdk/core/date'

export type DateRange = [from: string, to: string]

/** The ranges people ask for most, both days included. */
export function rangePresets(now: string): { label: string; range: DateRange }[] {
  const lastMonth = addDays(startOfMonth(now), -1)
  return [
    { label: 'Hôm nay', range: [now, now] },
    { label: 'Hôm qua', range: [addDays(now, -1), addDays(now, -1)] },
    { label: '7 ngày qua', range: [addDays(now, -6), now] },
    { label: '30 ngày qua', range: [addDays(now, -29), now] },
    { label: 'Tháng này', range: [startOfMonth(now), endOfMonth(now)] },
    { label: 'Tháng trước', range: [startOfMonth(lastMonth), lastMonth] },
  ]
}
