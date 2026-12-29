import { DateInput, createDateInputController } from '@ui-sdk/react/date-input'
import { DatePicker, DatePickerContent, DatePickerTrigger } from '@ui-sdk/react/date-picker'
import { useEffect, useImperativeHandle, useState } from 'react'
import type { Ref } from 'react'
import { useController } from 'react-hook-form'
import type { FieldPathByValue, FieldValues } from 'react-hook-form'

import { halfDate } from '../lib/date-text'
import { today } from '../lib/format'
import { dateBoxLocale } from '../lib/region'
import { CalendarMonths } from './calendar-months'
import { LabelledField } from './form-fields'
import type { FieldProps, FormFieldProps } from './form-fields'
import { t } from '../lib/text'

interface DateFieldProps extends FieldProps {
  /**
   * `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` in the shop's time with `pickedTime`. Empty: ''. Partly
   * typed: `halfDate`, which `dateText` refuses.
   */
  value: string
  onValueChange: (value: string) => void
  /** Asks for a time too. A day picked or typed without one gets this one. */
  pickedTime?: string
  disabled?: boolean
  onBlur?: () => void
  /** A form focuses its first field with an error. */
  ref?: Ref<{ focus: () => void }>
}

/** A day, typed or picked. Its parts are in the shop's order, whatever language the browser is in. */
export function DateField({
  value,
  onValueChange,
  pickedTime,
  disabled,
  onBlur,
  ref,
  ...field
}: DateFieldProps) {
  const [input] = useState(createDateInputController)
  useImperativeHandle(ref, () => ({ focus: () => input.focus() }), [input])
  const [day = '', time = pickedTime] = value === halfDate ? [] : value.split('T')

  // The box only tells about whole dates. What else is in it counts once typing stops.
  const finish = (box: HTMLElement) => {
    if (input.getValue() !== null) return
    const typed = (part: string) =>
      box.querySelector<HTMLInputElement>(`[data-type="${part}"]`)?.value ?? ''
    const date = ['year', 'month', 'day'].map(typed)
    const clock = ['hour', 'minute'].map(typed)
    if (pickedTime !== undefined && date.every(Boolean) && !clock.some(Boolean)) {
      input.setValue(`${date.join('-')}T${pickedTime}`)
    } else {
      const left = [...date, ...clock].some(Boolean) ? halfDate : ''
      if (left !== value) onValueChange(left)
    }
  }

  // The form went back to an empty date. The box keeps what's half typed until it's told.
  useEffect(() => {
    if (value === '') input.clear()
  }, [value, input])

  return (
    <LabelledField {...field}>
      <div className="flex items-center gap-1.5">
        <DateInput
          controller={input}
          onBlur={(event) => {
            if (event.currentTarget.contains(event.relatedTarget)) return
            finish(event.currentTarget)
            onBlur?.()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') finish(event.currentTarget)
          }}
          locale={dateBoxLocale()}
          hourCycle={24}
          granularity={pickedTime === undefined ? 'day' : 'minute'}
          value={day ? value : null}
          onValueChange={(next, { reason }) =>
            onValueChange(next ?? (reason === 'input-change' ? halfDate : ''))
          }
          disabled={disabled}
          className="min-w-0 flex-1"
        />
        <DatePicker
          locale={dateBoxLocale()}
          weekdayFormat="narrow"
          presentation="auto"
          today={today()}
          value={day || null}
          onValueChange={(picked) => {
            if (typeof picked === 'string') onValueChange(time ? `${picked}T${time}` : picked)
          }}
          disabled={disabled}
          className="w-auto shrink-0"
        >
          <DatePickerTrigger aria-label={t('Mở lịch: {label}', { label: field.label })} />
          <DatePickerContent aria-label={field.label} align="end">
            <CalendarMonths />
          </DatePickerContent>
        </DatePicker>
      </div>
    </LabelledField>
  )
}

/** `DateField` for a date in a form. */
export function FormDateField<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, string>,
  TOutput,
>({
  control,
  name,
  ...props
}: FormFieldProps<TValues, TName, TOutput> &
  Pick<DateFieldProps, 'label' | 'hint' | 'className' | 'pickedTime'>) {
  const { field, fieldState } = useController({ control, name })
  const { onChange, name: _, ...rest } = field
  return (
    <DateField onValueChange={onChange} error={fieldState.error?.message} {...rest} {...props} />
  )
}
