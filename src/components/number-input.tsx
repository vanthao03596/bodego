import {
  NumberInputControl,
  NumberInputGroup,
  NumberInput as UiNumberInput,
  createNumberInputController,
} from '@ui-sdk/react/number-input'
import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { ClipboardEvent, FocusEvent, FormEvent, Ref } from 'react'
import { useController } from 'react-hook-form'
import type { Control, FieldPathByValue, FieldValues } from 'react-hook-form'

import {
  boxValue,
  digitsOf,
  isMisplaced,
  numberFormat,
  numberOf,
  numberText,
  pastedNumber,
  straySeparator,
} from '../lib/numbers'
import { amountProblem, moneyDigits } from '../lib/money'
import type { NumberKind } from '../lib/numbers'
import { shopRegion } from '../lib/region'
import { cn } from '../lib/utils'
import { LabelledField } from './form-fields'
import type { FieldProps } from './form-fields'

/** Past this a number isn't exact anymore. The API counts amounts in the smallest unit. */
const largest = (kind: NumberKind) => 1e15 / (kind === 'money' ? 10 ** moneyDigits() : 1)

/** What people anywhere put between digits. */
const separator = /[.,'’\s]/

export interface NumberInputProps {
  /**
   * `money` groups and rounds as the shop's currency does, `percent` has up to two decimals, and
   * `rate`, for tax, up to four.
   */
  kind?: NumberKind
  /** Lets a minus be typed. */
  negative?: boolean
  /** As text, which is how forms keep it. Empty: ''. "1.5" stays as it is, for the form to refuse. */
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

  // Whether someone typed a separator. The ones that formatting put there can be
  // anywhere after an edit: "150.0000" is on its way to 1.500.000.
  const separated = useRef(false)
  const typedText = useRef('')
  // What's in the box while a separator is misplaced. The box would read "1.5" as 15, and "12.50"
  // as 1250 where a dot separates thousands.
  const [misplaced, setMisplaced] = useState<string | null>(null)
  const wrong = misplaced !== null && misplaced === value
  // With cents both "12.50" and "12,50" can be read, only not by the box.
  const meant = wrong ? numberOf(kind, misplaced) : null

  const step = 10 ** -digitsOf(kind)
  const isWrong = () => separated.current && isMisplaced(kind, typedText.current)
  const typed = () => {
    const next = isWrong() ? typedText.current : null
    setMisplaced(next)
    // The box itself only tells about another number: 15 and "1.5" are the same to it.
    if (next !== null) onValueChange(next)
    else if (misplaced !== null) onValueChange(numberText(kind, numberOf(kind, typedText.current)))
  }

  // The box drops a separator that its locale doesn't have at that place: "19,95" would become 1995
  // in Switzerland. Here it stays, with the digits after it, and `typed` reads what was meant.
  const group = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = group.current
    const allow = (event: InputEvent) => {
      const { value } = event.target as HTMLInputElement
      const text = event.data ?? ''
      if (separator.test(text) || (/^\d+$/.test(text) && separator.test(value)))
        event.stopPropagation()
    }
    element?.addEventListener('beforeinput', allow, { capture: true })
    return () => element?.removeEventListener('beforeinput', allow, { capture: true })
  }, [])

  const swapSeparator = (event: FormEvent) => {
    const input = event.target as HTMLInputElement
    if (separator.test((event.nativeEvent as InputEvent).data ?? '')) separated.current = true
    if (!separator.test(input.value)) separated.current = false
    const swap = straySeparator(kind)
    if (swap && input.value.includes(swap.stray)) {
      const caret = input.selectionStart
      // React would miss the change if it were made through its own `value` property.
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        input.value.replaceAll(swap.stray, swap.meant),
      )
      input.setSelectionRange(caret, caret)
    }
    typedText.current = input.value
    committed.current = null
  }

  // The box doesn't know that this was committed, and would do it again when it's left.
  const committed = useRef<number | null>(null)
  const commitMeant = () => {
    if (meant === null) return
    committed.current = meant
    box.setValue(meant)
    onValueCommit?.(numberText(kind, meant))
  }

  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    if (input.readOnly) return
    event.preventDefault()
    const before = input.value.slice(0, input.selectionStart ?? 0)
    const after = input.value.slice(input.selectionEnd ?? 0)
    const number = pastedNumber(kind, event.clipboardData.getData('text'), before, after)
    if (number === null || (number < 0 && !negative)) return
    if (box.setValue(number)) onValueCommit?.(numberText(kind, number))
  }

  return (
    <UiNumberInput
      controller={box}
      locale={shopRegion().region.locale}
      format={numberFormat(kind)}
      min={negative ? undefined : 0}
      // What's typed snaps to it.
      step={step}
      largeStep={step < 1 ? 1 : kind === 'money' ? 1000 : 10}
      value={wrong ? boxValue(kind, value) : numberOf(kind, value)}
      onValueChange={(next, details) => {
        if (next !== null && Math.abs(next) > largest(kind)) details.cancel()
        else if (details.reason === 'input-change' && isWrong()) onValueChange(typedText.current)
        else {
          // A step or a paste replaces what was typed.
          if (details.reason !== 'input-change') separated.current = false
          onValueChange(numberText(kind, next))
        }
      }}
      onValueCommit={(next) => {
        if (next === null || next !== committed.current) onValueCommit?.(numberText(kind, next))
      }}
      disabled={disabled}
      readOnly={readOnly}
      className={className}
    >
      <NumberInputGroup
        ref={group}
        onInputCapture={swapSeparator}
        onInput={typed}
        // Leaving the box would tidy it up to another number.
        onBlurCapture={(event) => {
          if (wrong) {
            event.stopPropagation()
            commitMeant()
            control.onBlur?.()
          } else separated.current = false // Only formatting's from here on.
        }}
        onKeyDownCapture={(event) => {
          if (event.key !== 'Enter' || !wrong) return
          event.stopPropagation()
          commitMeant()
          if (!enterSubmits) event.preventDefault()
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !enterSubmits) event.preventDefault()
        }}
      >
        <NumberInputControl
          aria-invalid={invalid || (wrong && meant === null) || undefined}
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
  const { kind = 'whole', value } = props
  const [focused, setFocused] = useState(false)
  // Not while typing: "1,234" may be on its way to "1,234.50".
  const unclear =
    !focused && kind === 'money' && value.trim() !== '' && numberOf(kind, value) === null
  return (
    <LabelledField
      label={label}
      error={error ?? (unclear ? amountProblem() : undefined)}
      hint={hint}
      className={className}
    >
      <NumberInput
        {...props}
        onFocus={(event) => {
          setFocused(true)
          props.onFocus?.(event)
        }}
        onBlur={() => {
          setFocused(false)
          props.onBlur?.()
        }}
      />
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
