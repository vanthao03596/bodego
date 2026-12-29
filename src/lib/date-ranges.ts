import { addDays, endOfMonth, startOfMonth } from '@ui-sdk/core/date'
import { t } from './text'

export type DateRange = [from: string, to: string]

/** The ranges people ask for most, both days included. */
export function rangePresets(now: string): { label: string; range: DateRange }[] {
  const lastMonth = addDays(startOfMonth(now), -1)
  return [
    { label: t('Hôm nay'), range: [now, now] },
    { label: t('Hôm qua'), range: [addDays(now, -1), addDays(now, -1)] },
    { label: t('7 ngày qua'), range: [addDays(now, -6), now] },
    { label: t('30 ngày qua'), range: [addDays(now, -29), now] },
    { label: t('Tháng này'), range: [startOfMonth(now), endOfMonth(now)] },
    { label: t('Tháng trước'), range: [startOfMonth(lastMonth), lastMonth] },
  ]
}
