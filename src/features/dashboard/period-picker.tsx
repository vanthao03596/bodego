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
import { m } from '../../lib/text'

/** `custom` is any range of days, chosen on a calendar. */
const rangeChoices = [...dashboardRanges, 'custom'] as const
const rangeLabels: Record<(typeof rangeChoices)[number], string> = {
  today: m.today(),
  '7d': m.dashboard_7_days(),
  '30d': m.dashboard_30_days(),
  '90d': m.dashboard_90_days(),
  month: m.this_month(),
  last_month: m.last_month(),
  quarter: m.dashboard_this_quarter(),
  last_quarter: m.dashboard_last_quarter(),
  year: m.dashboard_this_year(),
  custom: m.dashboard_custom_dates(),
}

const comparisonLabels: Record<DashboardComparison, string> = {
  previous: m.dashboard_compared_with_period_before(),
  year: m.dashboard_compared_with_last_year(),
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
          label={m.sales_channel()}
          emptyLabel={m.all_channels()}
          options={channels.items}
          value={channelId}
          onValueChange={(id) => choose({ channelId: id ?? undefined })}
        />
      )}
      <ChoiceField
        label={m.dashboard_period()}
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
          label={m.date()}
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
          label={m.dashboard_compare_with()}
          options={dashboardComparisons}
          labels={comparisonLabels}
          value={compare}
          onValueChange={(next) => choose({ compare: next })}
        />
      )}
    </div>
  )
}
