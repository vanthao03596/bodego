import { useQuery } from '@tanstack/react-query'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { addDays } from '@ui-sdk/core/date'
import type { ReactNode } from 'react'

import { DateRangeField } from '../../components/date-range-field'
import { ChoiceField, RecordField } from '../../components/form-fields'
import type { DateRange } from '../../lib/date-ranges'
import { today } from '../../lib/format'
import { allChannelsQuery } from '../channels/api'
import { dashboardComparisons, dashboardRanges, periodDefaults } from './model'
import type { DashboardComparison, DashboardPeriod } from './model'
import { t } from '../../lib/text'

/** `custom` is any range of days, chosen on a calendar. */
const rangeChoices = [...dashboardRanges, 'custom'] as const
const rangeLabels: Record<(typeof rangeChoices)[number], string> = {
  today: t('Hôm nay'),
  '7d': t('7 ngày'),
  '30d': t('30 ngày'),
  '90d': t('90 ngày'),
  month: t('Tháng này'),
  last_month: t('Tháng trước'),
  quarter: t('Quý này'),
  last_quarter: t('Quý trước'),
  year: t('Năm nay'),
  custom: t('Tự chọn ngày'),
}

const comparisonLabels: Record<DashboardComparison, string> = {
  previous: t('So với kỳ trước'),
  year: t('So với năm trước'),
}

/** The API refuses more than a year, and there is nothing to tell about days to come. */
export function withinAYear([from, to]: DateRange, now: string): DateRange {
  const last = to < now ? to : now
  const first = from < last ? from : last
  const earliest = addDays(last, -365)
  return [first > earliest ? first : earliest, last]
}

interface PeriodPickerProps {
  /** The days on screen. */
  shown: { from: string; to: string }
  /** False for a report that isn't compared with another period. */
  comparable?: boolean
  /** False for a report that has nothing to do with the sales channels. */
  channels?: boolean
  /** More filters, before the others. */
  children?: ReactNode
}

/**
 * Which days and which channel the numbers are about, and what they are compared with.
 * For any route whose search has `periodSearch`.
 */
export function PeriodPicker({
  shown,
  comparable = true,
  channels: byChannel = true,
  children,
}: PeriodPickerProps) {
  const search = useSearch({ strict: false, structuralSharing: false })
  const { range, from, to, compare, channelId } = {
    ...periodDefaults,
    ...search,
  } as DashboardPeriod
  const navigate = useNavigate()
  const choose = (change: Partial<DashboardPeriod>) =>
    void navigate({
      to: '.',
      // A list below it starts over.
      search: (prev) => ({ ...prev, ...change, page: undefined }),
      resetScroll: false,
    })
  const { data: channels } = useQuery({ ...allChannelsQuery, enabled: byChannel })
  const custom = from !== undefined

  return (
    <div className="flex flex-wrap items-end gap-2 [&>*>[data-slot=field-label]]:sr-only">
      {children}
      {byChannel && channels && (channels.items.length > 1 || channelId !== undefined) && (
        <RecordField
          label={t('Kênh bán hàng // one')}
          emptyLabel={t('Mọi kênh')}
          options={channels.items}
          value={channelId}
          onValueChange={(id) => choose({ channelId: id ?? undefined })}
        />
      )}
      <ChoiceField
        label={t('Khoảng thời gian')}
        options={rangeChoices}
        labels={rangeLabels}
        value={custom ? 'custom' : range}
        onValueChange={(next = '30d') =>
          choose(
            next === 'custom'
              ? // Starts from the days on screen.
                { from: shown.from, to: shown.to }
              : { range: next, from: undefined, to: undefined },
          )
        }
      />
      {custom && (
        <DateRangeField
          label={t('Ngày')}
          from={from}
          to={to}
          onChange={(chosen) => {
            const [first, last] = chosen ? withinAYear(chosen, today()) : []
            choose({ from: first, to: last })
          }}
        />
      )}
      {comparable && (
        <ChoiceField
          label={t('So sánh')}
          options={dashboardComparisons}
          labels={comparisonLabels}
          value={compare}
          onValueChange={(next) => choose({ compare: next })}
        />
      )}
    </div>
  )
}
