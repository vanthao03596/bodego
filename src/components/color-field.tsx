import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatch,
} from '@ui-sdk/react/color-picker'
import { useController } from 'react-hook-form'
import type { FieldPathByValue, FieldValues } from 'react-hook-form'

import type { FormFieldProps } from './form-fields'
import { t } from '../lib/text'

/** What the area's thumb stands for, in words: ui-sdk only says it in English. */
function shadeOf(hex: string) {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16))
  const most = Math.max(...channels)
  const saturation = most === 0 ? 0 : (most - Math.min(...channels)) / most
  return t('Độ đậm {saturation}%, độ sáng {brightness}%', {
    saturation: Math.round(saturation * 100),
    brightness: Math.round((most / 255) * 100),
  })
}

/** A color in a form, as a hex code in small letters. */
export function FormColorField<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, string>,
  TOutput,
>({ control, name, label }: FormFieldProps<TValues, TName, TOutput> & { label: string }) {
  const { field } = useController({ control, name })
  return (
    <div className="grid content-start gap-1.5">
      <span aria-hidden="true" className="text-sm font-medium">
        {label}
      </span>
      <ColorPicker
        aria-label={label}
        className="w-full"
        value={field.value}
        onValueChange={(hex) => field.onChange(hex.toLowerCase())}
      >
        <ColorPickerArea className="h-32">
          <ColorPickerAreaThumb
            aria-label={t('{label}: độ đậm và độ sáng', { label })}
            aria-valuetext={shadeOf(field.value)}
          />
        </ColorPickerArea>
        <ColorPickerSlider channel="hue" className="[background:var(--color-slider-spectrum)]">
          <ColorPickerSliderThumb aria-label={t('{label}: sắc màu', { label })} />
        </ColorPickerSlider>
        <div className="flex items-center gap-2">
          <ColorPickerSwatch aria-label={field.value} />
          <ColorPickerInput aria-label={t('{label}: mã màu', { label })} />
        </div>
      </ColorPicker>
    </div>
  )
}
