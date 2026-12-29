import {
  DatePicker,
  DatePickerClear,
  DatePickerContent,
  DatePickerInput,
  DatePickerPreset,
  DatePickerTrigger,
} from '@ui-sdk/react/date-picker'
import { useId } from 'react'

import { rangePresets } from '../lib/date-ranges'
import type { DateRange } from '../lib/date-ranges'
import { today } from '../lib/format'
import { dateBoxLocale } from '../lib/region'
import { useIsPhone } from '../lib/use-is-phone'
import { CalendarMonths } from './calendar-months'
import { t } from '../lib/text'

/** A link can hold only one of the two days: then the range is open on that side. */
function toRange(from: string | undefined, to: string | undefined, now: string): DateRange | null {
  if (from === undefined && to === undefined) return null
  const start = from ?? '2000-01-01'
  return [start, to ?? (start > now ? start : now)]
}

interface DateRangeFieldProps {
  label: string
  /** `YYYY-MM-DD`, both included. */
  from: string | undefined
  to: string | undefined
  onChange: (range: DateRange | null) => void
}

/** Two days, typed or picked together on one calendar. */
export function DateRangeField({ label, from, to, onChange }: DateRangeFieldProps) {
  const labelId = useId()
  const phone = useIsPhone()
  const now = today()

  return (
    <div className="flex flex-col gap-1.5">
      <span id={labelId} data-slot="field-label" className="text-[0.8125rem] font-medium">
        {label}
      </span>
      <DatePicker
        mode="range"
        locale={dateBoxLocale()}
        // "T2" to "CN": the short names are "Thứ 2", which wraps.
        weekdayFormat="narrow"
        months={phone ? 1 : 2}
        presentation="auto"
        today={now}
        value={toRange(from, to, now)}
        onValueChange={(value) => onChange(value as DateRange | null)}
        className="w-full md:w-80"
      >
        <div role="group" aria-labelledby={labelId} className="flex items-center gap-1.5">
          <div className="flex min-w-0 flex-1">
            <DatePickerInput
              aria-label={t('{label}: từ ngày', { label })}
              placeholder={t('Từ ngày')}
            />
          </div>
          <span aria-hidden="true">–</span>
          <div className="flex min-w-0 flex-[1.45] items-center">
            <DatePickerInput
              end
              aria-label={t('{label}: đến ngày', { label })}
              placeholder={t('Đến ngày')}
            />
            <DatePickerClear aria-label={t('Xóa {label}', { label: label.toLowerCase() })} />
            <DatePickerTrigger aria-label={t('Mở lịch')} />
          </div>
        </div>
        <DatePickerContent aria-label={label}>
          <div role="group" aria-label={t('Chọn nhanh')} className="flex flex-wrap gap-1.5">
            {rangePresets(now).map((preset) => (
              <DatePickerPreset key={preset.label} value={preset.range}>
                {preset.label}
              </DatePickerPreset>
            ))}
          </div>
          <CalendarMonths count={phone ? 1 : 2} />
        </DatePickerContent>
      </DatePicker>
    </div>
  )
}
