import { addDays, endOfMonth, startOfMonth } from '@ui-sdk/core/date'
import { m } from './text'

export type DateRange = [from: string, to: string]

/** The ranges people ask for most, both days included. */
export function rangePresets(now: string): { label: string; range: DateRange }[] {
  const lastMonth = addDays(startOfMonth(now), -1)
  return [
    { label: m.today(), range: [now, now] },
    { label: m.yesterday(), range: [addDays(now, -1), addDays(now, -1)] },
    { label: m.last_7_days(), range: [addDays(now, -6), now] },
    { label: m.last_30_days(), range: [addDays(now, -29), now] },
    { label: m.this_month(), range: [startOfMonth(now), endOfMonth(now)] },
    { label: m.last_month(), range: [startOfMonth(lastMonth), lastMonth] },
  ]
}
