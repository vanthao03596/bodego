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
import { m } from '../lib/text'

/** What the area's thumb stands for, in words: ui-sdk only says it in English. */
function shadeOf(hex: string) {
  const channels = [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16))
  const most = Math.max(...channels)
  const saturation = most === 0 ? 0 : (most - Math.min(...channels)) / most
  return m.saturation_brightness({
    saturation: Math.round(saturation * 100),
    brightness: Math.round((most / 255) * 100),
  })
}

/** A color as a hex code in small letters. */
export function ColorField({
  label,
  value,
  onValueChange,
}: {
  label: string
  value: string
  onValueChange: (hex: string) => void
}) {
  return (
    <div className="grid content-start gap-1.5">
      <span aria-hidden="true" className="text-sm font-medium">
        {label}
      </span>
      <ColorPicker
        aria-label={label}
        className="w-full"
        value={value}
        // Without the last two of a code with eight digits, which make it see-through.
        onValueChange={(hex) => onValueChange(hex.slice(0, 7).toLowerCase())}
      >
        <ColorPickerArea className="h-32">
          <ColorPickerAreaThumb
            aria-label={m.saturation_and_brightness({ label })}
            aria-valuetext={shadeOf(value)}
          />
        </ColorPickerArea>
        <ColorPickerSlider channel="hue" className="[background:var(--color-slider-spectrum)]">
          <ColorPickerSliderThumb aria-label={m.label_hue({ label })} />
        </ColorPickerSlider>
        <div className="flex items-center gap-2">
          <ColorPickerSwatch aria-label={value} />
          <ColorPickerInput aria-label={m.label_color_code({ label })} />
        </div>
      </ColorPicker>
    </div>
  )
}

export function FormColorField<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, string>,
  TOutput,
>({ control, name, label }: FormFieldProps<TValues, TName, TOutput> & { label: string }) {
  const { field } = useController({ control, name })
  return <ColorField label={label} value={field.value} onValueChange={field.onChange} />
}
