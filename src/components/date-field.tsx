import { DateInput, createDateInputController } from '@ui-sdk/react/date-input'
import { DatePicker, DatePickerContent, DatePickerTrigger } from '@ui-sdk/react/date-picker'
import { useImperativeHandle, useState } from 'react'
import type { Ref } from 'react'
import { useController } from 'react-hook-form'
import type { Control, FieldPathByValue, FieldValues } from 'react-hook-form'

import { today } from '../lib/format'
import { dateBoxLocale } from '../lib/region'
import { CalendarMonths } from './calendar-months'
import { LabelledField } from './form-fields'
import type { FieldProps } from './form-fields'
import { t } from '../lib/text'

interface DateFieldProps extends FieldProps {
  /** `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` in the shop's time with `pickedTime`. Empty: ''. */
  value: string
  onValueChange: (value: string) => void
  /** Asks for a time too. A day picked on the calendar gets this one until another is typed. */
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
  const [day = '', time = pickedTime] = value.split('T')
  return (
    <LabelledField {...field}>
      <div className="flex items-center gap-1.5">
        <DateInput
          controller={input}
          onBlur={onBlur}
          locale={dateBoxLocale()}
          hourCycle={24}
          granularity={pickedTime === undefined ? 'day' : 'minute'}
          value={value || null}
          onValueChange={(next) => onValueChange(next ?? '')}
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
}: { control: Control<TValues, unknown, TOutput>; name: TName } & Pick<
  DateFieldProps,
  'label' | 'error' | 'hint' | 'className' | 'pickedTime'
>) {
  const { field } = useController({ control, name })
  const { onChange, name: _, ...rest } = field
  return <DateField onValueChange={onChange} {...rest} {...props} />
}
