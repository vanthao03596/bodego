import {
  NumberInputControl,
  NumberInputGroup,
  NumberInput as UiNumberInput,
  createNumberInputController,
} from '@ui-sdk/react/number-input'
import { useImperativeHandle, useState } from 'react'
import type { ClipboardEvent, FocusEvent, FormEvent, Ref } from 'react'
import { useController } from 'react-hook-form'
import type { Control, FieldPathByValue, FieldValues } from 'react-hook-form'

import { appConfig } from '../config/app'
import { numberFormat, numberOf, numberText, pastedNumber, straySeparator } from '../lib/numbers'
import type { NumberKind } from '../lib/numbers'
import { cn } from '../lib/utils'
import { LabelledField } from './form-fields'
import type { FieldProps } from './form-fields'

/** Past this a number isn't exact anymore. */
const MAX = 1e15

export interface NumberInputProps {
  /** `money` groups and rounds as the shop's currency does, `percent` has up to two decimals. */
  kind?: NumberKind
  /** Lets a minus be typed. */
  negative?: boolean
  /** As text, which is how forms keep it. Empty: ''. */
  value: string
  onValueChange: (value: string) => void
  /** After typing, when the box is left or Enter is pressed. */
  onValueCommit?: (value: string) => void
  /** For an input without a `Field` around it, such as one in a table. */
  invalid?: boolean
  /** False when Enter should only commit, not submit the form around it. */
  enterSubmits?: boolean
  align?: 'right'
  placeholder?: string
  disabled?: boolean
  readOnly?: boolean
  onBlur?: () => void
  onFocus?: (event: FocusEvent<HTMLInputElement>) => void
  /** Of the whole box, such as its width. */
  className?: string
  /** A form focuses its first field with an error. */
  ref?: Ref<{ focus: () => void }>
  'aria-label'?: string
  'aria-describedby'?: string
}

/** A bare box for a number. With a label or an error message, use `NumberField`. */
export function NumberInput({
  kind = 'whole',
  negative = false,
  value,
  onValueChange,
  onValueCommit,
  invalid,
  enterSubmits = true,
  align,
  disabled,
  readOnly,
  className,
  ref,
  ...control
}: NumberInputProps) {
  const [box] = useState(createNumberInputController)
  useImperativeHandle(ref, () => ({ focus: () => box.focus() }), [box])

  const swapSeparator = (event: FormEvent) => {
    const input = event.target as HTMLInputElement
    const swap = straySeparator(kind)
    if (!swap || !input.value.includes(swap.stray)) return
    const caret = input.selectionStart
    // React would miss the change if it were made through its own `value` property.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
      input,
      input.value.replaceAll(swap.stray, swap.meant),
    )
    input.setSelectionRange(caret, caret)
  }

  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    if (input.readOnly) return
    event.preventDefault()
    const before = input.value.slice(0, input.selectionStart ?? 0)
    const after = input.value.slice(input.selectionEnd ?? 0)
    const number = pastedNumber(kind, before + event.clipboardData.getData('text') + after)
    if (number === null || (number < 0 && !negative)) return
    if (box.setValue(number)) onValueCommit?.(numberText(kind, number))
  }

  return (
    <UiNumberInput
      controller={box}
      locale={appConfig.locale}
      format={numberFormat(kind)}
      min={negative ? undefined : 0}
      // What's typed snaps to it.
      step={kind === 'percent' ? 0.01 : 1}
      largeStep={kind === 'percent' ? 1 : kind === 'money' ? 1000 : 10}
      value={numberOf(kind, value)}
      onValueChange={(next, details) => {
        if (next !== null && Math.abs(next) > MAX) details.cancel()
        else onValueChange(numberText(kind, next))
      }}
      onValueCommit={(next) => onValueCommit?.(numberText(kind, next))}
      disabled={disabled}
      readOnly={readOnly}
      className={className}
    >
      <NumberInputGroup
        onInputCapture={swapSeparator}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !enterSubmits) event.preventDefault()
        }}
      >
        <NumberInputControl
          aria-invalid={invalid || undefined}
          onPaste={paste}
          className={cn(align === 'right' && 'text-right')}
          {...control}
        />
      </NumberInputGroup>
    </UiNumberInput>
  )
}

type NumberFieldProps = Omit<NumberInputProps, 'invalid' | 'className'> & FieldProps

export function NumberField({ label, error, hint, className, ...props }: NumberFieldProps) {
  return (
    <LabelledField label={label} error={error} hint={hint} className={className}>
      <NumberInput {...props} />
    </LabelledField>
  )
}

interface FormProps<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, string>,
  TOutput,
> {
  control: Control<TValues, unknown, TOutput>
  name: TName
}

function useNumber<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, string>,
  TOutput,
>({ control, name }: FormProps<TValues, TName, TOutput>) {
  const { value, onChange, onBlur, ref } = useController({ control, name }).field
  return { value, onValueChange: onChange, onBlur, ref }
}

type Controlled = 'value' | 'onValueChange' | 'onBlur' | 'ref'

/** `NumberInput` for a number in a form. */
export function FormNumberInput<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, string>,
  TOutput,
>({
  control,
  name,
  ...props
}: FormProps<TValues, TName, TOutput> & Omit<NumberInputProps, Controlled>) {
  return <NumberInput {...useNumber({ control, name })} {...props} />
}

/** `NumberField` for a number in a form. */
export function FormNumberField<
  TValues extends FieldValues,
  TName extends FieldPathByValue<TValues, string>,
  TOutput,
>({
  control,
  name,
  ...props
}: FormProps<TValues, TName, TOutput> & Omit<NumberFieldProps, Controlled>) {
  return <NumberField {...useNumber({ control, name })} {...props} />
}
