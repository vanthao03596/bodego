import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { addDays, todayDate } from '@ui-sdk/core/date'

import { DateRangeField } from '../../../../components/date-range-field'
import { ChoiceField, RecordField } from '../../../../components/form-fields'
import { allChannelsQuery } from '../../../../features/channels/api'
import { dashboardComparisons, dashboardRanges } from '../../../../features/dashboard/model'
import type {
  DashboardComparison,
  DashboardRange,
  DashboardSummary,
} from '../../../../features/dashboard/model'
import type { DateRange } from '../../../../lib/date-ranges'

const rangeLabels: Record<DashboardRange, string> = {
  today: 'Hôm nay',
  '7d': '7 ngày',
  '30d': '30 ngày',
  '90d': '90 ngày',
  month: 'Tháng này',
  last_month: 'Tháng trước',
  custom: 'Tự chọn ngày',
}

const comparisonLabels: Record<DashboardComparison, string> = {
  previous: 'So với kỳ trước',
  year: 'So với năm trước',
}

const route = getRouteApi('/_app/dashboard')

/** The API refuses more than a year, and there is nothing to tell about days to come. */
export function withinAYear([from, to]: DateRange, now: string): DateRange {
  const last = to < now ? to : now
  const first = from < last ? from : last
  const earliest = addDays(last, -365)
  return [first > earliest ? first : earliest, last]
}

/** Which days and which channel the numbers are about, and what they are compared with. */
export function PeriodPicker({ summary }: { summary: DashboardSummary }) {
  const { range, from, to, compare, channelId } = route.useSearch()
  const navigate = route.useNavigate()
  const { data: channels } = useQuery(allChannelsQuery)
  const custom = from !== undefined

  return (
    <div className="flex flex-wrap items-end gap-2 [&>*>[data-slot=field-label]]:sr-only">
      {channels && (channels.items.length > 1 || channelId !== undefined) && (
        <RecordField
          label="Kênh bán hàng"
          emptyLabel="Mọi kênh"
          options={channels.items}
          value={channelId}
          onValueChange={(id) =>
            void navigate({
              search: (prev) => ({ ...prev, channelId: id ?? undefined }),
              resetScroll: false,
            })
          }
        />
      )}
      <ChoiceField
        label="Khoảng thời gian"
        options={dashboardRanges}
        labels={rangeLabels}
        value={custom ? 'custom' : range}
        onValueChange={(next = '30d') =>
          void navigate({
            search: (prev) =>
              next === 'custom'
                ? // Starts from the days on screen.
                  { ...prev, from: summary.from, to: summary.to }
                : { ...prev, range: next, from: undefined, to: undefined },
            resetScroll: false,
          })
        }
      />
      {custom && (
        <DateRangeField
          label="Ngày"
          from={from}
          to={to}
          onChange={(chosen) => {
            const [first, last] = chosen ? withinAYear(chosen, todayDate()) : []
            void navigate({
              search: (prev) => ({ ...prev, from: first, to: last }),
              resetScroll: false,
            })
          }}
        />
      )}
      <ChoiceField
        label="So sánh"
        options={dashboardComparisons}
        labels={comparisonLabels}
        value={compare}
        onValueChange={(next) =>
          void navigate({ search: (prev) => ({ ...prev, compare: next }), resetScroll: false })
        }
      />
    </div>
  )
}
